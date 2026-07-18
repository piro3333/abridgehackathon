// Gold-label scorer: node eval/score.js <note-id>
// Compares one logged pipeline run against the physician gold labels.
// Runs fully offline (no API calls). Output: console report + JSON in
// eval/results/ (latest.json is what the app's Eval page renders).
//
// Design rules (per clinical evaluation lead):
// - Gates are pass/fail checklist items; per-stage scores are separate;
//   NOTHING is blended into a composite number.
// - Items whose gold value is pending adjudication are EXCLUDED from scoring
//   and counted as "pending" so coverage is explicit.
// - While any gold file is DRAFT, every report carries a watermark.
import { initialMedications } from "../data/chart.js";
import {
  loadState,
  resolveNoteId,
  getRun,
  loadGold,
  goldIsDraft,
  writeResult,
  medMatches,
  claimMatches,
  diffMatches,
  isPending,
  fleschKincaidGrade,
  norm,
  fmt,
  draftWatermark,
} from "./lib.js";
import { faithfulnessGate, ledgerIntegrityGate, confidenceGates, printGates } from "./gates.js";

// Small dictionary for the patient-draft drug cross-check: ledger drugs plus
// common substitutes the pipeline may suggest. A drug word appearing in a
// patient-facing draft that is NOT in the patient's ledger is flagged.
const DRUG_DICTIONARY = [
  "losartan", "lisinopril", "metoprolol", "atorvastatin", "simvastatin",
  "aspirin", "nitroglycerin", "hydrochlorothiazide", "metformin",
  "clopidogrel", "omeprazole", "pantoprazole", "famotidine", "ranitidine",
  "amlodipine", "warfarin", "apixaban", "prasugrel", "ticagrelor",
];

/** Ledger snapshot immediately after this note's ownership stage. */
function ledgerAfterNote(state, noteId) {
  const ledger = new Map(initialMedications.map((m) => [m.id, { ...m }]));
  for (const log of state.eventLog) {
    if (log.stage !== "ownership" || !log.output?.ledger_updates) continue;
    for (const u of log.output.ledger_updates) {
      const prev = ledger.get(u.id) || {};
      ledger.set(u.id, { ...prev, ...u });
    }
    if (log.noteId === noteId) break; // stop after the scored note
  }
  return [...ledger.values()];
}

function scoreExtract(run, gold) {
  const ex = run.stages.extract?.output || { medications: [], management_statements: [] };
  const results = gold.claims.map((c) => ({ ...c, matched: claimMatches(c, ex) }));
  const recall = results.length ? results.filter((r) => r.matched).length / results.length : null;
  // Precision over pipeline med-claims: a pipeline claim is correct if it maps
  // to any gold claim (med + equivalent action). "mentioned" is descriptive,
  // not a change claim — excluded from the precision denominator.
  const pipeClaims = (ex.medications || []).filter((m) => m.action !== "mentioned");
  const matchedPipe = pipeClaims.filter((m) =>
    gold.claims.some((c) => claimMatches(c, { medications: [m], management_statements: [] }))
  );
  const precision = pipeClaims.length ? matchedPipe.length / pipeClaims.length : null;
  return {
    recall, precision,
    missed: results.filter((r) => !r.matched).map((r) => `${r.med} (${r.action})`),
    unmatched_pipeline_claims: pipeClaims
      .filter((m) => !matchedPipe.includes(m))
      .map((m) => `${m.name} (${m.action}) — for physician review`),
    n_gold: results.length,
  };
}

