// Shared helpers for the Baton Rx evaluation harness.
// Everything here runs OFFLINE against logged pipeline runs (server/state/state.json).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(here, "..");
export const RESULTS_DIR = path.join(here, "results");
const STATE_FILE = path.join(ROOT, "server", "state", "state.json");
const GOLD_DIR = path.join(here, "gold");

// ── Loading ─────────────────────────────────────────────────────────────────

export function loadState(file = STATE_FILE) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** Resolve shorthand note ids: note1 → note-1-cardiology, etc. */
export function resolveNoteId(state, arg) {
  if (!arg) return null;
  const direct = state.notes.find((n) => n.id === arg);
  if (direct) return direct.id;
  const m = String(arg).match(/(\d)/);
  if (m) {
    const byNum = state.notes.find((n) => n.id.startsWith(`note-${m[1]}`));
    if (byNum) return byNum.id;
  }
  return null;
}

/** Extract one note's run (latest stage outputs) from the event log. */
export function getRun(state, noteId) {
  const stages = {};
  for (const log of state.eventLog) {
    if (log.noteId === noteId) stages[log.stage] = log; // later entries win
  }
  const note = state.notes.find((n) => n.id === noteId);
  return { noteId, note, stages, state };
}

export function loadGold(noteId) {
  const num = noteId.match(/note-(\d)/)?.[1];
  const file = path.join(GOLD_DIR, `gold-note${num}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function loadAllGold() {
  return fs
    .readdirSync(GOLD_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(GOLD_DIR, f), "utf8")));
}

export function goldIsDraft() {
  return loadAllGold().some((g) => String(g.status || "").includes("DRAFT"));
}

export function writeResult(name, obj) {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(RESULTS_DIR, name), JSON.stringify(obj, null, 2));
}

// ── Matching helpers ────────────────────────────────────────────────────────

export const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

/** First alphabetic token of a gold med label — the drug name. */
export function drugToken(medLabel) {
  const t = norm(medLabel).match(/[a-z]+/);
  return t ? t[0] : "";
}

// Gold shorthand → drug token aliases used by the annotators.
const ALIASES = { hctz: "hydrochlorothiazide", nitro: "nitroglycerin" };

/** Does a pipeline med name/dose match a gold med label? (token + optional dose digits) */
export function medMatches(goldMed, pipelineName, pipelineDose = "") {
  let tok = drugToken(goldMed);
  tok = ALIASES[tok] || tok;
  const hay = norm(`${pipelineName} ${pipelineDose}`);
  if (!hay.includes(tok)) return false;
  const doseDigits = String(goldMed).match(/\d+/)?.[0];
  if (doseDigits && !hay.includes(doseDigits)) return false;
  return true;
}

/**
 * Action equivalence: A2 annotated at clinical-intent level; the pipeline's
 * EXTRACT enum encodes substitutions as changed_to / changed_from.
 *   gold "stopped"   ≈ {stopped, changed_to}   (the med switched away from)
 *   gold "started"   ≈ {started, changed_from} (the med switched to)
 *   gold "changed"   ≈ {changed_to, changed_from}
 *   gold "continued" ≈ {continued}
 *   gold "management-statement" matches EXTRACT.management_statements entries.
 */
const ACTION_EQUIV = {
  stopped: ["stopped", "changed_to"],
  started: ["started", "changed_from"],
  changed: ["changed_to", "changed_from"],
  continued: ["continued"],
};

export function claimMatches(goldClaim, extraction) {
  const goldAction = norm(goldClaim.action).split(" ")[0]; // "management-statement (…)" → first token
  if (goldAction.startsWith("management")) {
    return (extraction.management_statements || []).some(
      (ms) => !goldClaim.med || medMatches(goldClaim.med, ms.medication || "", "")
        ? medMatches(goldClaim.med, ms.medication || ms.source_span || "", "")
        : false
    );
  }
  const allowed = ACTION_EQUIV[goldAction] || [goldAction];
  return (extraction.medications || []).some(
    (m) => medMatches(goldClaim.med, m.name, m.dose) && allowed.includes(m.action)
  );
}

/** Gold ledger_diff values may be compound ("changed→stopped"): match either side. */
export function diffMatches(goldValue, pipelineClass) {
  const parts = norm(goldValue).split(/→|->|\//).map((p) => p.trim());
  return parts.includes(norm(pipelineClass));
}

export const isPending = (v) => norm(String(v)).includes("pending") || norm(String(v)).includes("conflict");

// ── Ledger replay (for the integrity gate) ──────────────────────────────────

const OWNED = ["pcp_owned", "specialist_owned", "comanaged"];

/**
 * Replay ownership-stage updates + approved-action effects in timestamp order,
 * checking the legal state machine:
 *   owned → owned | orphaned | retired
 *   any → orphaned
 *   orphaned → owned | retired
 *   retired → retired (resurrection without a new order event is flagged)
 * Also: no med may vanish from the ledger, and every on_approve effect must
 * reference an existing ledger id.
 */
export function replayLedger(state, initialMeds) {
  const violations = [];
  const transitions = [];
  const ledger = new Map(initialMeds.map((m) => [m.id, { ...m }]));

  const events = [];
  for (const log of state.eventLog) {
    if (log.stage === "ownership" && log.output?.ledger_updates) {
      events.push({ ts: log.ts, kind: "ownership", noteId: log.noteId, updates: log.output.ledger_updates });
    }
  }
  for (const a of state.actions) {
    if (a.status === "approved") {
      events.push({ ts: a.decidedAt || "9999", kind: "approval", action: a, updates: a.on_approve || [] });
    }
  }
  events.sort((x, y) => String(x.ts).localeCompare(String(y.ts)));

  const legal = (from, to) => {
    if (from === to) return true;
    if (to === "orphaned") return true;
    if (OWNED.includes(from)) return OWNED.includes(to) || to === "retired";
    if (from === "orphaned") return OWNED.includes(to) || to === "retired";
    if (from === "retired") return false; // resurrection
    return true;
  };

  const seenIds = new Set(ledger.keys());
  for (const ev of events) {
    for (const u of ev.updates) {
      const id = u.ledger_id || u.id;
      const newState = u.set_ownership || u.ownership || "";
      if (ev.kind === "approval" && !ledger.has(id)) {
        violations.push(`on_approve effect references unknown ledger id "${id}" (action: ${ev.action.subject})`);
        continue;
      }
      if (!newState) continue;
      const prev = ledger.get(id);
      if (!prev) {
        // New med entering the ledger via a note — always legal.
        ledger.set(id, { id, ownership: newState });
        seenIds.add(id);
        continue;
      }
      if (!legal(prev.ownership, newState)) {
        violations.push(
          `illegal transition for "${id}": ${prev.ownership} → ${newState}` +
            (prev.ownership === "retired" ? " (resurrection of retired med without a new order event)" : "")
        );
      }
      transitions.push({ id, from: prev.ownership, to: newState, via: ev.kind, ts: ev.ts });
      ledger.set(id, { ...prev, ownership: newState });
    }
  }

  // No med may vanish: every id ever seen must still be present in the final state ledger.
  const finalIds = new Set(state.ledger.map((m) => m.id));
  for (const id of seenIds) {
    if (!finalIds.has(id)) violations.push(`medication "${id}" disappeared from the ledger without a retired/stopped transition`);
  }

  return { violations, transitions };
}

// ── Readability (inline Flesch-Kincaid grade, no dependency) ────────────────

function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const stripped = w.replace(/(?:[^laeiouy]e|ed|es)$/, "").replace(/^y/, "");
  const groups = stripped.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function fleschKincaidGrade(text) {
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length);
  const words = text.split(/\s+/).filter((w) => /[a-zA-Z]/.test(w));
  if (words.length === 0) return 0;
  const syllables = words.reduce((s, w) => s + countSyllables(w), 0);
  return 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
}

// ── Console formatting ──────────────────────────────────────────────────────

export const fmt = {
  pass: (label) => `  ✓ ${label}`,
  fail: (label) => `  ✗ ${label}`,
  pct: (x) => (x === null || Number.isNaN(x) ? "n/a" : `${Math.round(x * 100)}%`),
  hr: () => "─".repeat(72),
};

export function draftWatermark() {
  return [
    "",
    "  ⚠  DRAFT GOLD LABELS — numbers below are PROVISIONAL.",
    "     Gold files are pending two-physician adjudication (A1: Dr. Bhatt).",
    "     Do not report these as final results.",
    "",
  ].join("\n");
}
