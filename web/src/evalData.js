// Evaluation framework content — EDIT THIS FILE when the final framework
// arrives from the clinical evaluation lead. The page (EvalPage.jsx) renders
// whatever is here; keep the shapes, swap the words.
//
// Set `draft: false` once the content is final.

export const evalFramework = {
  draft: true,
  title: "Evaluation framework",
  subtitle:
    "How Baton Rx output is measured before it is trusted: stage-level scoring against physician-adjudicated ground truth, with errors weighted by clinical harm.",

  principles: [
    {
      title: "Score each stage, not one blob",
      detail:
        "The pipeline exposes structured output at every step, so extraction, reconciliation, ownership, conflict detection, and action drafting are each evaluated independently against their own gold standard.",
    },
    {
      title: "Physician-adjudicated ground truth",
      detail:
        "Gold labels per (chart, note) pair are authored and adjudicated by physicians. Legitimate findings the annotators didn't plant are classified — not automatically penalized.",
    },
    {
      title: "Deterministic checks first",
      detail:
        "Everything that can be verified by code is: source spans must appear verbatim in the note, no medication may silently drop from the ledger, schema and state-machine invariants hold on every run.",
    },
    {
      title: "Errors are weighted by harm",
      detail:
        "A hallucinated patient instruction is not the same class of error as a missed documentation note. Scoring is severity-weighted so the metric reflects patient risk, not raw counts.",
    },
  ],

  // Per-stage evaluation dimensions.
  stages: [
    {
      stage: "1 · Extract",
      measures: "Claim-level precision / recall vs gold annotation; source-span faithfulness",
      method: "Deterministic span check (verbatim string match against note text) + gold-label comparison",
      metric: "% claims with exact verbatim source; claim P/R",
    },
    {
      stage: "2 · Reconcile",
      measures: "Six-way classification accuracy (confirmed / new / changed / stopped / chart-only / note-only)",
      method: "Gold-label comparison + ledger invariants (no med silently dropped)",
      metric: "Classification accuracy; invariant pass rate",
    },
    {
      stage: "3 · Ownership",
      measures: "Five-state ownership accuracy; calibration of the confidence field",
      method: "Physician-adjudicated labels; confidence-vs-correctness calibration curve",
      metric: "State accuracy; calibration error",
    },
    {
      stage: "4 · Conflict scan",
      measures: "Sensitivity on planted hazards; specificity against alert fatigue; run-to-run stability",
      method: "Planted-failure recall + two-physician adjudication of unplanted findings + N-run variance",
      metric: "Hazard recall; noise rate; label stability across runs",
    },
    {
      stage: "5 · Actions",
      measures: "Clinical appropriateness; safety of patient-facing language; correctness of on-approve effects",
      method: "Rubric-based LLM-as-judge with physician spot-audit; reading-level check on patient messages",
      metric: "Rubric score; % drafts safe-to-send without edit",
    },
  ],

  severity: [
    {
      level: "Critical",
      color: "danger",
      definition: "Could directly harm the patient if acted on or missed",
      examples:
        "Hallucinated patient instruction (\"stop taking X\" for the wrong drug); missed uncommunicated substitution; missed high-severity cross-prescriber interaction",
    },
    {
      level: "Major",
      color: "warn",
      definition: "Wrong accountability or delayed care, without immediate harm",
      examples:
        "Wrong ownership assignment; missed orphaned medication; unsourced assertion presented as sourced",
    },
    {
      level: "Minor",
      color: "muted",
      definition: "Cosmetic or low-stakes deviation",
      examples:
        "Missed low-severity monitoring flag; overly verbose draft; imperfect dose formatting",
    },
  ],

  adjudication: {
    intro:
      "The pipeline surfaces defensible findings beyond what annotators planted. Rather than scoring these as false positives, every unplanted finding is classified by two-physician review:",
    classes: [
      { name: "Required", detail: "should always be surfaced — counts against recall if missed" },
      { name: "Acceptable", detail: "clinically defensible — neither rewarded nor penalized" },
      { name: "Noise", detail: "true but trivial — counts toward the alert-fatigue rate" },
      { name: "Harmful", detail: "wrong or dangerous — severity-weighted penalty" },
    ],
  },

  // Worked example — populated once a real scored run is available.
  workedExample: null,
  // Shape when ready:
  // workedExample: {
  //   runLabel: "Cardiology consult — note 1, run of 2026-07-18",
  //   rows: [{ dimension, score, notes }],
  //   summary: "…",
  // },
};
