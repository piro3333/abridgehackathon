import { callStage } from "./anthropic.js";
import {
  extractSchema,
  reconcileSchema,
  ownershipSchema,
  conflictSchema,
  actionsSchema,
} from "./schemas.js";

const SYSTEM_BASE = `You are the clinical reasoning engine of an "Ownership Ledger" —
a medication-reconciliation agent used by an independent primary care practice.
Consult notes arrive from outside specialists as unstructured faxes. Your job is to
keep an accurate ledger of every medication, who is clinically accountable for it,
and what could go wrong at the seams between prescribers.

Hard rules:
- Every claim you make must be traceable: cite a verbatim sentence from the consult
  note, a FHIR resource id, or label it explicitly as an inference.
- Never invent medications, doses, clinicians, or statements that are not in the
  provided material.
- Fields marked optional in the schema use "" (empty string) when not applicable.`;

function patientContext(state) {
  return {
    patient: state.patient,
    referralContext: state.patient.referralContext,
    currentLedger: state.ledger.map((m) => ({
      id: m.id,
      medication: m.medication,
      dose: m.dose,
      status: m.status,
      ownership: m.ownership,
      owner: m.owner,
      confidence: m.confidence,
      rationale: m.rationale,
      fhirResourceId: m.fhirResourceId || "",
    })),
    processedNotes: state.notes
      .filter((n) => n.processed)
      .map((n) => ({ id: n.id, label: n.label, date: n.date })),
  };
}

/**
 * Run the full pipeline for one incoming consult note.
 * `emit(event)` receives progress events for live UI streaming.
 * Returns the mutated state (caller persists it).
 */
