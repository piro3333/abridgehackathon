import React from "react";
import { evalFramework as fw } from "./evalData.js";

export default function EvalPage({ onBack }) {
  return (
    <div className="app eval-page">
      <div className="smart-context">
        <span className="wordmark"><span className="wordmark-glyph">⇄</span>Baton Rx</span>
        <span className="smart-context-badge">QUALITY &amp; SAFETY</span>
        <span>Evaluation framework for agent output</span>
        {onBack && (
          <button className="smart-context-back" onClick={onBack}>◂ Back to ledger</button>
        )}
      </div>

      <header className="header eval-head">
        <div>
          <div className="patient-name">
            {fw.title}
            {fw.draft && <span className="draft-tag">Draft — final clinical review pending</span>}
          </div>
          <div className="patient-meta eval-subtitle">{fw.subtitle}</div>
        </div>
      </header>

      {/* Principles */}
      <div className="eval-principles">
        {fw.principles.map((p) => (
          <div className="eval-principle" key={p.title}>
            <div className="eval-principle-title">{p.title}</div>
            <div className="eval-principle-detail">{p.detail}</div>
          </div>
        ))}
      </div>

      {/* Per-stage dimensions */}
      <div className="panel eval-section">
        <div className="panel-title">Per-stage evaluation dimensions</div>
        <table className="ledger eval-table">
          <thead>
            <tr>
              <th style={{ width: "13%" }}>Pipeline stage</th>
              <th style={{ width: "30%" }}>What is measured</th>
              <th style={{ width: "34%" }}>Method</th>
              <th>Primary metrics</th>
            </tr>
          </thead>
          <tbody>
            {fw.stages.map((s) => (
              <tr key={s.stage}>
                <td className="eval-stage-name">{s.stage}</td>
                <td>{s.measures}</td>
                <td className="eval-method">{s.method}</td>
                <td className="eval-metric">{s.metric}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="eval-two-col">
        {/* Severity taxonomy */}
        <div className="panel eval-section">
          <div className="panel-title">Severity taxonomy — errors weighted by harm</div>
          <div className="eval-severity">
            {fw.severity.map((s) => (
              <div className="eval-sev-row" key={s.level}>
                <span className={`eval-sev-badge ${s.color}`}>{s.level}</span>
                <div>
                  <div className="eval-sev-def">{s.definition}</div>
                  <div className="eval-sev-ex">{s.examples}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Adjudication of unplanted findings */}
        <div className="panel eval-section">
          <div className="panel-title">Adjudicating findings beyond the gold set</div>
          <div className="eval-adjudication">
            <p className="eval-adj-intro">{fw.adjudication.intro}</p>
            {fw.adjudication.classes.map((c) => (
              <div className="eval-adj-row" key={c.name}>
                <span className="eval-adj-name">{c.name}</span>
                <span className="eval-adj-detail">{c.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Worked example */}
      <div className="panel eval-section">
        <div className="panel-title">Worked example — scored pipeline run</div>
        {fw.workedExample ? (
          <div className="eval-worked">
            <div className="eval-worked-label">{fw.workedExample.runLabel}</div>
            <table className="ledger eval-table">
              <thead>
                <tr>
                  <th style={{ width: "30%" }}>Dimension</th>
                  <th style={{ width: "18%" }}>Score</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {fw.workedExample.rows.map((r) => (
                  <tr key={r.dimension}>
                    <td className="eval-stage-name">{r.dimension}</td>
                    <td className="eval-metric">{r.score}</td>
                    <td>{r.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {fw.workedExample.summary && <p className="eval-worked-summary">{fw.workedExample.summary}</p>}
          </div>
        ) : (
          <div className="empty" style={{ padding: "16px 18px" }}>
            Pending: a live pipeline run of the cardiology consult scored against this rubric.
          </div>
        )}
      </div>
    </div>
  );
}