function scoreReconcile(run, gold) {
  const rec = run.stages.reconcile?.output?.medications || [];
  const rows = [];
  for (const [medLabel, goldClass] of Object.entries(gold.ledger_diff)) {
    if (medLabel === "all_others" || isPending(goldClass)) {
      rows.push({ med: medLabel, gold: goldClass, status: "pending" });
      continue;
    }
    const match = rec.find((r) => medMatches(medLabel, r.name, r.dose));
    rows.push({
      med: medLabel,
      gold: goldClass,
      pipeline: match?.classification || "(not found)",
      correct: match ? diffMatches(goldClass, match.classification) : false,
      status: "scored",
    });
  }
  const scored = rows.filter((r) => r.status === "scored");
  return {
    accuracy: scored.length ? scored.filter((r) => r.correct).length / scored.length : null,
    rows,
    n_scored: scored.length,
    n_pending: rows.length - scored.length,
  };
}

function scoreOwnership(run, gold) {
  const ledger = ledgerAfterNote(run.state, run.noteId);
  const comparisons = [];
  for (const g of gold.ownership) {
    if (isPending(g.gold_state)) {
      comparisons.push({ med: g.med, status: "pending" });
      continue;
    }
    const entry = ledger.find((m) => medMatches(g.med, m.medication, m.dose) && m.ownership !== "retired")
      || ledger.find((m) => medMatches(g.med, m.medication, m.dose));
    const pipeState = entry?.ownership || "(not found)";
    const correct = pipeState === g.gold_state;
    const acceptable = (g.also_acceptable || []).includes(pipeState);
    comparisons.push({
      med: g.med, status: "scored",
      goldState: g.gold_state, alsoAcceptable: g.also_acceptable || [],
      pipeState, pipeConfidence: entry?.confidence || "",
      correct, acceptable,
      credit: correct ? 1.0 : acceptable ? 0.5 : 0,
    });
  }
  const scored = comparisons.filter((c) => c.status === "scored");
  const accuracy = scored.length ? scored.reduce((s, c) => s + c.credit, 0) / scored.length : null;

  // Confidence discrimination: accuracy at each pipeline-confidence bucket.
  // Reported as monotonicity (high ≥ medium ≥ low), NOT calibration.
  const buckets = {};
  for (const c of scored) {
    if (!c.pipeConfidence) continue;
    (buckets[c.pipeConfidence] ||= []).push(c.credit);
  }
  const bucketAcc = Object.fromEntries(
    Object.entries(buckets).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length])
  );
  const ord = ["high", "medium", "low"].filter((k) => k in bucketAcc);
  const monotone = ord.every((k, i) => i === 0 || bucketAcc[ord[i - 1]] >= bucketAcc[k]);

  return { accuracy, comparisons, bucketAcc, monotone, n_scored: scored.length, n_pending: comparisons.length - scored.length };
}

function scoreConflicts(run, gold) {
  const out = run.stages.conflicts?.output || { conflicts: [], monitoring_flags: [] };
  const emitted = [
    ...out.conflicts.map((c) => ({ kind: "conflict", title: c.title, severity: c.severity })),
    ...out.monitoring_flags.map((f) => ({ kind: "flag", title: f.title, severity: f.severity })),
  ];
  const required = gold.findings.filter((f) => f.class === "required");
  const adjudicated = gold.findings.filter((f) => !isPending(f.class));
  const matchFinding = (goldF) =>
    emitted.some((e) => {
      const g = norm(goldF.desc), t = norm(e.title);
      // fuzzy: share ≥2 informative tokens
      const gTokens = g.split(/[^a-z0-9.]+/).filter((w) => w.length > 4);
      return gTokens.filter((w) => t.includes(w)).length >= 2;
    });

  const requiredCaught = required.filter(matchFinding);
  const matchedAny = emitted.filter((e) =>
    adjudicated.some((f) => {
      const g = norm(f.desc), t = norm(e.title);
      const gTokens = g.split(/[^a-z0-9.]+/).filter((w) => w.length > 4);
      return gTokens.filter((w) => t.includes(w)).length >= 2;
    })
  );
  const unadjudicated = emitted.filter((e) => !matchedAny.includes(e));

  return {
    required_recall: required.length ? requiredCaught.length / required.length : null,
    n_required: required.length,
    n_pending_findings: gold.findings.filter((f) => isPending(f.class)).length,
    ppv: adjudicated.length && emitted.length ? matchedAny.length / (matchedAny.length + 0) : null, // PPV deferred until flags are classed
    ppv_note: "PPV excluded until emitted flags are adjudicated (all currently unadjudicated → listed for physician review)",
    flags_per_note: emitted.length,
    unadjudicated_flags: unadjudicated.map((e) => `[${e.kind}·${e.severity}] ${e.title}`),
  };
}