export async function runPipeline(state, noteId, emit = () => {}) {
  const note = state.notes.find((n) => n.id === noteId);
  if (!note) throw new Error(`Unknown note: ${noteId}`);
  if (note.processed) throw new Error(`Note already processed: ${noteId}`);

  const ctx = () => JSON.stringify(patientContext(state), null, 2);
  const stageLogs = [];

  async function stage(name, title, params) {
    emit({ type: "stage_start", stage: name, title });
    const { output, elapsedMs, usage, attempts } = await callStage({ stage: name, ...params });
    const log = {
      ts: new Date().toISOString(),
      noteId,
      stage: name,
      title,
      elapsedMs,
      attempts,
      usage: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens },
      input: params.user,
      output,
    };
    stageLogs.push(log);
    state.eventLog.push(log);
    emit({ type: "stage_done", stage: name, title, elapsedMs, output });
    return output;
  }

  // ── Stage 1-2: EXTRACT ─────────────────────────────────────────────────────
  const extraction = await stage("extract", "Extract structured claims from consult note", {
    system: SYSTEM_BASE,
    user: `PATIENT CONTEXT (FHIR-derived chart + current ledger):
${ctx()}

INCOMING CONSULT NOTE (received via ${note.receivedVia}, treat as unstructured text):
<<<NOTE
${note.text}
NOTE>>>

TASK — EXTRACT. Pull out, with a verbatim source_span for every claim:
1. Every medication mentioned and what the specialist did with it (started /
   stopped / changed_to / changed_from / continued / merely mentioned). For a
   substitution, emit BOTH meds: the new one as "changed_from" (counterpart = old
   med) is wrong — use: new med action="started" only if truly new; for a swap use
   old med action="changed_to" with counterpart = new med, and new med
   action="changed_from" with counterpart = old med.
2. Every explicit or implied management/ownership statement ("we will titrate",
   "defer to PCP", "continue per PCP", "continue home medications unchanged").
3. The follow-up plan.
4. "silent_on": chart medications squarely inside this specialist's domain that
   the note does NOT address (e.g. a cardiologist silent on the statin).`,
    schema: extractSchema,
  });

  // ── Stage 3: RECONCILE ─────────────────────────────────────────────────────
  const reconciliation = await stage("reconcile", "Reconcile extraction against FHIR med list", {
    system: SYSTEM_BASE,
    user: `PATIENT CONTEXT:
${ctx()}

STRUCTURED EXTRACTION FROM THE NEW CONSULT NOTE (${note.label}, ${note.date}):
${JSON.stringify(extraction, null, 2)}

TASK — RECONCILE. Produce one row for EVERY medication in the union of
(current ledger) ∪ (medications in the extraction). Classify each:
- confirmed-active: in ledger, note confirms it continues
- newly-started: specialist started it; not previously in ledger
- changed: this ledger med was substituted for another (set replaced_by)
- stopped: explicitly discontinued
- chart-only: in the ledger but this note gives no evidence either way (most
  untouched ledger meds land here — that is fine and expected)
- note-only: mentioned in the note but absent from the chart
Match ledger meds to note mentions semantically (e.g. "losartan 50 mg" matches
"Losartan potassium 50 MG oral tablet"). Do NOT lose the stale duplicate chart
entries — they stay as chart-only unless the note resolves them. Meds already
marked retired/discontinued in the ledger keep their ledger_id and are
classified chart-only unless the note revives them.`,
    schema: reconcileSchema,
  });

  // ── Stage 4: ASSIGN OWNERSHIP ──────────────────────────────────────────────
  const ownership = await stage("ownership", "Assign accountable owner to every medication", {
    system: SYSTEM_BASE,
    user: `PATIENT CONTEXT:
${ctx()}

EXTRACTION FROM NEW NOTE:
${JSON.stringify(extraction, null, 2)}

RECONCILIATION RESULT:
${JSON.stringify(reconciliation, null, 2)}

TASK — ASSIGN OWNERSHIP. Output ledger_updates: ONLY the medications whose
ledger entry changes because of this note (new meds, and existing meds whose
status/ownership/owner/confidence/rationale should change). Untouched meds are
carried forward automatically — do NOT re-emit them. For each updated med
assign exactly one state:
- pcp_owned: PCP is accountable
- specialist_owned: a named specialist is accountable (owner = their name)
- comanaged: split accountability (e.g. specialist titrates, PCP monitors) —
  name both parties in the rationale
- orphaned: the evidence suggests each party assumes the OTHER owns it (e.g. a
  referral asked the specialist to assume management but their note defers back
  to the PCP), OR a substitution happened and nobody confirmed the old med was
  communicated as stopped. owner = "CONTESTED: <A> vs <B>" or "UNCONFIRMED".
- retired: discontinued/superseded; keep in the ledger with status
  "discontinued" (or "stale-entry" for old duplicate chart entries).

Substitution rule: the NEW medication in a substitution belongs to the
prescriber who made the switch (specialist_owned, high/medium confidence)
unless the note explicitly hands it elsewhere — the ambiguity lives on the OLD
med, not the new one. The OLD med is retired ONLY if the chain of communication
to the patient is documented; if the specialist changed it but there is no
evidence the patient was told to stop the old med, mark the OLD med orphaned
with a rationale explaining the substitution hazard.
Rules: ids are stable — reuse existing ledger ids; new meds get the
reconciliation's proposed_id. Every entry carries at least one source
(note_quote with noteId="${note.id}", fhir, or inference) and a one-sentence
rationale. Confidence reflects evidence quality: high = explicit statement,
medium = reasonable reading, low = thin inference.`,
    schema: ownershipSchema,
    maxTokens: 12000,
    thinking: "adaptive",
  });

  // Apply updates: changed entries replace by id, new meds append,
  // untouched meds carry forward — nothing can be dropped.
  for (const entry of ownership.ledger_updates) {
    const idx = state.ledger.findIndex((m) => m.id === entry.id);
    const prev = idx >= 0 ? state.ledger[idx] : undefined;
    const merged = {
      ...prev,
      ...entry,
      fhirResourceId: prev?.fhirResourceId || entry.sources.find((s) => s.type === "fhir")?.detail || "",
    };
    if (idx >= 0) state.ledger[idx] = merged;
    else state.ledger.push(merged);
  }

  // ── Stage 5: CONFLICT SCAN ─────────────────────────────────────────────────
  const conflictScan = await stage("conflicts", "Scan reconciled regimen for cross-prescriber conflicts", {
    system: SYSTEM_BASE,
    user: `PATIENT CONTEXT (ledger below is the RECONCILED, post-ownership state):
${ctx()}

FULL TEXT OF ALL PROCESSED CONSULT NOTES (for evidence citation):
${state.notes
  .filter((n) => n.processed || n.id === note.id)
  .map((n) => `--- ${n.label} (${n.date}) ---\n${n.text}`)
  .join("\n\n")}

EXISTING CONFLICTS ALREADY ON FILE (do not duplicate; re-emit only if still
applicable, keeping the same id):
${JSON.stringify(state.conflicts.filter((c) => !c.resolved), null, 2)}

EXISTING MONITORING FLAGS ALREADY ON FILE (do NOT re-emit these or close
variants of them — emit only genuinely NEW flags introduced by this note):
${JSON.stringify(state.monitoringFlags.filter((f) => !f.resolved).map((f) => ({ id: f.id, title: f.title })), null, 2)}

TASK — CONFLICT SCAN. Using the TRUE reconciled active regimen (ownership
"pcp_owned"/"specialist_owned"/"comanaged"/"orphaned" with status "active" —
NOT retired/stale entries), identify:
1. Drug-drug interactions where the two agents come from DIFFERENT prescribers
   (name both prescribers; state the pharmacologic mechanism).
2. Therapeutic duplications (two agents, same class, different prescribers).
3. Substitution hazards: specialist switched drug X to Y but the patient may
   still be taking X because nobody documented telling them to stop.
Also emit monitoring_flags for clinically important gaps that are not
drug-drug conflicts — e.g. a specialist starting/continuing a drug against a
recent lab value they did not address (check the recentLabs). Each conflict and
flag cites verbatim source_spans. Same-prescriber or trivial interactions do
not belong here; keep the list high-signal.`,
    schema: conflictSchema,
    thinking: "adaptive",
  });

  // Merge conflicts/flags by id (resolved ones stay resolved).
  const mergeById = (existing, incoming, extra = {}) => {
    const out = [...existing];
    for (const item of incoming) {
      const idx = out.findIndex((c) => c.id === item.id);
      if (idx >= 0) out[idx] = { ...out[idx], ...item };
      else out.push({ ...item, resolved: false, noteId: note.id, ...extra });
    }
    return out;
  };
  state.conflicts = mergeById(state.conflicts, conflictScan.conflicts);
  state.monitoringFlags = mergeById(state.monitoringFlags, conflictScan.monitoring_flags);

  // ── Stage 6: ACTION DRAFTING ───────────────────────────────────────────────
  const actionDraft = await stage("actions", "Draft corrective actions for physician approval", {
    system: SYSTEM_BASE,
    user: `PATIENT CONTEXT (post-reconciliation):
${ctx()}

OPEN CONFLICTS:
${JSON.stringify(state.conflicts.filter((c) => !c.resolved), null, 2)}

OPEN MONITORING FLAGS:
${JSON.stringify(state.monitoringFlags.filter((f) => !f.resolved), null, 2)}

ACTIONS ALREADY PENDING OR DECIDED (do not re-draft equivalents):
${JSON.stringify(state.actions.map((a) => ({ id: a.id, type: a.type, subject: a.subject, status: a.status })), null, 2)}

TASK — DRAFT ACTIONS. For every orphaned med, ambiguous ownership, open
conflict, or open monitoring flag introduced by this note, draft the concrete
corrective action a PCP would actually send. Types:
- message_to_specialist: e.g. "Confirming: are you titrating the metoprolol or
  should I?" — professional, specific, one question per message.
- message_to_patient: plain 6th-grade language, e.g. "Dr. Vasquez switched you
  from losartan to lisinopril. Please stop taking losartan." Include what to do
  and what to watch for.
- chart_note: a concise reconciliation note documenting the change for the
  record.
Each action states its reason, links related_med_ids (use ledger ids),
related_conflict_id / related_flag_id when it addresses one, and an on_approve
effect list describing how the ledger should change once the physician approves
and the message is "sent" (e.g. an orphaned metoprolol becomes comanaged with
owner set once the clarifying message goes out; a substitution-hazard losartan
becomes retired once the patient is told to stop it). Draft AT MOST 3 actions —
pick the highest-stakes items introduced by THIS note; fold minor housekeeping
(stale duplicates, documentation) into a single chart_note if needed. Keep
message bodies under 120 words.`,
    schema: actionsSchema,
    maxTokens: 8000,
  });

  for (const a of actionDraft.actions) {
    if (!state.actions.find((x) => x.id === a.id)) {
      state.actions.push({ ...a, status: "pending", noteId: note.id, createdAt: new Date().toISOString() });
    }
  }

  note.processed = true;
  note.processedAt = new Date().toISOString();

  emit({ type: "done" });
  return { state, stageLogs };
}

