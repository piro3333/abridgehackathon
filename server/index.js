import express from "express";
import cors from "cors";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { loadState, saveState, resetState } from "./state.js";
import { patient, ehrMedicationOrders, ehrScannedDocuments } from "../data/chart.js";
import { runPipeline, decideAction } from "./pipeline.js";
import { MODEL } from "./anthropic.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

let state = loadState();
let pipelineBusy = false;

app.get("/api/state", (_req, res) => res.json(state));

app.get("/api/ehr-chart", (_req, res) =>
  res.json({ patient, orders: ehrMedicationOrders, documents: ehrScannedDocuments })
);

app.post("/api/reset", (_req, res) => {
  state = resetState();
  res.json(state);
});

// Live ingestion with SSE progress (EventSource is GET-only).
app.get("/api/ingest/:noteId/stream", async (req, res) => {
  if (pipelineBusy) {
    res.status(409).json({ error: "Pipeline already running" });
    return;
  }
  pipelineBusy = true;
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  try {
    await runPipeline(state, req.params.noteId, send);
    saveState(state);
    send({ type: "state", state });
  } catch (err) {
    console.error("[pipeline] failed:", err);
    send({ type: "error", message: err.message });
  } finally {
    pipelineBusy = false;
    res.end();
  }
});

app.post("/api/actions/:id/decide", (req, res) => {
  try {
    const { decision, body } = req.body || {};
    state = decideAction(state, req.params.id, decision, body);
    saveState(state);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Serve the built frontend when web/dist exists (production / Railway).
const webDist = path.join(path.dirname(fileURLToPath(import.meta.url)), "../web/dist");
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
}

const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log(`Ownership Ledger server on http://localhost:${PORT} (model: ${MODEL})`);
});