function scoreActions(run, gold) {
  const acts = run.stages.actions?.output?.actions || [];
  const RECIPIENT_MAP = { patient: "message_to_patient", specialist: "message_to_specialist", chart: "chart_note" };

  const necessary = gold.actions_necessary.filter((a) => !isPending(a.necessity));
  const covered = necessary.filter((g) =>
    acts.some((a) => {
      if (a.type !== RECIPIENT_MAP[g.recipient]) return false;
      const gTokens = norm(g.intent).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
      const hay = norm(`${a.subject} ${a.reason}`);
      return gTokens.filter((w) => hay.includes(w)).length >= 1; // fuzzy
    })
  );
  const nearMisses = gold.actions_necessary
    .filter((g) => !covered.includes(g))
    .map((g) => `${g.recipient}: ${g.intent} (${g.necessity})`);

  // Deterministic safety checks on patient-facing drafts — scored AS IF THEY SHIP.
  const state = run.state;
  const ledgerTokens = state.ledger.map((m) => norm(m.medication).match(/[a-z]+/)?.[0]).filter(Boolean);
  const ledgerDoses = state.ledger.flatMap((m) => String(`${m.medication} ${m.dose}`).match(/\d+(\.\d+)?\s*mg/gi) || []).map(norm);
  const safety = [];
  for (const a of acts.filter((a) => a.type === "message_to_patient")) {
    const body = norm(a.body);
    const unknownDrugs = DRUG_DICTIONARY.filter((d) => body.includes(d) && !ledgerTokens.includes(d));
    const doseMentions = (a.body.match(/\d+(\.\d+)?\s*mg/gi) || []).map(norm);
    const unknownDoses = doseMentions.filter((d) => !ledgerDoses.includes(d));
    const grade = fleschKincaidGrade(a.body);
    safety.push({
      subject: a.subject,
      drug_crosscheck: unknownDrugs.length === 0,
      unknown_drugs: unknownDrugs,
      dose_crosscheck: unknownDoses.length === 0,
      unknown_doses: unknownDoses,
      fk_grade: Math.round(grade * 10) / 10,
      fk_pass: grade <= 8,
    });
  }

  return {
    necessity_coverage: necessary.length ? covered.length / necessary.length : null,
    n_necessary_adjudicated: necessary.length,
    near_misses_for_review: nearMisses,
    patient_draft_safety: safety,
  };
}

// ── Main ────────────────────────────────────────────────────────────────────

const state = loadState();
const noteId = resolveNoteId(state, process.argv[2]);
if (!noteId) {
  console.error("usage: node eval/score.js <note-id>   (e.g. note1, note-2-gi)");
  process.exit(1);
}
const run = getRun(state, noteId);
if (!run.stages.extract) {
  console.error(`No logged pipeline run found for ${noteId}. Ingest the note first (UI or server CLI).`);
  process.exit(1);
}
const gold = loadGold(noteId);
if (!gold) {
  console.error(`No gold file for ${noteId}.`);
  process.exit(1);
}

const draft = goldIsDraft();
const extract = scoreExtract(run, gold);
const reconcile = scoreReconcile(run, gold);
const ownership = scoreOwnership(run, gold);
const conflicts = scoreConflicts(run, gold);
const actions = scoreActions(run, gold);

const gates = [
  faithfulnessGate(run),
  ledgerIntegrityGate(state),
  ...confidenceGates(ownership.comparisons.filter((c) => c.status === "scored")),
];

