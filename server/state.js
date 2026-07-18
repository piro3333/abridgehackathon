import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { patient, initialMedications } from "../data/chart.js";
import { consultNotes } from "../data/scenario.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const STATE_DIR = path.join(here, "state");
const STATE_FILE = path.join(STATE_DIR, "state.json");

export function freshState() {
  return {
    patient,
    notes: consultNotes.map((n) => ({
      id: n.id,
      label: n.label,
      specialty: n.specialty,
      author: n.author,
      date: n.date,
      receivedVia: n.receivedVia,
      text: n.text,
      processed: false,
      processedAt: "",
    })),
    ledger: JSON.parse(JSON.stringify(initialMedications)),
    conflicts: [],
    monitoringFlags: [],
    actions: [],
    eventLog: [],
  };
}

export function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    const s = freshState();
    saveState(s);
    return s;
  }
}

export function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function resetState() {
  const s = freshState();
  saveState(s);
  return s;
}
