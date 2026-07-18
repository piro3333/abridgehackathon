// JSON Schemas enforced via structured outputs (output_config.format).
// Convention: optional fields use "" (empty string) rather than null, so every
// object keeps a flat required/additionalProperties:false shape.

const str = { type: "string" };
const strArr = { type: "array", items: { type: "string" } };

export const OWNERSHIP_STATES = [
  "pcp_owned",
  "specialist_owned",
  "comanaged",
  "orphaned",
  "retired",
];

const sourceItem = {
  type: "object",
  properties: {
    type: { type: "string", enum: ["note_quote", "fhir", "inference"] },
    // note_quote: verbatim sentence from the consult note
    // fhir: FHIR resource id
    // inference: one-sentence description of the inference
    detail: str,
    noteId: str, // "" when not tied to a note
  },
  required: ["type", "detail", "noteId"],
  additionalProperties: false,
};

export const extractSchema = {
  type: "object",
  properties: {
    specialist: {
      type: "object",
      properties: { name: str, specialty: str },
      required: ["name", "specialty"],
      additionalProperties: false,
    },
    note_date: str,
    medications: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: str,
          dose: str, // "" if not stated
          action: {
            type: "string",
            enum: ["started", "stopped", "changed_to", "changed_from", "continued", "mentioned"],
          },
          counterpart: str, // for changed_to/changed_from: the other med in the substitution; else ""
          source_span: str, // verbatim sentence(s) from the note supporting this claim
        },
        required: ["name", "dose", "action", "counterpart", "source_span"],
        additionalProperties: false,
      },
    },
    management_statements: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["specialist_will_manage", "defer_to_pcp", "comanage", "continue_unchanged", "ambiguous"],
          },
          medication: str, // "" if statement is about the regimen generally
          source_span: str,
          interpretation: str, // one sentence: what this means for ownership
        },
        required: ["type", "medication", "source_span", "interpretation"],
        additionalProperties: false,
      },
    },
    follow_up: str, // "" if none stated
    silent_on: strArr, // chart meds in this specialist's domain the note does NOT address
  },
  required: ["specialist", "note_date", "medications", "management_statements", "follow_up", "silent_on"],
  additionalProperties: false,
};

export const reconcileSchema = {
  type: "object",
  properties: {
    medications: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ledger_id: str, // existing ledger id, or "" if the med is new to the chart
          proposed_id: str, // for new meds: a short kebab-case id; else ""
          name: str,
          dose: str,
          classification: {
            type: "string",
            enum: ["confirmed-active", "newly-started", "changed", "stopped", "chart-only", "note-only"],
          },
          replaced_by: str, // ledger_id/proposed_id of the replacement when classification=changed; else ""
          rationale: str,
          note_quote: str, // verbatim supporting sentence, "" if from FHIR only
          fhir_resource_id: str, // "" if not in FHIR
        },
        required: [
          "ledger_id",
          "proposed_id",
          "name",
          "dose",
          "classification",
          "replaced_by",
          "rationale",
          "note_quote",
          "fhir_resource_id",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["medications"],
  additionalProperties: false,
};

export const ownershipSchema = {
  type: "object",
  properties: {
    ledger_updates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: str,
          medication: str,
          dose: str,
          status: { type: "string", enum: ["active", "discontinued", "stale-entry"] },
          ownership: { type: "string", enum: OWNERSHIP_STATES },
          owner: str, // named clinician; for orphaned: "CONTESTED: <A> vs <B>"
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          rationale: str, // one sentence
          sources: { type: "array", items: sourceItem },
        },
        required: ["id", "medication", "dose", "status", "ownership", "owner", "confidence", "rationale", "sources"],
        additionalProperties: false,
      },
    },
  },
  required: ["ledger_updates"],
  additionalProperties: false,
};

export const conflictSchema = {
  type: "object",
  properties: {
    conflicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: str, // short kebab-case
          title: str,
          medications: strArr,
          prescribers: strArr, // the clinicians whose orders collide
          mechanism: str, // clinical mechanism of the interaction/duplication/hazard
          severity: { type: "string", enum: ["high", "moderate", "low"] },
          recommendation: str,
          source_spans: strArr, // verbatim evidence
        },
        required: ["id", "title", "medications", "prescribers", "mechanism", "severity", "recommendation", "source_spans"],
        additionalProperties: false,
      },
    },
    monitoring_flags: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: str,
          title: str,
          medications: strArr,
          detail: str,
          severity: { type: "string", enum: ["high", "moderate", "low"] },
          source_spans: strArr,
        },
        required: ["id", "title", "medications", "detail", "severity", "source_spans"],
        additionalProperties: false,
      },
    },
  },
  required: ["conflicts", "monitoring_flags"],
  additionalProperties: false,
};

export const actionsSchema = {
  type: "object",
  properties: {
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: str, // short kebab-case
          type: { type: "string", enum: ["message_to_specialist", "message_to_patient", "chart_note"] },
          recipient: str,
          subject: str,
          body: str,
          related_med_ids: strArr,
          related_conflict_id: str, // conflict this resolves, "" if none
          related_flag_id: str, // monitoring flag this resolves, "" if none
          reason: str, // one sentence: why this action is recommended
          on_approve: {
            type: "array",
            items: {
              type: "object",
              properties: {
                ledger_id: str,
                set_ownership: { type: "string", enum: [...OWNERSHIP_STATES, ""] },
                set_owner: str, // "" = unchanged
                set_confidence: { type: "string", enum: ["high", "medium", "low", ""] },
                append_rationale: str, // "" = nothing appended
              },
              required: ["ledger_id", "set_ownership", "set_owner", "set_confidence", "append_rationale"],
              additionalProperties: false,
            },
          },
        },
        required: [
          "id",
          "type",
          "recipient",
          "subject",
          "body",
          "related_med_ids",
          "related_conflict_id",
          "related_flag_id",
          "reason",
          "on_approve",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["actions"],
  additionalProperties: false,
};
