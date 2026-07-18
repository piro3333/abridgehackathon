import React, { useEffect, useState } from "react";
import { evalFramework as fw } from "./evalData.js";

const pct = (x) => (x === null || x === undefined || Number.isNaN(x) ? "n/a" : `${Math.round(x * 100)}%`);

export default function EvalPage({ onBack }) {
  const [score, setScore] = useState(null);
  const [variance, setVariance] = useState(null);
  const [judgeR, setJudgeR] = useState(null);

  useEffect(() => {
    const grab = (kind, set) =>
      fetch(`/api/eval/${kind}`).then((r) => (r.ok ? r.json() : null)).then(set).catch(() => {});
    grab("score", setScore);
    grab("variance", setVariance);
    grab("judge", setJudgeR);
  }, []);

  const draft = score?.draft_watermark || variance?.draft_watermark;

  return (
    <div className="app eval-page">
      <div className="smart-context">
        <span className="wordmark"><span className="wordmark-glyph">⇄</span>Baton Rx</span>
        <span className="smart-context-badge">QUALITY &amp; SAFETY</span>
        <span>Evaluation harness for agent output</span>
        {onBack && (
          <button className="smart-context-back" onClick={onBack}>◂ Back to ledger</button>
        )}
      </div>

      <header className="header eval-head">
        <div>
          <div className="patient-name">{fw.title}</div>
          <div className="patient-meta eval-subtitle">{fw.subtitle}</div>
          <div className="eval-banners">
            {fw.banners.map((b) => (
              <span className="eval-banner" key={b}>{b}</span>
            ))}
          </div>
        </div>
      </header>

      {/* ── Live harness results ── */}
      {score ? (
        <>
          {draft && (
            <div className="eval-draft-banner">
              ⚠ DRAFT gold labels — numbers are provisional pending two-physician adjudication (A1 packet outstanding).
            </div>
          )}
          <div className="panel eval-section">
            <div className="panel-title">
              Gates checklist — {score.note_id}
              <span className="count-chip">pass/fail · never averaged</span>
            </div>
            <div className="eval-gates">
              {score.gates.map((g) => (
                <div className={`eval-gate ${g.pass ? "pass" : "fail"}`} key={g.name}>
                  <span className="eval-gate-mark">{g.pass ? "✓" : "✗"}</span>
                  <div>
                    <div className="eval-gate-name">{g.name}</div>
                    {(g.violations || []).map((v, i) => (
                      <div className="eval-gate-violation" key={i}>{v}</div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel eval-section">
            <div className="panel-title">Per-stage scorecard <span className="count-chip">no composite score</span></div>
            <table className="ledger eval-table">
              <thead>
                <tr><th style={{ width: "16%" }}>Stage</th><th>Result</th><th>Open items</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td className="eval-stage-name">Extract</td>
                  <td className="eval-metric">recall {pct(score.stages.extract.recall)} · precision {pct(score.stages.extract.precision)}</td>
                  <td className="eval-method">{[...score.stages.extract.missed.map((m) => `missed: ${m}`), ...score.stages.extract.unmatched_pipeline_claims].join(" · ") || "—"}</td>
                </tr>
                <tr>
                  <td className="eval-stage-name">Reconcile</td>
                  <td className="eval-metric">accuracy {pct(score.stages.reconcile.accuracy)} ({score.stages.reconcile.n_scored} adjudicated · {score.stages.reconcile.n_pending} pending)</td>
                  <td className="eval-method">{score.stages.reconcile.rows.filter((r) => r.status === "scored" && !r.correct).map((r) => `${r.med}: "${r.pipeline}" vs gold "${r.gold}"`).join(" · ") || "—"}</td>
                </tr>
                <tr>
                  <td className="eval-stage-name">Ownership</td>
                  <td className="eval-metric">
                    accuracy {pct(score.stages.ownership.accuracy)} ({score.stages.ownership.n_scored} adjudicated) · confidence {score.stages.ownership.monotone ? "monotone ✓" : "not monotone ✗"}
                  </td>
                  <td className="eval-method">{score.stages.ownership.comparisons.filter((c) => c.status === "scored" && c.credit === 0).map((c) => `${c.med}: ${c.pipeState} vs gold ${c.goldState}`).join(" · ") || "—"}</td>
                </tr>
                <tr>
                  <td className="eval-stage-name">Conflicts</td>
                  <td className="eval-metric">
                    required recall {score.stages.conflicts.n_required === 0 ? `n/a (${score.stages.conflicts.n_pending_findings} findings pending adjudication)` : pct(score.stages.conflicts.required_recall)} · {score.stages.conflicts.flags_per_note} flags emitted
                  </td>
                  <td className="eval-method">{score.stages.conflicts.unadjudicated_flags.length} flags quarantined for physician review</td>
                </tr>
                <tr>
                  <td className="eval-stage-name">Actions</td>
                  <td className="eval-metric">
                    necessity {score.stages.actions.n_necessary_adjudicated === 0 ? "n/a (gold pending)" : pct(score.stages.actions.necessity_coverage)} ·{" "}
                    {score.stages.actions.patient_draft_safety.map((s) => `FK ${s.fk_grade} ${s.fk_pass ? "✓" : "✗"} · drug×ledger ${s.drug_crosscheck ? "✓" : "✗"}`).join(" · ") || "no patient drafts"}
                  </td>
                  <td className="eval-method">{score.stages.actions.near_misses_for_review.join(" · ") || "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="panel eval-section">
          <div className="panel-title">Live harness results</div>
          <div className="empty" style={{ padding: "16px 18px" }}>
            No scored run yet — run <code>node eval/score.js note1</code> after ingesting a note.
          </div>
        </div>
      )}

      {variance && (
        <div className="panel eval-section">
          <div className="panel-title">
            Variance — {variance.note_id} × {variance.n} replays
            <span className="count-chip">“{fw.varianceLine}”</span>
          </div>
          <div className="eval-variance">
            <div className="eval-var-gate">
              {variance.n_required_adjudicated === 0 ? (
                <span>Required-finding gate: n/a — 0 findings adjudicated as required yet · flags per run: [{variance.flags_per_run.join(", ")}]</span>
              ) : variance.gate_all_runs_catch_required ? (
                <span className="ok">✓ {variance.n}/{variance.n} runs catch all required findings · worst-run recall {pct(variance.worst_run_required_recall)}</span>
              ) : (
                <span className="bad">✗ at least one run missed a required finding · worst-run recall {pct(variance.worst_run_required_recall)}</span>
              )}
            </div>
            <div className="eval-var-grid">
              {variance.med_stability.map((m) => (
                <div className={`eval-var-med ${m.stable ? "stable" : "flip"}`} key={m.med}>
                  <span>{m.stable ? "✓" : "✗"}</span> {m.med}
                  <span className="eval-var-states">{m.stable ? m.modal : m.states.join(" | ")}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {judgeR && (
        <div className="panel eval-section">
          <div className="panel-title">
            LLM judge — graded quality only
            <span className="count-chip">{judgeR.status}</span>
          </div>
          <div className="eval-judge">
            {judgeR.rationale_quality.map((s) => (
              <div className="eval-judge-row" key={`r-${s.id}`}>
                <span className="eval-judge-score">{s.score}/3</span> rationale · {s.id} — {s.comment}
              </div>
            ))}
            {judgeR.patient_message_quality.map((s, i) => (
              <div className="eval-judge-row" key={`p-${i}`}>
                <span className="eval-judge-score">{s.score}/3</span> patient draft · “{s.subject}” — {s.comment}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Framework reference ── */}
      <div className="eval-principles">
        {fw.principles.map((p) => (
          <div className="eval-principle" key={p.title}>
            <div className="eval-principle-title">{p.title}</div>
            <div className="eval-principle-detail">{p.detail}</div>
          </div>
        ))}
      </div>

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
        <div className="panel eval-section">
          <div className="panel-title">Severity legend</div>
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
    </div>
  );
}
