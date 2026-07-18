import React, { useEffect, useMemo, useState } from "react";

const OWNERSHIP_LABELS = {
  pcp_owned: "PCP",
  specialist_owned: "Specialist",
  comanaged: "Co-managed",
  orphaned: "ORPHANED",
  retired: "Retired",
};

const STAGES = [
  ["extract", "Extracting claims from note"],
  ["reconcile", "Reconciling against FHIR med list"],
  ["ownership", "Assigning accountable owner"],
  ["conflicts", "Scanning cross-prescriber conflicts"],
  ["actions", "Drafting corrective actions"],
];

// Turn a stage's structured output into a one-line result the agent "reports".
function summarizeStage(stage, out) {
  try {
    if (stage === "extract") {
      const meds = out.medications?.length || 0;
      const mgmt = out.management_statements?.length || 0;
      return `${meds} medication change${meds === 1 ? "" : "s"} · ${mgmt} management statement${mgmt === 1 ? "" : "s"}`;
    }
    if (stage === "reconcile") {
      const rows = out.medications || [];
      const nu = rows.filter((m) => m.classification === "newly-started").length;
      const ch = rows.filter((m) => m.classification === "changed").length;
      const parts = [];
      if (nu) parts.push(`${nu} newly started`);
      if (ch) parts.push(`${ch} changed`);
      return `${rows.length} medications reconciled${parts.length ? " · " + parts.join(", ") : ""}`;
    }
    if (stage === "ownership") {
      const ups = out.ledger_updates || [];
      const orph = ups.filter((u) => u.ownership === "orphaned").length;
      if (orph) return `${ups.length} entries updated · ${orph} ORPHANED`;
      const com = ups.filter((u) => u.ownership === "comanaged").length;
      return `${ups.length} entries updated${com ? ` · ${com} co-managed` : ""}`;
    }
    if (stage === "conflicts") {
      const c = out.conflicts || [];
      const f = out.monitoring_flags || [];
      if (c.length) return `⚠ ${c[0].title}`;
      return `${c.length} conflicts · ${f.length} monitoring flag${f.length === 1 ? "" : "s"}`;
    }
    if (stage === "actions") {
      const a = out.actions || [];
      return `${a.length} action${a.length === 1 ? "" : "s"} drafted for review`;
    }
  } catch {
    /* fall through */
  }
  return "done";
}

