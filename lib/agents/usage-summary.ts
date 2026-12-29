import { z } from "zod";

export const MAX_USAGE_BYTES = 16 * 1024;
// Local labels come from the selected export. Never embed an account or project roster.
const projectLabel = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/).max(32);
const metric = z.int().nonnegative().nullable();
const timestamp = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/).refine((value) => {
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.replace("Z", ".000Z");
});

const projectUsage = z.strictObject({
  project: projectLabel,
  responses: metric,
  input_tokens: metric,
  cached_input_tokens: metric,
  output_tokens: metric,
  helper_tokens: metric,
  launches: metric,
  messages: metric,
  tool_elapsed_ms: metric,
  wait_ms: metric,
}).refine(({ cached_input_tokens: cached, input_tokens: input, output_tokens: output, helper_tokens: helper }) =>
  (cached === null || input === null || cached <= input) &&
  (helper === null || input === null || output === null || helper <= input + output)
);

// Zod emits fields in schema order. Fix row order too so equivalent exports have a stable identity.
export const usageSummary = z.strictObject({
  schema: z.literal("usage-summary.v1"),
  start: timestamp,
  end_exclusive: timestamp,
  projects: z.array(projectUsage).length(5)
    .refine((rows) => new Set(rows.map((row) => row.project)).size === 5)
    .transform((rows) => rows.sort((a, b) => a.project.localeCompare(b.project, "en"))),
  ledger: z.strictObject({
    settled_count: metric,
    settled_micro_usd: metric,
    held_count: metric,
    held_micro_usd: metric,
    unmatched_count: metric,
  }),
  inference: z.strictObject({
    attempts: metric,
    retries: metric,
    fallbacks: metric,
    request_ms: metric,
    local_ms: metric,
  }),
  coverage: z.enum(["partial", "complete"]),
}).refine(({ start, end_exclusive }) => {
  const ms = Date.parse(end_exclusive) - Date.parse(start);
  return ms >= 1000 && ms <= 31 * 86_400_000;
});

export type UsageSummary = z.infer<typeof usageSummary>;
/** Reject invalid UTF-8, duplicate keys and rounded fractional literals before accepting an export. */
export function decodeUsageJson(bytes: Uint8Array): unknown {
  if (bytes.byteLength > MAX_USAGE_BYTES) throw new Error("Oversized usage summary");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const parsed = JSON.parse(text);
  const keyCount = (json: string) => json.match(/"\s*:/g)?.length ?? 0;
  if (keyCount(text) !== keyCount(JSON.stringify(parsed)) || /[\[,:]\s*-?\d+[.eE]/.test(text)) {
    throw new Error("Invalid usage summary");
  }
  return parsed;
}
