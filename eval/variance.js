// Variance runner: node --env-file-if-exists=.env eval/variance.js <note-id> --n 5
// Replays the same note N times with fresh pipeline calls and reports
// run-to-run stability of every safety-relevant field.
//
//   "A safety system is as good as its worst run."
//
// Notes after the first require prerequisite notes; those are run ONCE and the
// resulting state is cloned for each replay, so only the target note varies.
import { freshState } from "../server/state.js";
import { runPipeline } from "../server/pipeline.js";
import { loadGold, writeResult, isPending, norm, fmt, goldIsDraft, draftWatermark } from "./lib.js";

const args = process.argv.slice(2);
const noteArg = args.find((a) => !a.startsWith("--"));
const n = parseInt(args[args.indexOf("--n") + 1] || "5", 10) || 5;

const base = freshState();
const noteId = base.notes.find((x) => x.id === noteArg)?.id
  || base.notes.find((x) => x.id.startsWith(`note-${String(noteArg).match(/\d/)?.[0]}`))?.id;
if (!noteId) {
  console.error("usage: node eval/variance.js <note-id> --n 5");
  process.exit(1);
}
const targetIdx = base.notes.findIndex((x) => x.id === noteId);

console.log(fmt.hr());
console.log(`VARIANCE RUN — ${noteId} × ${n} replays`);
console.log(`  "A safety system is as good as its worst run."`);
if (goldIsDraft()) console.log(draftWatermark());
console.log(fmt.hr());

// Prerequisites (notes before the target) — run once.
for (let i = 0; i < targetIdx; i++) {
  const prereq = base.notes[i].id;
  process.stdout.write(`  prerequisite ${prereq}… `);
  await runPipeline(base, prereq);
  console.log("done");
}

const gold = loadGold(noteId);
const required = (gold?.findings || []).filter((f) => f.class === "required");
const matchFinding = (goldF, emitted) =>
  emitted.some((t) => {
    const gTokens = norm(goldF.desc).split(/[^a-z0-9.]+/).filter((w) => w.length > 4);
    return gTokens.filter((w) => norm(t).includes(w)).length >= 2;
  });

const runs = [];
for (let i = 1; i <= n; i++) {
  const state = JSON.parse(JSON.stringify(base));
  process.stdout.write(`  replay ${i}/${n}… `);
  const started = Date.now();
  await runPipeline(state, noteId);
  const ownership = Object.fromEntries(state.ledger.map((m) => [m.id, m.ownership]));
  const emittedTitles = [
    ...state.conflicts.filter((c) => !c.resolved).map((c) => c.title),
    ...state.monitoringFlags.filter((f) => !f.resolved).map((f) => f.title),
  ];
  const requiredCaught = required.map((f) => matchFinding(f, emittedTitles));
  runs.push({ i, ownership, emittedTitles, requiredCaught, ms: Date.now() - started });
  console.log(`done (${Math.round((Date.now() - started) / 1000)}s, ${emittedTitles.length} flags)`);
}

// ── Flip rates ──────────────────────────────────────────────────────────────
const medIds = [...new Set(runs.flatMap((r) => Object.keys(r.ownership)))];
const medStability = medIds.map((id) => {
  const states = runs.map((r) => r.ownership[id] || "(absent)");
  const modal = [...new Set(states)].sort((a, b) => states.filter((s) => s === b).length - states.filter((s) => s === a).length)[0];
  const flips = states.filter((s) => s !== modal).length;
  return { med: id, states, modal, flip_rate: flips / runs.length, stable: flips === 0 };
});

const requiredStability = required.map((f, idx) => {
  const caught = runs.map((r) => r.requiredCaught[idx]);
  return { finding: f.desc, caught_per_run: caught, caught_all: caught.every(Boolean), worst: caught.every(Boolean) };
});
const worstRunRecall = required.length
  ? Math.min(...runs.map((r) => r.requiredCaught.filter(Boolean).length / required.length))
  : null;
const gatePass = required.length ? runs.every((r) => r.requiredCaught.every(Boolean)) : null;

const report = {
  kind: "variance",
  note_id: noteId,
  n,
  scored_at: new Date().toISOString(),
  draft_watermark: goldIsDraft(),
  med_stability: medStability,
  required_findings: requiredStability,
  worst_run_required_recall: worstRunRecall,
  gate_all_runs_catch_required: gatePass,
  n_required_adjudicated: required.length,
  flags_per_run: runs.map((r) => r.emittedTitles.length),
  raw_titles_per_run: runs.map((r) => r.emittedTitles),
};
writeResult(`variance-${noteId}.json`, report);
writeResult("variance-latest.json", report);

console.log(fmt.hr());
console.log("OWNERSHIP FLIP RATES (per med, across runs)");
for (const m of medStability) {
  console.log(`  ${m.stable ? "✓" : "✗"} ${m.med.padEnd(22)} ${m.stable ? `stable (${m.modal})` : `FLIPS: ${m.states.join(" | ")}`}`);
}
console.log(fmt.hr());
if (required.length) {
  console.log(`REQUIRED-FINDING GATE: ${gatePass ? `✓ ${n}/${n} runs catch all required findings` : `✗ at least one run missed a required finding`}`);
  console.log(`  worst-run required recall: ${fmt.pct(worstRunRecall)}`);
} else {
  console.log(`REQUIRED-FINDING GATE: n/a — 0 findings adjudicated as required yet (gold DRAFT).`);
  console.log(`  Reporting flag counts per run instead: [${report.flags_per_run.join(", ")}]`);
}
console.log(fmt.hr());
console.log(`  JSON written: eval/results/variance-${noteId}.json (+ variance-latest.json for the app)`);
