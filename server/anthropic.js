import Anthropic from "@anthropic-ai/sdk";

export const client = new Anthropic();

export const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5";

/**
 * Run one pipeline stage as a schema-constrained Claude call.
 * Structured outputs guarantee schema-valid JSON; we still parse defensively
 * and retry once on any failure (malformed output, transient API error).
 */
export async function callStage({ stage, system, user, schema, maxTokens = 8000, thinking = "off", effort = "medium" }) {
  const started = Date.now();
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        // Mechanical stages run thinking-off for latency; clinical-reasoning
        // stages use adaptive thinking with bounded effort.
        thinking: thinking === "off" ? { type: "disabled" } : { type: "adaptive" },
        output_config: {
          format: { type: "json_schema", schema },
          ...(thinking === "off" ? {} : { effort }),
        },
      });
      if (response.stop_reason === "refusal") {
        throw new Error(`Stage ${stage}: model refused`);
      }
      if (response.stop_reason === "max_tokens") {
        throw new Error(`Stage ${stage}: output truncated at max_tokens`);
      }
      const text = response.content.find((b) => b.type === "text")?.text ?? "";
      const parsed = JSON.parse(text);
      const elapsedMs = Date.now() - started;
      console.log(
        `[pipeline] ${stage} ok in ${elapsedMs}ms (attempt ${attempt}, ` +
          `${response.usage.input_tokens} in / ${response.usage.output_tokens} out)`
      );
      return { output: parsed, elapsedMs, usage: response.usage, attempts: attempt };
    } catch (err) {
      lastError = err;
      console.warn(`[pipeline] ${stage} attempt ${attempt} failed: ${err.message}`);
    }
  }
  throw lastError;
}
