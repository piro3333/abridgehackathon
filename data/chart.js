// Patient chart derived from the synthetic-ambient-fhir-25 dataset.
// Patient: Isreal Delbert Howell (74919836-2db2-2f73-d2cf-5287a180b0ff)
// Source encounter: 2024-10-07 "Annual physical — geriatric cardiometabolic follow-up"
//
// The medication list below is the chart AS THE EHR SEES IT at demo start:
// it deliberately retains the two stale duplicate entries that the source
// dataset documents (simvastatin duplicate from a prior hospitalization,
// outdated metoprolol 50 mg ER entry) so the opening ledger is realistically wrong.

export const patient = {
  fhirId: "74919836-2db2-2f73-d2cf-5287a180b0ff",
  name: "Isreal Delbert Howell",
  birthDate: "1939-03-20",
  age: 85,
  gender: "male",
  pcp: "Dr. Alan Reyes, DO (Primary Care)",
  conditions: [
    "Ischemic heart disease s/p NSTEMI",
    "Essential hypertension",
    "Type 2 diabetes mellitus (new dx 10/2024)",
    "Hyperlipidemia",
    "Metabolic syndrome",
    "Anemia (historical)",
    "Gingivitis",
  ],
  recentLabs: {
    date: "2024-10-07",
    values: {
      "HbA1c": "5.45 %",
      "Glucose": "66.8 mg/dL",
      "Potassium": "5.16 mmol/L (upper margin)",
      "Creatinine": "0.6 mg/dL",
      "eGFR": ">90 mL/min/1.73m2",
      "LDL (direct)": "148.6 mg/dL",
    },
  },
  // What the PCP believes about referrals — pipeline context for ownership reasoning.
  referralContext: [
    {
      date: "2024-10-21",
      specialty: "Cardiology",
      to: "Dr. Elena Vasquez, MD",
      reason:
        "Post-NSTEMI follow-up; progressive exertional angina on recent annual exam. Please advise on anti-anginal and secondary prevention regimen.",
    },
    {
      date: "2024-12-20",
      specialty: "Endocrinology",
      to: "Dr. Sarah Okafor, MD",
      reason:
        "New diagnosis of type 2 diabetes mellitus. Please assume diabetes management, including metformin titration and ongoing glycemic monitoring.",
    },
  ],
};

// Initial chart medication list (MedicationRequest-derived).
// `status: "active"` = the EHR believes it is active. The two stale duplicates
// are also listed as active — that is the point of the demo's opening state.
export const initialMedications = [
  {
    id: "losartan-50",
    medication: "Losartan potassium 50 MG oral tablet",
    dose: "50 mg daily",
    rxnorm: "979480",
    fhirResourceId: "medreq-losartan-50-2023",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale: "Long-standing antihypertensive prescribed and refilled by PCP.",
    sources: [{ type: "fhir", resourceId: "medreq-losartan-50-2023" }],
  },
  {
    id: "metoprolol-er-100",
    medication: "Metoprolol succinate ER 100 MG oral tablet (24 HR)",
    dose: "100 mg daily",
    rxnorm: "866414",
    fhirResourceId: "medreq-metoprolol-100-2023",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale: "Post-MI beta blocker, currently refilled by PCP.",
    sources: [{ type: "fhir", resourceId: "medreq-metoprolol-100-2023" }],
  },
  {
    id: "metoprolol-er-50",
    medication: "Metoprolol succinate ER 50 MG oral tablet (24 HR)",
    dose: "50 mg daily",
    rxnorm: "866412",
    fhirResourceId: "medreq-metoprolol-50-2021",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "low",
    rationale:
      "Outdated entry from prior titration; superseded by the 100 mg ER order but never discontinued in the chart.",
    sources: [{ type: "fhir", resourceId: "medreq-metoprolol-50-2021" }],
  },
  {
    id: "atorvastatin-20",
    medication: "Atorvastatin 20 MG oral tablet",
    dose: "20 mg nightly",
    rxnorm: "617312",
    fhirResourceId: "medreq-atorvastatin-20-2023",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale: "Secondary-prevention statin managed by PCP.",
    sources: [{ type: "fhir", resourceId: "medreq-atorvastatin-20-2023" }],
  },
  {
    id: "simvastatin-20",
    medication: "Simvastatin 20 MG oral tablet",
    dose: "20 mg nightly",
    rxnorm: "312961",
    fhirResourceId: "medreq-simvastatin-20-2019",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "low",
    rationale:
      "Duplicate statin entry originating from a prior hospitalization discharge; patient takes atorvastatin.",
    sources: [{ type: "fhir", resourceId: "medreq-simvastatin-20-2019" }],
  },
  {
    id: "aspirin-81",
    medication: "Aspirin 81 MG oral tablet",
    dose: "81 mg daily",
    rxnorm: "243670",
    fhirResourceId: "medreq-aspirin-81-2023",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale: "Post-MI antiplatelet, managed by PCP.",
    sources: [{ type: "fhir", resourceId: "medreq-aspirin-81-2023" }],
  },
  {
    id: "nitroglycerin-spray",
    medication: "Nitroglycerin 0.4 MG/actuation mucosal spray",
    dose: "0.4 mg PRN chest pain",
    rxnorm: "705129",
    fhirResourceId: "medreq-ntg-spray-2023",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale: "PRN anti-anginal on file since NSTEMI.",
    sources: [{ type: "fhir", resourceId: "medreq-ntg-spray-2023" }],
  },
  {
    id: "hctz-25",
    medication: "Hydrochlorothiazide 25 MG oral tablet",
    dose: "25 mg each morning",
    rxnorm: "310798",
    fhirResourceId: "74919836-2db2-2f73-7dad-412e5b4e0a70",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale: "Started by PCP 10/2024 for hypertension.",
    sources: [{ type: "fhir", resourceId: "74919836-2db2-2f73-7dad-412e5b4e0a70" }],
  },
  {
    id: "metformin-er-500",
    medication: "Metformin hydrochloride ER 500 MG oral tablet (24 HR)",
    dose: "500 mg with evening meal",
    rxnorm: "860975",
    fhirResourceId: "74919836-2db2-2f73-8df9-321196380906",
    status: "active",
    ownership: "pcp_owned",
    owner: "Dr. Alan Reyes, DO",
    confidence: "high",
    rationale:
      "Started by PCP 10/2024 for new T2DM; endocrinology referral placed 12/2024 requesting they assume diabetes management.",
    sources: [{ type: "fhir", resourceId: "74919836-2db2-2f73-8df9-321196380906" }],
  },
];
