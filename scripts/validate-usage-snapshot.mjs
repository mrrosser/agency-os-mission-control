import { readFile, stat } from "node:fs/promises";
import { MAX_USAGE_BYTES, decodeUsageJson, usageSummary } from "../lib/agents/usage-summary.ts";

try {
  const file = process.argv[2];
  const metadata = await stat(file);
  if (!metadata.isFile() || metadata.size > MAX_USAGE_BYTES) throw new Error();
  usageSummary.parse(decodeUsageJson(await readFile(file)));
  console.log("Valid usage-summary.v1 aggregate. No upload performed.");
} catch {
  console.error("Expected a valid usage-summary.v1 JSON file up to 16 KiB.");
  process.exitCode = 1;
}