export default function App({ onBackToChart }) {
  const [state, setState] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [ingesting, setIngesting] = useState(null); // {noteId, stages: {name: "pending|active|done"}}
  const [noteModal, setNoteModal] = useState(null); // {noteId, highlight}
  const [editing, setEditing] = useState(null); // {actionId, body}
  const [actionPage, setActionPage] = useState(0); // index into sortedPending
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
    const note = state.notes.find((n) => n.id === noteId);
    const stages = Object.fromEntries(STAGES.map(([s]) => [s, "pending"]));
    setIngesting({ noteId, noteLabel: note?.label || "consult note", stages: { ...stages }, results: {} });
    const prevIds = new Set(state.ledger.map((m) => m.id));
    const es = new EventSource(`/api/ingest/${noteId}/stream`);
    es.onmessage = (msg) => {
      const e = JSON.parse(msg.data);
      if (e.type === "stage_start") {
        setIngesting((cur) => cur && { ...cur, stages: { ...cur.stages, [e.stage]: "active" } });
      } else if (e.type === "stage_done") {
        const summary = summarizeStage(e.stage, e.output);
        setIngesting((cur) => cur && {
          ...cur,
          stages: { ...cur.stages, [e.stage]: "done" },
          results: { ...cur.results, [e.stage]: summary },
        });
      } else if (e.type === "state") {
        setState(e.state);
        setFreshMeds(e.state.ledger.filter((m) => !prevIds.has(m.id)).map((m) => m.id));
        es.close();
        flash("Ledger updated from incoming note");
        // Let the final "done" state show briefly before the overlay clears.
        setIngesting((cur) => cur && { ...cur, complete: true });
        setTimeout(() => setIngesting(null), 1100);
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

  const sevRank = (s) => ({ high: 0, moderate: 1, low: 2 }[s] ?? 1);
  const openConflicts = state.conflicts
    .filter((c) => !c.resolved)
    .sort((a, b) => sevRank(a.severity) - sevRank(b.severity));
  const resolvedConflicts = state.conflicts.filter((c) => c.resolved);
  const openFlags = state.monitoringFlags
    .filter((f) => !f.resolved)
    .sort((a, b) => sevRank(a.severity) - sevRank(b.severity));
  const pendingActions = state.actions.filter((a) => a.status === "pending");
  const decidedActions = state.actions.filter((a) => a.status !== "pending");
  // Sort actions: patient safety first, then conflict-resolving, then flags, then documentation.
  const actionPriority = (a) => {
    if (a.type === "message_to_patient") return 0;
    if (a.related_conflict_id) return 1;
    if (a.related_flag_id) return 2;
    if (a.type === "chart_note") return 4;
    return 3;
  };
  const sortedPending = [...pendingActions].sort((a, b) => actionPriority(a) - actionPriority(b));
  // Keep the pager index valid as actions are approved/dismissed or added.
  const safePage = Math.min(actionPage, Math.max(0, sortedPending.length - 1));
  const currentAction = sortedPending[safePage];

  const activeMeds = state.ledger.filter((m) => m.ownership !== "retired");
  const retiredMeds = state.ledger.filter((m) => m.ownership === "retired");
  const orderedLedger = [...activeMeds, ...retiredMeds];

  return (
    <div className="app">
      <div className="smart-context">
        <span className="wordmark"><span className="wordmark-glyph">⇄</span>Baton Rx</span>
        <span className="smart-context-badge">SMART on FHIR</span>
        <span>Launched from Meridian EHR · patient context: Howell, Isreal D. (MRN 004-72-9918)</span>
        <button className="topbar-link" onClick={() => (window.location.hash = "#/evals")}>
          Evaluation framework
        </button>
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

      {(openConflicts.length > 0 || openFlags.length > 0 || pendingActions.length > 0) && (
        <div className="triage">
          <span className="triage-label">Needs attention</span>
          {openConflicts.length > 0 && (
            <span className="triage-item danger">⚠ {openConflicts.length} cross-prescriber conflict{openConflicts.length === 1 ? "" : "s"}</span>
          )}
          {openFlags.length > 0 && (
            <span className="triage-item warn">⚑ {openFlags.length} monitoring flag{openFlags.length === 1 ? "" : "s"}</span>
          )}
          {pendingActions.length > 0 && (
            <span className="triage-item">✎ {pendingActions.length} action{pendingActions.length === 1 ? "" : "s"} to review</span>
          )}
          {resolvedConflicts.length > 0 && (
            <span className="triage-item ok">✓ {resolvedConflicts.length} resolved</span>
          )}
        </div>
      )}

      {(openConflicts.length > 0 || resolvedConflicts.length > 0) && (
        <ConflictGroup conflicts={openConflicts} resolved={resolvedConflicts} />
      )}

      {openFlags.length > 0 && <FlagGroup flags={openFlags} />}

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
              {state.notes.map((n) => {
                const running = ingesting?.noteId === n.id;
                return (
                  <div className={`note-block ${running ? "running" : ""}`} key={n.id}>
                    <div className="note-item">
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
                          {running ? "Processing…" : "Ingest ▸"}
                        </button>
                      )}
                    </div>
                    {running && <AgentRunInline run={ingesting} />}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="panel actions-panel">
            <div className="panel-title">
              Recommended actions
              {sortedPending.length > 0 && <span className="count-chip">{sortedPending.length} pending</span>}
              {sortedPending.length > 1 && (
                <span className="action-pager">
                  <button
                    className="pager-btn"
                    disabled={safePage === 0}
                    onClick={() => setActionPage(safePage - 1)}
                    aria-label="Previous action"
                  >
                    ◂
                  </button>
                  <span className="pager-count">{safePage + 1} of {sortedPending.length}</span>
                  <button
                    className="pager-btn"
                    disabled={safePage === sortedPending.length - 1}
                    onClick={() => setActionPage(safePage + 1)}
                    aria-label="Next action"
                  >
                    ▸
                  </button>
                </span>
              )}
            </div>
            {sortedPending.length === 0 && decidedActions.length === 0 && (
              <div className="empty">No actions pending. Ingest a consult note to generate recommendations.</div>
            )}
            {currentAction && (
              <ActionCard
                key={currentAction.id}
                action={currentAction}
                editing={editing?.actionId === currentAction.id ? editing : null}
                onStartEdit={() => setEditing({ actionId: currentAction.id, body: currentAction.body })}
                onEditChange={(body) => setEditing({ actionId: currentAction.id, body })}
                onApprove={() => decide(currentAction.id, "approve", editing?.actionId === currentAction.id ? editing.body : undefined)}
                onDismiss={() => decide(currentAction.id, "dismiss")}
              />
            )}
            {decidedActions.length > 0 && (
              <details className="decided-fold">
                <summary>
                  ✓ {decidedActions.filter((a) => a.status === "approved").length} approved
                  {" · "}{decidedActions.filter((a) => a.status === "dismissed").length} dismissed
                </summary>
                {decidedActions.map((a) => (
                  <div className="action-card action-decided" key={a.id}>
                    <span className={`action-type ${a.type}`}>{ACTION_TYPE_LABEL[a.type] || a.type}</span>{" "}
                    <span className={`action-status-tag ${a.status}`}>{a.status}</span>
                    <div className="action-subject">{a.subject}</div>
                  </div>
                ))}
              </details>
            )}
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

const ACTION_TYPE_LABEL = {
  message_to_patient: "Patient message",
  message_to_specialist: "Specialist message",
  chart_note: "Chart note",
};

function ConflictGroup({ conflicts, resolved }) {
  const [openId, setOpenId] = useState(null);

  const renderRow = (c, isResolved) => {
    const open = openId === c.id;
    return (
      <div className={`issue-row ${open ? "open" : ""} ${isResolved ? "resolved" : ""}`} key={c.id}>
        <button className="issue-row-head" onClick={() => setOpenId(open ? null : c.id)}>
          {isResolved ? (
            <span className="issue-check">✓</span>
          ) : (
            <span className={`sev-dot ${c.severity}`} />
          )}
          <span className="issue-row-title">{c.title}</span>
          {isResolved ? (
            <span className="resolved-tag">resolved</span>
          ) : (
            <span className={`sev-badge ${c.severity}`}>{c.severity}</span>
          )}
          <span className="banner-chevron">{open ? "▾" : "▸"}</span>
        </button>
        {open && (
          <div className="issue-row-detail">
            <div className="who">
              <span className="prescribers">{c.prescribers.join(" × ")}</span>
              {" · "}{c.medications.join(" + ")}
            </div>
            <div className="mechanism">{c.mechanism}</div>
            <div className="rec"><b>Recommendation:</b> {c.recommendation}</div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="conflict-group">
      <div className="conflict-group-head">
        <span className="alert-icon sm danger">⚠</span>
        Cross-prescriber conflicts
        {conflicts.length > 0 && <span className="group-count">{conflicts.length}</span>}
      </div>
      {conflicts.map((c) => renderRow(c, false))}
      {resolved.map((c) => renderRow(c, true))}
    </div>
  );
}

function FlagGroup({ flags }) {
  const [openId, setOpenId] = useState(null);
  return (
    <div className="flag-group">
      <div className="flag-group-head">
        <span className="alert-icon sm">⚑</span>
        Monitoring flags <span className="flag-group-count">{flags.length}</span>
      </div>
      {flags.map((f) => {
        const open = openId === f.id;
        return (
          <div className={`flag-row ${open ? "open" : ""}`} key={f.id}>
            <button className="flag-row-head" onClick={() => setOpenId(open ? null : f.id)}>
              <span className={`sev-dot ${f.severity}`} />
              <span className="flag-row-title">{f.title}</span>
              <span className="banner-chevron">{open ? "▾" : "▸"}</span>
            </button>
            {open && <div className="flag-row-detail">{f.detail}</div>}
          </div>
        );
      })}
    </div>
  );
}

function ActionCard({ action, editing, onStartEdit, onEditChange, onApprove, onDismiss }) {
  // Only one action is visible at a time (pager), so show its draft by default.
  const [showBody, setShowBody] = useState(true);
  const expanded = showBody || !!editing;
  return (
    <div className={`action-card ${expanded ? "expanded" : ""}`}>
      <div className="action-head">
        <span className={`action-type ${action.type}`}>{ACTION_TYPE_LABEL[action.type] || action.type}</span>
        <div className="action-subject">{action.subject}</div>
        <div className="action-recipient">To: {action.recipient || "chart"}</div>
      </div>
      <div className="action-reason">{action.reason}</div>
      {editing ? (
        <textarea
          className="action-body-edit"
          value={editing.body}
          onChange={(e) => onEditChange(e.target.value)}
        />
      ) : (
        showBody && <div className="action-body">{action.body}</div>
      )}
      <div className="action-buttons">
        <button className="btn-approve" onClick={onApprove}>Approve &amp; send</button>
        {!editing && (
          <button className="btn-ghost" onClick={() => setShowBody((s) => !s)}>
            {showBody ? "Hide draft" : "View draft"}
          </button>
        )}
        <button className="btn-edit" onClick={() => { setShowBody(true); onStartEdit(); }}>Edit</button>
        <button className="btn-dismiss" onClick={onDismiss}>Dismiss</button>
      </div>
    </div>
  );
}

function AgentRunInline({ run }) {
  const doneCount = STAGES.filter(([s]) => run.stages[s] === "done").length;
  const pct = run.complete ? 100 : Math.round((doneCount / STAGES.length) * 100);
  return (
    <div className="run-inline">
      <div className="run-head">
        <span className="run-glyph">⇄</span>
        <span className="run-title">Baton&nbsp;Rx Agent</span>
        <span className="run-live">
          <span className="run-live-dot" />
          {run.complete ? "complete" : "reasoning"}
        </span>
        <span className="run-count">{doneCount}/{STAGES.length}</span>
      </div>

      <div className="run-track">
        <div className="run-fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="run-stages">
        {STAGES.map(([s, label], i) => {
          const st = run.stages[s] || "pending";
          const result = run.results[s];
          return (
            <div key={s} className={`run-stage ${st}`}>
              <span className="run-stage-icon">
                {st === "active" ? (
                  <span className="run-spinner" />
                ) : st === "done" ? (
                  <span className="run-check">✓</span>
                ) : (
                  <span className="run-num">{i + 1}</span>
                )}
              </span>
              <div className="run-stage-body">
                <div className="run-stage-label">{label}</div>
                {st === "done" && result && <div className="run-stage-result">{result}</div>}
                {st === "active" && <div className="run-stage-result muted">working…</div>}
              </div>
            </div>
          );
        })}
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
