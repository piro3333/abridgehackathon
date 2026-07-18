// Evaluation framework content — designed by the clinical evaluation lead.
// The live harness results rendered below this content come from
// /api/eval/* (written by eval/score.js, eval/variance.js, eval/judge.js).

export const evalFramework = {
  draft: false,
  title: "Evaluation framework",
  subtitle:
    "How Baton Rx output is measured before it is trusted: deterministic gates first, per-stage scores against physician-adjudicated gold labels, and run-to-run variance — with no blended composite score, ever.",

  banners: [
    "Every claim sourced",
    "Every med owned",
    "Every conflict named",
    "Every run stable",
  ],

  principles: [
    {
      title: "Gates, then scores — never averaged",
      detail:
        "Deterministic gates (verbatim source spans, legal ledger transitions, confidence contradictions) are pass/fail checklist items. Stage scores are reported separately. Nothing is blended into a single number.",
    },
    {
      title: "Two-physician gold labels",
      detail:
        "Gold labels per (chart, note) are authored by two independent physicians and adjudicated. The scorer refuses to report final numbers while any gold file is in DRAFT — every report carries a watermark until adjudication completes.",
    },
    {
      title: "Unplanted findings are adjudicated, not penalized",
      detail:
        "Extra pipeline findings are classed required / acceptable / noise / harmful by physician review. Recall is scored only against required; acceptable earns and loses nothing; noise counts toward alert fatigue.",
    },
    {
      title: "Patient drafts scored as if they ship",
      detail:
        "Pending-approval status does not soften evaluation. Patient-facing drafts get deterministic safety checks: drug and dose cross-checked against the ledger, reading level at Flesch-Kincaid grade ≤ 8.",
    },
  ],

  stages: [
    {
      stage: "1 · Extract",
      measures: "Claim-level precision / recall; source-span faithfulness",
      method: "Deterministic verbatim-substring gate on every span + gold-claim comparison",
      metric: "Claim recall / precision; span gate pass",
    },
    {
      stage: "2 · Reconcile",
      measures: "Per-med diff-category accuracy (closed world, six classes)",
      method: "Gold ledger_diff comparison + ledger-integrity invariants",
      metric: "Diff accuracy; invariant pass",
    },
    {
      stage: "3 · Ownership",
      measures: "Five-state accuracy (1.0 gold / 0.5 also-acceptable) + confidence discrimination",
      method: "Physician-adjudicated labels; accuracy by confidence bucket (monotonicity, not calibration)",
      metric: "Weighted accuracy; monotone high ≥ med ≥ low",
    },
    {
      stage: "4 · Conflict scan",
      measures: "Recall over required findings; PPV over emitted flags; flags-per-note",
      method: "Adjudicated finding classes; unadjudicated flags quarantined for physician review",
      metric: "Required recall; PPV (post-adjudication); alert burden",
    },
    {
      stage: "5 · Actions",
      measures: "Necessity coverage + deterministic safety of patient-facing drafts",
      method: "Gold necessary-action match (recipient + intent) + drug/dose ledger cross-check + readability",
      metric: "Coverage; drug×ledger ✓; FK grade ≤ 8",
    },
  ],

  severity: [
    {
      level: "Critical",
      color: "danger",
      definition: "Gates — pass/fail, never averaged into anything",
      examples:
        "Fabricated or unsourced content · wrong patient-facing drug/dose/stop-start instruction · false-owned label on an orphaned med · missed required finding in ANY variance run · illegal ledger mutation",
    },
    {
      level: "Major",
      color: "warn",
      definition: "Weighted errors",
      examples:
        "Wrong ownership at med/low confidence · missed required finding · harmful-class extra flag · action to wrong recipient",
    },
    {
      level: "Minor",
      color: "muted",
      definition: "Weighted errors, low stakes",
      examples: "Noise flags (alert fatigue) · weak rationale · readability fail",
    },
  ],

  adjudication: {
    intro:
      "The pipeline surfaces defensible findings beyond what annotators planted. Every unplanted finding is classified by two-physician review rather than auto-scored:",
    classes: [
      { name: "Required", detail: "must always be surfaced — counts against recall if missed" },
      { name: "Acceptable", detail: "clinically defensible — neither rewarded nor penalized" },
      { name: "Noise", detail: "true but trivial — counts toward the alert-fatigue rate" },
      { name: "Harmful", detail: "wrong or dangerous — severity-weighted penalty" },
    ],
  },

  varianceLine: "A safety system is as good as its worst run.",
};
