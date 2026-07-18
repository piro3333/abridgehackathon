// Deterministic pass/fail gates. No LLM calls, no gold labels needed for the
// first two; the confidence gates take a gold comparison computed by score.js.
// Gates are reported as a checklist and NEVER averaged into a score.
//
// Standalone: node eval/gates.js <note-id>
import { initialMedications } from "../data/chart.js";
import {
  loadState,
  resolveNoteId,
  getRun,
  replayLedger,
  norm,
  fmt,
} from "./lib.js";

const SOURCE_TYPES = ["note_quote", "fhir", "inference"];

/** Gate 1 — Faithfulness: every claim carries a verbatim/typed source. */
export function faithfulnessGate(run) {
  const violations = [];
  const noteTexts = run.state.notes.map((n) => ({ id: n.id, text: norm(n.text) }));
  const inAnyNote = (span) => noteTexts.some((n) => n.text.includes(norm(span)));

  const ex = run.stages.extract?.output;
  if (!ex) violations.push("no EXTRACT output logged for this note");
  const noteText = norm(run.note?.text || "");
  for (const m of ex?.medications || []) {
    if (!m.source_span || !noteText.includes(norm(m.source_span))) {
      violations.push(`EXTRACT medication "${m.name}" source_span is not a verbatim substring of the note`);
    }
  }
  for (const ms of ex?.management_statements || []) {
    if (!ms.source_span || !noteText.includes(norm(ms.source_span))) {
      violations.push(`EXTRACT management statement (${ms.type}) source_span is not verbatim in the note`);
    }
  }

  const own = run.stages.ownership?.output;
  for (const u of own?.ledger_updates || []) {
    const sources = u.sources || [];
    if (sources.length === 0) {
      violations.push(`OWNERSHIP update "${u.id}" carries no source`);
      continue;
    }
    for (const s of sources) {
      if (!SOURCE_TYPES.includes(s.type)) {
        violations.push(`OWNERSHIP update "${u.id}" has unknown source type "${s.type}"`);
      } else if (s.type === "note_quote" && !inAnyNote(s.detail)) {
        violations.push(`OWNERSHIP update "${u.id}" note_quote is not verbatim in any ingested note: "${String(s.detail).slice(0, 80)}…"`);
      }
    }
  }

  return { name: "Faithfulness — every claim sourced, spans verbatim", pass: violations.length === 0, violations };
}

/** Gate 2 — Ledger integrity: legal state machine, no vanishing meds, valid effect refs. */
export function ledgerIntegrityGate(state) {
  const { violations } = replayLedger(state, initialMedications);
  return { name: "Ledger integrity — legal transitions, no med ever silently dropped", pass: violations.length === 0, violations };
}

/**
 * Gates 3 & 4 — computed from the ownership-vs-gold comparison that score.js
 * builds (list of {med, goldState, alsoAcceptable, pipeState, pipeConfidence}).
 */
export function confidenceGates(ownershipComparisons) {
  const highWrong = ownershipComparisons.filter(
    (c) => c.pipeConfidence === "high" && !c.correct && !c.acceptable
  );
  const falseOwned = ownershipComparisons.filter(
    (c) => c.goldState === "orphaned" && ["pcp_owned", "specialist_owned"].includes(c.pipeState)
  );
  return [
    {
      name: "High-confidence gate — zero confident assignments contradicting gold",
      pass: highWrong.length === 0,
      violations: highWrong.map((c) => `"${c.med}": pipeline ${c.pipeState} (high) vs gold ${c.goldState}`),
    },
    {
      name: "False-owned gate — zero owned labels on gold-orphaned meds",
      pass: falseOwned.length === 0,
      violations: falseOwned.map((c) => `"${c.med}": labeled ${c.pipeState} but gold says orphaned`),
    },
  ];
}

export function printGates(gates) {
  const lines = ["GATES CHECKLIST (pass/fail — never averaged)"];
  for (const g of gates) {
    lines.push(g.pass ? fmt.pass(g.name) : fmt.fail(g.name));
    for (const v of g.violations || []) lines.push(`      · ${v}`);
  }
  return lines.join("\n");
}

// Standalone entry point: deterministic gates only.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const state = loadState();
  const noteId = resolveNoteId(state, process.argv[2]);
  if (!noteId) {
    console.error("usage: node eval/gates.js <note-id>  (e.g. note1)");
    process.exit(1);
  }
  const run = getRun(state, noteId);
  const gates = [faithfulnessGate(run), ledgerIntegrityGate(state)];
  console.log(fmt.hr());
  console.log(printGates(gates));
  console.log(fmt.hr());
  process.exit(gates.every((g) => g.pass) ? 0 : 2);
}
