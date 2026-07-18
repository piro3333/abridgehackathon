// CLI harness: run the pipeline on a consult note without the UI.
//   node cli.js [note-id] [--fresh]
// Defaults to the first unprocessed note. --fresh resets state first.
import { loadState, saveState, resetState } from "./state.js";
import { runPipeline } from "./pipeline.js";

const args = process.argv.slice(2);
const fresh = args.includes("--fresh");
const noteArg = args.find((a) => !a.startsWith("--"));

let state = fresh ? resetState() : loadState();
const noteId = noteArg || state.notes.find((n) => !n.processed)?.id;
if (!noteId) {
  console.log("All notes processed. Use --fresh to reset.");
  process.exit(0);
}

console.log(`\n=== Ingesting ${noteId} ===\n`);
const { stageLogs } = await runPipeline(state, noteId, (e) => {
  if (e.type === "stage_start") console.log(`▶ ${e.stage}: ${e.title}...`);
  if (e.type === "stage_done") console.log(`✔ ${e.stage} (${e.elapsedMs}ms)`);
});
saveState(state);

for (const log of stageLogs) {
  console.log(`\n───────── ${log.stage.toUpperCase()} output ─────────`);
  console.log(JSON.stringify(log.output, null, 2));
}

console.log("\n───────── LEDGER ─────────");
for (const m of state.ledger) {
  console.log(
    `${m.medication.padEnd(55)} ${String(m.status).padEnd(13)} ${String(m.ownership).padEnd(17)} ${m.owner} [${m.confidence}]`
  );
}
console.log("\n───────── CONFLICTS ─────────");
for (const c of state.conflicts) console.log(`- [${c.severity}] ${c.title} (${c.prescribers.join(" vs ")})${c.resolved ? " [resolved]" : ""}`);
console.log("\n───────── FLAGS ─────────");
for (const f of state.monitoringFlags) console.log(`- [${f.severity}] ${f.title}`);
console.log("\n───────── PENDING ACTIONS ─────────");
for (const a of state.actions.filter((a) => a.status === "pending")) console.log(`- [${a.type}] ${a.subject}`);