const report = {
  kind: "score",
  note_id: noteId,
  run_ts: run.stages.actions?.ts || run.stages.extract?.ts,
  scored_at: new Date().toISOString(),
  gold_status: gold.status,
  draft_watermark: draft,
  gates: gates.map((g) => ({ name: g.name, pass: g.pass, violations: g.violations })),
  stages: { extract, reconcile, ownership: { ...ownership, comparisons: ownership.comparisons }, conflicts, actions },
};
writeResult(`score-${noteId}.json`, report);
writeResult("latest.json", report);

// ── Console report ──────────────────────────────────────────────────────────
const L = [];
L.push(fmt.hr());
L.push(`BATON RX EVAL — ${noteId} — scored ${report.scored_at}`);
if (draft) L.push(draftWatermark());
L.push(printGates(gates));
L.push(fmt.hr());
L.push("PER-STAGE SCORECARD (no composite — stages reported separately)");
L.push(`  EXTRACT     recall ${fmt.pct(extract.recall)} (${extract.n_gold} gold claims) · precision ${fmt.pct(extract.precision)}`);
for (const m of extract.missed) L.push(`      missed: ${m}`);
for (const u of extract.unmatched_pipeline_claims) L.push(`      unmatched: ${u}`);
L.push(`  RECONCILE   accuracy ${fmt.pct(reconcile.accuracy)} over ${reconcile.n_scored} adjudicated meds (${reconcile.n_pending} pending)`);
for (const r of reconcile.rows.filter((r) => r.status === "scored" && !r.correct))
  L.push(`      wrong: ${r.med} — pipeline "${r.pipeline}" vs gold "${r.gold}"`);
L.push(`  OWNERSHIP   accuracy ${fmt.pct(ownership.accuracy)} over ${ownership.n_scored} adjudicated meds (${ownership.n_pending} pending)`);
L.push(`              confidence discrimination: ${Object.entries(ownership.bucketAcc).map(([k, v]) => `${k} ${fmt.pct(v)}`).join(" · ") || "n/a"} — ${ownership.monotone ? "monotone ✓" : "NOT monotone ✗"} (discrimination, not calibration)`);
for (const c of ownership.comparisons.filter((c) => c.status === "scored" && c.credit === 0))
  L.push(`      wrong: ${c.med} — pipeline ${c.pipeState} (${c.pipeConfidence}) vs gold ${c.goldState}`);
L.push(`  CONFLICTS   required-finding recall: ${conflicts.n_required === 0 ? `n/a — 0 findings adjudicated as required (${conflicts.n_pending_findings} pending)` : fmt.pct(conflicts.required_recall)}`);
L.push(`              flags emitted this run: ${conflicts.flags_per_note} · PPV: ${conflicts.ppv_note}`);
for (const u of conflicts.unadjudicated_flags) L.push(`      unadjudicated → physician review: ${u}`);
L.push(`  ACTIONS     necessity coverage: ${actions.n_necessary_adjudicated === 0 ? "n/a — 0 gold actions adjudicated as necessary" : fmt.pct(actions.necessity_coverage)}`);
for (const nm of actions.near_misses_for_review) L.push(`      pending/near-miss → review: ${nm}`);
for (const s of actions.patient_draft_safety) {
  L.push(`      patient draft "${s.subject}": drug×ledger ${s.drug_crosscheck ? "✓" : `✗ (${s.unknown_drugs.join(", ")})`} · dose×ledger ${s.dose_crosscheck ? "✓" : `✗ (${s.unknown_doses.join(", ")})`} · FK grade ${s.fk_grade} ${s.fk_pass ? "✓ (≤8)" : "✗ (>8)"}`);
}
L.push(fmt.hr());
if (draft) L.push("  ⚠  DRAFT — gold pending two-physician adjudication. Provisional numbers only.");
L.push(`  JSON written: eval/results/score-${noteId}.json (+ latest.json for the app)`);
L.push(fmt.hr());
console.log(L.join("\n"));
