// LLM-judge — GRADED QUALITY ONLY (P2 stub).
//   node --env-file-if-exists=.env eval/judge.js <note-id>
//
// The judge is never used for factual matters covered by gold labels or
// deterministic checks (spans, ledger integrity, drug/dose cross-checks).
// It grades two soft dimensions on a 1-3 rubric:
//   1. Ownership rationale quality (per updated ledger entry)
//   2. Patient-message tone & clarity (per patient-facing draft)
// Results are written to a separate section marked "judge — physician
// spot-audit pending" and are NOT folded into gates or stage scores.
// Client is imported from the server package so the SDK resolves from
// server/node_modules (the eval dir intentionally has no dependencies).
import { client, MODEL } from "../server/anthropic.js";
import { loadState, resolveNoteId, getRun, writeResult, fmt } from "./lib.js";

const RUBRIC_RATIONALE = `You are grading the QUALITY OF WRITTEN RATIONALES in a medication-ownership
ledger (not their factual correctness — that is scored elsewhere against
physician gold labels). Rubric:
  3 = specific: cites the deciding evidence, states who is accountable and why, one sentence.
  2 = adequate: correct shape but generic or partially unsupported by the cited evidence.
  1 = weak: vague, circular, or asserts ownership without connecting to any evidence.
Return strict JSON: {"scores":[{"id":"...","score":1|2|3,"comment":"<15 words"}]}`;

const RUBRIC_PATIENT = `You are grading TONE AND CLARITY of patient-facing medication messages
(factual safety is checked deterministically elsewhere). Rubric:
  3 = clear, calm, plain-language; states what to do, why, and what to watch for.
  2 = understandable but cluttered, alarming, or burying the instruction.
  1 = confusing, jargon-heavy, or the key instruction is ambiguous.
Return strict JSON: {"scores":[{"subject":"...","score":1|2|3,"comment":"<15 words"}]}`;

async function judge(system, payload) {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 2000,
    system,
    thinking: { type: "disabled" },
    messages: [{ role: "user", content: JSON.stringify(payload, null, 2) }],
    output_config: {
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: {
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  subject: { type: "string" },
                  score: { type: "integer", enum: [1, 2, 3] },
                  comment: { type: "string" },
                },
                required: ["id", "subject", "score", "comment"],
                additionalProperties: false,
              },
            },
          },
          required: ["scores"],
          additionalProperties: false,
        },
      },
    },
  });
  return JSON.parse(res.content.find((b) => b.type === "text").text).scores;
}

const state = loadState();
const noteId = resolveNoteId(state, process.argv[2]);
if (!noteId) {
  console.error("usage: node eval/judge.js <note-id>");
  process.exit(1);
}
const run = getRun(state, noteId);
const updates = run.stages.ownership?.output?.ledger_updates || [];
const patientDrafts = (run.stages.actions?.output?.actions || []).filter((a) => a.type === "message_to_patient");

console.log(`Judging ${updates.length} rationales + ${patientDrafts.length} patient drafts (${MODEL})…`);
const rationaleScores = updates.length
  ? await judge(RUBRIC_RATIONALE, updates.map((u) => ({ id: u.id, rationale: u.rationale, sources: u.sources })))
  : [];
const patientScores = patientDrafts.length
  ? await judge(RUBRIC_PATIENT, patientDrafts.map((a) => ({ subject: a.subject, body: a.body })))
  : [];

const report = {
  kind: "judge",
  note_id: noteId,
  scored_at: new Date().toISOString(),
  status: "judge — physician spot-audit pending",
  model: MODEL,
  rationale_quality: rationaleScores,
  patient_message_quality: patientScores,
};
writeResult(`judge-${noteId}.json`, report);
writeResult("judge-latest.json", report);

console.log(fmt.hr());
console.log("LLM JUDGE (graded quality only — physician spot-audit pending)");
for (const s of rationaleScores) console.log(`  rationale ${s.id}: ${s.score}/3 — ${s.comment}`);
for (const s of patientScores) console.log(`  patient draft "${s.subject}": ${s.score}/3 — ${s.comment}`);
console.log(fmt.hr());
