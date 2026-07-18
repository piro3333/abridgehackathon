import React, { useEffect, useMemo, useState } from "react";

const OWNERSHIP_LABELS = {
  pcp_owned: "PCP",
  specialist_owned: "Specialist",
  comanaged: "Co-managed",
  orphaned: "ORPHANED",
  retired: "Retired",
};

const STAGES = [
  ["extract", "Extract claims from note"],
  ["reconcile", "Reconcile vs FHIR med list"],
  ["ownership", "Assign ownership"],
  ["conflicts", "Conflict scan"],
  ["actions", "Draft corrective actions"],
];

export default function App({ onBackToChart }) {
  const [state, setState] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [ingesting, setIngesting] = useState(null); // {noteId, stages: {name: "pending|active|done"}}
  const [noteModal, setNoteModal] = useState(null); // {noteId, highlight}
  const [editing, setEditing] = useState(null); // {actionId, body}
  const [showDebug, setShowDebug] = useState(false);
  const [toast, setToast] = useState(null);
  const [freshMeds, setFreshMeds] = useState([]);

  const refresh = () => fetch("/api/state").then((r) => r.json()).then(setState);
  useEffect(() => { refresh(); }, []);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  function ingest(noteId) {
    const stages = Object.fromEntries(STAGES.map(([s]) => [s, "pending"]));
    setIngesting({ noteId, stages: { ...stages } });
    const prevIds = new Set(state.ledger.map((m) => m.id));
    const es = new EventSource(`/api/ingest/${noteId}/stream`);
    es.onmessage = (msg) => {
      const e = JSON.parse(msg.data);
      if (e.type === "stage_start") {
        setIngesting((cur) => cur && { ...cur, stages: { ...cur.stages, [e.stage]: "active" } });
      } else if (e.type === "stage_done") {
        setIngesting((cur) => cur && { ...cur, stages: { ...cur.stages, [e.stage]: "done" } });
      } else if (e.type === "state") {
        setState(e.state);
        setFreshMeds(e.state.ledger.filter((m) => !prevIds.has(m.id)).map((m) => m.id));
        setIngesting(null);
        es.close();
        flash("Ledger updated from incoming note");
      } else if (e.type === "error") {
        setIngesting(null);
        es.close();
        flash(`Pipeline error: ${e.message}`);
      }
    };
    es.onerror = () => { es.close(); setIngesting(null); };
  }

  function decide(actionId, decision, body) {
    fetch(`/api/actions/${actionId}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, body }),
    })
      .then((r) => r.json())
      .then((s) => {
        setState(s);
        setEditing(null);
        if (decision === "approve") flash("Action approved — ledger updated");
      });
  }

  function reset() {
    fetch("/api/reset", { method: "POST" }).then((r) => r.json()).then((s) => {
      setState(s);
      setExpanded(null);
      setFreshMeds([]);
      flash("State reset to stale chart");
    });
  }

  const noteById = useMemo(
    () => Object.fromEntries((state?.notes || []).map((n) => [n.id, n])),
    [state]
  );

  if (!state) return <div className="app">Loading…</div>;

  const openConflicts = state.conflicts.filter((c) => !c.resolved);
  const resolvedConflicts = state.conflicts.filter((c) => c.resolved);
  const openFlags = state.monitoringFlags.filter((f) => !f.resolved);
  const pendingActions = state.actions.filter((a) => a.status === "pending");
  const decidedActions = state.actions.filter((a) => a.status !== "pending");

  const activeMeds = state.ledger.filter((m) => m.ownership !== "retired");
  const retiredMeds = state.ledger.filter((m) => m.ownership === "retired");
  const orderedLedger = [...activeMeds, ...retiredMeds];

  return (
    <div className="app">
      <div className="smart-context">
        <span className="wordmark"><span className="wordmark-glyph">◆</span>Ownership Ledger</span>
        <span className="smart-context-badge">SMART on FHIR</span>
        <span>Launched from Meridian EHR · patient context: Howell, Isreal D. (MRN 004-72-9918)</span>
        {onBackToChart && (
          <button className="smart-context-back" onClick={onBackToChart}>◂ Back to chart</button>
        )}
      </div>
      <header className="header">
        <div className="pt-avatar">IH</div>
        <div>
          <div className="patient-name">{state.patient.name}</div>
          <div className="patient-meta">
            {state.patient.age} y {state.patient.gender === "male" ? "M" : "F"} · DOB {state.patient.birthDate} · PCP: {state.patient.pcp}
          </div>
        </div>
        <button className="reset" onClick={reset}>Reset demo</button>
        <div className="conditions">
          {state.patient.conditions.map((c) => (
            <span className="cond-chip" key={c}>{c}</span>
          ))}
        </div>
      </header>

      {openConflicts.map((c) => (
        <div className="conflict-banner" key={c.id}>
          <div className="alert-icon">⚠</div>
          <h3>Conflict — {c.title}</h3>
          <div className="who">
            <span className="prescribers">{c.prescribers.join(" × ")}</span>
            {" · "}{c.medications.join(" + ")}
          </div>
          <div className="mechanism">{c.mechanism}</div>
          <div className="rec"><b>Recommendation:</b> {c.recommendation}</div>
        </div>
      ))}
      {resolvedConflicts.map((c) => (
        <div className="conflict-banner banner-resolved" key={c.id}>
          <div className="alert-icon">✓</div>
          <h3>Resolved — {c.title}</h3>
          <div className="who"><span className="prescribers">{c.prescribers.join(" × ")}</span></div>
        </div>
      ))}
      {openFlags.map((f) => (
        <div className="flag-banner" key={f.id}>
          <div className="alert-icon">⚑</div>
          <h3>{f.title}</h3>
          <div>{f.detail}</div>
        </div>
      ))}

      <div className="main">
        {/* ── Ledger ── */}
        <div className="panel">
          <div className="panel-title">
            Medication ownership ledger
            <span className="count-chip">
              {activeMeds.length} active · {retiredMeds.length} retired
            </span>
          </div>
          <table className="ledger">
            <thead>
              <tr>
                <th style={{ width: "34%" }}>Medication</th>
                <th>Status</th>
                <th>Owner</th>
                <th>Confidence</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {orderedLedger.map((m) => (
                <LedgerRow
                  key={m.id}
                  med={m}
                  fresh={freshMeds.includes(m.id)}
                  expanded={expanded === m.id}
                  onToggle={() => setExpanded(expanded === m.id ? null : m.id)}
                  onQuoteClick={(noteId, quote) => setNoteModal({ noteId, highlight: quote })}
                  noteById={noteById}
                />
              ))}
            </tbody>
          </table>
        </div>

        {/* ── Sidebar ── */}
        <div className="sidebar">
          <div className="panel">
            <div className="panel-title">Incoming consult notes</div>
            <div className="note-list">
              {state.notes.map((n) => (
                <div className="note-item" key={n.id}>
                  <div className="nl">
                    <div className="nl-title">{n.label}</div>
                    <div className="nl-meta">
                      {n.date} · via {n.receivedVia} ·{" "}
                      <button className="view-link" onClick={() => setNoteModal({ noteId: n.id })}>view note</button>
                    </div>
                  </div>
                  {n.processed ? (
                    <span className="processed-tag">✓ reconciled</span>
                  ) : (
                    <button
                      className="ingest-btn"
                      disabled={!!ingesting}
                      onClick={() => ingest(n.id)}
                    >
                      {ingesting?.noteId === n.id ? "Processing…" : "Ingest ▸"}
                    </button>
                  )}
                </div>
              ))}
            </div>
            {ingesting && (
              <div className="stage-progress">
                {STAGES.map(([s, label]) => {
                  const st = ingesting.stages[s];
                  return (
                    <div key={s} className={`stage-line ${st}`}>
                      {st === "active" ? <span className="spinner" /> : <span className="stage-dot" />}
                      {label}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="panel actions-panel">
            <div className="panel-title">Recommended actions {pendingActions.length > 0 && `(${pendingActions.length} pending)`}</div>
            {pendingActions.length === 0 && decidedActions.length === 0 && (
              <div className="empty">No actions pending. Ingest a consult note to generate recommendations.</div>
            )}
            {pendingActions.map((a) => (
              <ActionCard
                key={a.id}
                action={a}
                editing={editing?.actionId === a.id ? editing : null}
                onStartEdit={() => setEditing({ actionId: a.id, body: a.body })}
                onEditChange={(body) => setEditing({ actionId: a.id, body })}
                onApprove={() => decide(a.id, "approve", editing?.actionId === a.id ? editing.body : undefined)}
                onDismiss={() => decide(a.id, "dismiss")}
              />
            ))}
            {decidedActions.map((a) => (
              <div className="action-card action-decided" key={a.id}>
                <span className={`action-type ${a.type}`}>{a.type.replaceAll("_", " ")}</span>{" "}
                <span className={`action-status-tag ${a.status}`}>{a.status}</span>
                <div className="action-subject">{a.subject}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Debug pane ── */}
      <div className="panel debug">
        <button className="debug-toggle" onClick={() => setShowDebug(!showDebug)}>
          {showDebug ? "▾" : "▸"} Agent pipeline log ({state.eventLog.length} stage runs) — inputs/outputs of every step
        </button>
        {showDebug && (
          <div className="debug-log">
            {[...state.eventLog].reverse().map((log, i) => (
              <details className="debug-entry" key={i}>
                <summary>
                  <b>{log.stage}</b> · {log.title} · {log.noteId} · {log.elapsedMs}ms ·{" "}
                  {log.usage.input_tokens}→{log.usage.output_tokens} tok
                </summary>
                <pre>{`── INPUT ──\n${log.input}\n\n── OUTPUT ──\n${JSON.stringify(log.output, null, 2)}`}</pre>
              </details>
            ))}
          </div>
        )}
      </div>

      {noteModal && (
        <NoteModal
          note={noteById[noteModal.noteId]}
          highlight={noteModal.highlight}
          onClose={() => setNoteModal(null)}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function LedgerRow({ med, fresh, expanded, onToggle, onQuoteClick, noteById }) {
  const retired = med.ownership === "retired";
  const quoteSources = (med.sources || []).filter((s) => s.type === "note_quote");
  const fhirSources = (med.sources || []).filter((s) => s.type === "fhir");
  const inferenceSources = (med.sources || []).filter((s) => s.type === "inference");

  return (
    <>
      <tr className={`med-row ${retired ? "retired-row" : ""} ${fresh ? "med-new" : ""}`} onClick={onToggle}>
        <td>
          <div className="med-name">{med.medication}</div>
          <div className="med-dose">{med.dose}</div>
        </td>
        <td>
          <span className={`status-chip ${med.status === "stale-entry" ? "stale" : ""}`}>
            {med.status}
          </span>
        </td>
        <td className="badge-cell">
          <span className={`badge ${med.ownership}`}>{OWNERSHIP_LABELS[med.ownership]}</span>
          <div className="med-dose">{med.owner}</div>
        </td>
        <td><span className={`conf ${med.confidence}`}>{med.confidence}</span></td>
        <td>
          {quoteSources.length > 0 && <span className="src-chip note_quote">note ×{quoteSources.length}</span>}
          {fhirSources.length > 0 && <span className="src-chip">FHIR</span>}
          {inferenceSources.length > 0 && <span className="src-chip inference">inference</span>}
        </td>
      </tr>
      {expanded && (
        <tr className="evidence">
          <td colSpan={5}>
            <div className="ev-heading">Rationale</div>
            <div className="rationale">{med.rationale}</div>
            {quoteSources.map((s, i) => (
              <div className="evidence-block quote" key={`q${i}`}>
                <div className="ev-label">
                  Consult note{s.noteId && noteById[s.noteId] ? ` — ${noteById[s.noteId].label}` : ""} (click to open in source)
                </div>
                <div className="ev-text" onClick={() => s.noteId && onQuoteClick(s.noteId, s.detail)}>
                  “{s.detail}”
                </div>
              </div>
            ))}
            {fhirSources.map((s, i) => (
              <div className="evidence-block" key={`f${i}`}>
                <div className="ev-label">FHIR resource</div>
                <div className="ev-text"><code>{s.detail}</code></div>
              </div>
            ))}
            {inferenceSources.map((s, i) => (
              <div className="evidence-block" key={`i${i}`}>
                <div className="ev-label">Inference</div>
                <div className="ev-text">{s.detail}</div>
              </div>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}

function ActionCard({ action, editing, onStartEdit, onEditChange, onApprove, onDismiss }) {
  return (
    <div className="action-card">
      <span className={`action-type ${action.type}`}>{action.type.replaceAll("_", " ")}</span>
      <div className="action-subject">{action.subject}</div>
      <div className="action-recipient">To: {action.recipient}</div>
      {editing ? (
        <textarea
          className="action-body-edit"
          value={editing.body}
          onChange={(e) => onEditChange(e.target.value)}
        />
      ) : (
        <div className="action-body">{action.body}</div>
      )}
      <div className="action-reason">{action.reason}</div>
      <div className="action-buttons">
        <button className="btn-approve" onClick={onApprove}>Approve &amp; send</button>
        <button className="btn-edit" onClick={onStartEdit}>Edit</button>
        <button className="btn-dismiss" onClick={onDismiss}>Dismiss</button>
      </div>
    </div>
  );
}

function NoteModal({ note, highlight, onClose }) {
  if (!note) return null;
  let content = note.text;
  let parts = null;
  if (highlight) {
    // Highlight tolerantly: normalize whitespace on both sides for matching.
    const norm = (s) => s.replace(/\s+/g, " ").trim();
    const target = norm(highlight);
    const flat = norm(content);
    const idx = flat.indexOf(target);
    if (idx >= 0) {
      // Map back to original text by walking characters.
      let oi = 0, fi = 0, start = -1, end = -1;
      while (oi < content.length && fi <= flat.length) {
        if (fi === idx && start === -1) start = oi;
        if (fi === idx + target.length) { end = oi; break; }
        const ch = content[oi];
        if (/\s/.test(ch)) {
          // consume run of whitespace = one flat char (or zero at edges)
          let oj = oi;
          while (oj < content.length && /\s/.test(content[oj])) oj++;
          oi = oj;
          fi += 1;
        } else {
          oi++; fi++;
        }
      }
      if (start >= 0) {
        parts = [content.slice(0, start), content.slice(start, end < 0 ? content.length : end), content.slice(end < 0 ? content.length : end)];
      }
    }
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{note.label} — {note.date}</h3>
          <button onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <pre>
            {parts ? (<>{parts[0]}<mark>{parts[1]}</mark>{parts[2]}</>) : content}
          </pre>
        </div>
      </div>
    </div>
  );
}
