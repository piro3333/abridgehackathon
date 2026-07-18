// The three synthetic consult notes, in arrival order.
// EDIT THIS FILE to adjust the clinical scenario — meds, doses, names, and
// management language all live here. The pipeline takes the raw `text` only;
// the other fields are display metadata for the UI.
//
// Scenario design:
//   Note 1 (Cardiology): losartan -> lisinopril switch (post-NSTEMI ACEi
//     preference), starts clopidogrel after PCI, claims metoprolol titration,
//     silent on statin. K+ 5.16 is deliberately unaddressed — the agent should
//     raise ACEi + borderline hyperkalemia as a monitoring flag.
//   Note 2 (GI): starts omeprazole. CYP2C19 collision with note 1's
//     clopidogrel, across two prescribers. No mention of cardiac regimen.
//   Note 3 (Endocrinology): "continue metformin per PCP" against a referral
//     that said "please assume diabetes management" -> documented bidirectional
//     orphan. HCTZ-glycemia mentioned as a minor secondary flag.

export const consultNotes = [
  {
    id: "note-1-cardiology",
    label: "Cardiology consult — Dr. Elena Vasquez",
    specialty: "Cardiology",
    author: "Dr. Elena Vasquez, MD",
    date: "2024-11-14",
    receivedVia: "fax",
    text: `LAKESHORE CARDIOVASCULAR ASSOCIATES
2200 Harbor Blvd, Suite 410 | Ph (555) 201-4400 | Fax (555) 201-4401
Elena Vasquez, MD, FACC — Interventional Cardiology

CONSULTATION FOLLOW-UP NOTE

Patient: Howell, Isreal D.        DOB: 03/20/1939 (85 y)
Date of Service: 11/14/2024
Referring Provider: Alan Reyes, DO — Lakeview Primary Care
RE: Post-NSTEMI follow-up, progressive exertional angina

Dear Dr. Reyes,

Thank you for referring Mr. Howell. As you know, he is an 85-year-old
gentleman with a history of NSTEMI, hypertension, hyperlipidemia, and newly
diagnosed type 2 diabetes, who reported progressive exertional chest
tightness with yard work since late summer.

INTERVAL EVENTS: Given his progressive symptoms and prior infarct, we
proceeded with coronary angiography on 11/07/2024, which demonstrated a 90%
stenosis of the mid-LAD. A drug-eluting stent was placed with excellent
angiographic result. He tolerated the procedure well.

ROS: Positive for exertional chest tightness (resolved post-PCI). Negative
for orthopnea, PND, syncope, palpitations. All other systems reviewed and
negative.

EXAM: BP 118/64, HR 62 regular. JVP normal. Lungs clear. No edema. Right
radial access site clean, no hematoma.

ASSESSMENT & PLAN:
1. CAD s/p DES to mid-LAD (11/07/2024). He has been started on clopidogrel
   75 mg daily, to continue for a minimum of 12 months of dual antiplatelet
   therapy alongside his aspirin 81 mg. Please avoid interruption of DAPT
   without cardiology input.
2. Hypertension / post-MI remodeling. We have switched his losartan 50 mg to
   lisinopril 10 mg daily, consistent with our practice preference for ACE
   inhibition in post-infarct patients with preserved renal function. He was
   instructed on the change at today's visit.
3. Beta blockade. We will manage titration of his metoprolol succinate going
   forward; anticipate uptitration to 150-200 mg daily as heart rate allows.
   We will adjust at his next visit with us.
4. Follow-up in cardiology clinic in 8 weeks. Repeat lipid panel deferred to
   that visit.

He is to continue his other home medications without change. It was a
pleasure to participate in the care of this delightful gentleman.

Sincerely,
Elena Vasquez, MD, FACC
Electronically signed 11/14/2024 16:42

CPT: 99214-25 | ICD-10: I25.10, I21.4 (hx), I10, E11.9
cc: Alan Reyes, DO (fax)`,
  },
  {
    id: "note-2-gi",
    label: "GI consult — Dr. Marcus Chen",
    specialty: "Gastroenterology",
    author: "Dr. Marcus Chen, MD",
    date: "2024-12-09",
    receivedVia: "fax",
    text: `BAYSIDE DIGESTIVE HEALTH, PLLC
814 Continental Ave | Ph (555) 887-2200 | Fax (555) 887-2201
Marcus Chen, MD — Gastroenterology

NEW PATIENT CONSULTATION

Patient: HOWELL, ISREAL        DOB: 03/20/1939
Seen: 12/09/2024
Referring: Alan Reyes, DO
Reason for consult: Retrosternal burning, regurgitation, nocturnal cough

HPI: 85-year-old male presents with roughly three months of retrosternal
burning, worse after evening meals and when recumbent, with occasional sour
regurgitation and a nocturnal cough. Symptoms are typical for
gastroesophageal reflux. No dysphagia, odynophagia, weight loss, melena, or
hematemesis. Appetite preserved. He notes his cardiologist recently
performed a stent procedure; his chest tightness with exertion has resolved
and the current burning is distinct in character, food-related, and
positional.

ROS: 10-point review otherwise negative except as above. No new dyspnea.

EXAM: Well-appearing. Abdomen soft, nontender, no organomegaly. Normal
bowel sounds.

IMPRESSION: Gastroesophageal reflux disease, uninvestigated, without alarm
features.

RECOMMENDATIONS:
1. We have started omeprazole 20 mg once daily, 30 minutes before breakfast,
   for an 8-week trial.
2. Lifestyle counseling provided: elevate head of bed, avoid late meals,
   limit caffeine.
3. If symptoms persist on therapy or alarm features develop, we will proceed
   with upper endoscopy. Given age, threshold for EGD is low if incomplete
   response at 8 weeks.
4. Return to GI clinic in 8 weeks or sooner as needed.

Thank you for this referral. We will keep you informed of his progress.

Marcus Chen, MD
Dictated but not read. Electronically signed 12/09/2024.

Billing: 99204 | K21.9
cc: referring provider`,
  },
  {
    id: "note-3-endocrinology",
    label: "Endocrinology consult — Dr. Sarah Okafor",
    specialty: "Endocrinology",
    author: "Dr. Sarah Okafor, MD",
    date: "2025-01-15",
    receivedVia: "fax",
    text: `METRO ENDOCRINE & DIABETES CENTER
501 Wellness Way, Floor 3 | Ph (555) 440-9100 | Fax (555) 440-9101
Sarah Okafor, MD — Endocrinology, Diabetes & Metabolism

CONSULTATION NOTE

Patient: Isreal D. Howell        DOB: 03/20/1939 (85M)
Date: 01/15/2025
Referring physician: Alan Reyes, DO
Referral reason (per referral letter): "New diagnosis of type 2 diabetes
mellitus. Please assume diabetes management, including metformin titration
and ongoing glycemic monitoring."

HPI: Pleasant 85-year-old gentleman referred for newly diagnosed type 2
diabetes. Diagnosis was made at his October annual exam in the context of
metabolic syndrome and established ischemic heart disease. He was started on
metformin ER 500 mg with the evening meal at that time. He reports no
hypoglycemic symptoms, no polyuria or polydipsia. He walks daily. Recent
cardiac intervention in November; he is recovering well.

DATA REVIEWED: HbA1c 5.45% (10/07/2024), fasting glucose 66.8 mg/dL. BMI
27.8. Home glucose logs not available.

ROS: Negative for hypoglycemia, visual change, paresthesias. Otherwise
reviewed and negative.

EXAM: BP 122/68, HR 64. Monofilament sensation intact bilaterally. No foot
lesions. Thyroid normal in size.

ASSESSMENT:
1. Type 2 diabetes mellitus, early, with excellent glycemic indices. In view
   of his age and a fasting glucose of 66.8, the priority is avoidance of
   hypoglycemia rather than intensification.
2. Metabolic syndrome; established ASCVD.

PLAN:
1. Continue metformin ER 500 mg daily per PCP. No titration indicated at
   this time given HbA1c well below target; we defer ongoing dose management
   and routine glycemic monitoring to the primary care physician.
2. We note thiazide therapy (hydrochlorothiazide) can modestly worsen
   glycemic control; no change recommended presently, simply an
   observation for the longitudinal record.
3. Repeat HbA1c in 6 months through PCP office; we are happy to see him
   back if A1c rises above 7.0% or therapy questions arise.
4. Follow up with our office in 6 months, or PRN.

Thank you for involving us in his care.

Sarah Okafor, MD
Electronically signed 01/15/2025 11:08
99204 | E11.9, E88.81
cc: A. Reyes, DO (fax)`,
  },
];
