import type { UsageSummary } from "@/lib/agents/usage-summary";

export function sampleUsage(): UsageSummary {
  return {
    schema: "usage-summary.v1",
    start: "2026-12-01T00:00:00Z",
    end_exclusive: "2026-12-02T00:00:00Z",
    coverage: "partial",
    projects: ["alpha", "bravo", "charlie", "delta", "echo"].map((project, index) => ({
      project,
      responses: 10 + 4 * index,
      input_tokens: 100,
      cached_input_tokens: 30,
      output_tokens: 20,
      helper_tokens: index === 0 ? null : 50,
      launches: 2,
      messages: 4,
      tool_elapsed_ms: 700,
      wait_ms: 30,
    })),
    ledger: { settled_count: 1, settled_micro_usd: 1, held_count: 0, held_micro_usd: 0, unmatched_count: null },
    inference: { attempts: 1, retries: 0, fallbacks: 0, request_ms: 200, local_ms: null },
  };
}