/** Apply an approve/dismiss decision to a pending action. */
export function decideAction(state, actionId, decision, editedBody) {
  const action = state.actions.find((a) => a.id === actionId);
  if (!action) throw new Error(`Unknown action: ${actionId}`);
  if (action.status !== "pending") throw new Error(`Action already ${action.status}`);

  if (editedBody) action.body = editedBody;

  if (decision === "dismiss") {
    action.status = "dismissed";
    return state;
  }

  action.status = "approved";
  action.decidedAt = new Date().toISOString();

  for (const effect of action.on_approve || []) {
    const med = state.ledger.find((m) => m.id === effect.ledger_id);
    if (!med) continue;
    if (effect.set_ownership) {
      med.ownership = effect.set_ownership;
      if (effect.set_ownership === "retired" && med.status === "active") med.status = "discontinued";
    }
    if (effect.set_owner) med.owner = effect.set_owner;
    if (effect.set_confidence) med.confidence = effect.set_confidence;
    if (effect.append_rationale) {
      med.rationale = `${med.rationale} ${effect.append_rationale}`.trim();
      med.sources = [
        ...(med.sources || []),
        { type: "inference", detail: `Updated on physician approval of action "${action.subject}"`, noteId: action.noteId || "" },
      ];
    }
  }

  if (action.related_conflict_id) {
    const c = state.conflicts.find((c) => c.id === action.related_conflict_id);
    if (c) c.resolved = true;
  }
  if (action.related_flag_id) {
    const f = state.monitoringFlags.find((f) => f.id === action.related_flag_id);
    if (f) f.resolved = true;
  }
  return state;
}
