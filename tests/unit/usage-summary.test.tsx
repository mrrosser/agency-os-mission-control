import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentUsage, UsageReport } from "@/components/operations/AgentUsage";
import { decodeUsageJson, usageSummary } from "@/lib/agents/usage-summary";
import { sampleUsage } from "@/tests/fixtures/usage-summary";

describe("usage-summary.v1", () => {
  it("exposes a local file preview without upload or retrieval controls", () => {
    const markup = renderToStaticMarkup(<AgentUsage />);
    expect(markup).toContain("Sync is off");
    expect(markup).toContain("Preview file");
    expect(markup).not.toMatch(/Load saved|save privately|<form/);
  });

  it("canonicalizes row order and preserves unknowns and zeroes", () => {
    const data = sampleUsage();
    data.projects.reverse();
    expect(usageSummary.parse(data)).toEqual(sampleUsage());
  });

  it("requires five distinct bounded project labels, every key and bounded subset counts", () => {
    const data = sampleUsage();
    const row = data.projects[0];
    for (const patch of [
      { project: "a".repeat(33) }, { project: "bravo" }, { project: "raw/path" }, { project: "a--b" }, { project: "é" }, { responses: undefined }, { path: "file" },
      { cached_input_tokens: 101 }, { helper_tokens: 121 }, { wait_ms: -1 }, { messages: "10" },
      { launches: false }, { output_tokens: 1.5 }, { input_tokens: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      expect(usageSummary.safeParse({ ...data, projects: [{ ...row, ...patch }, ...data.projects.slice(1)] }).success).toBe(false);
    }
    expect(usageSummary.safeParse({ ...data, projects: data.projects.slice(1) }).success).toBe(false);
    expect(usageSummary.safeParse({ ...data, ledger: { ...data.ledger, raw: [] } }).success).toBe(false);
    expect(usageSummary.safeParse({ ...data, inference: { ...data.inference, prompt: "" } }).success).toBe(false);
  });

  it("allows 1 second to 31 days with real whole UTC seconds only", () => {
    const data = sampleUsage();
    for (const end_exclusive of [
      data.start, "2026-12-01T01:00:00.100Z", "2026-12-01T01:00:00+00:00",
      "2027-01-01T00:00:01Z", "2026-12-31T24:00:00Z", "2026-12-01",
    ]) expect(usageSummary.safeParse({ ...data, end_exclusive }).success).toBe(false);
    for (const end_exclusive of ["2026-12-01T00:00:01Z", "2027-01-01T00:00:00Z"]) {
      expect(usageSummary.safeParse({ ...data, end_exclusive }).success).toBe(true);
    }
  });

  it("rejects duplicate keys, malformed UTF-8 and fractions lost to rounding", () => {
    expect(() => decodeUsageJson(Buffer.from('{"a":0,"a":1}'))).toThrow();
    expect(() => decodeUsageJson(Uint8Array.of(0xff))).toThrow();
    expect(() => decodeUsageJson(Buffer.from('{"a":1.0000000000000001}'))).toThrow();
  });

  it("separates baseline, unpriced tokens, settlements, holds and unknowns", () => {
    const markup = renderToStaticMarkup(<UsageReport summary={sampleUsage()} />);
    for (const text of ["Partial coverage", "$200 / month", "unpriced", "Settled", "$0.000001", "On hold", "Unknown", "echo"]) {
      expect(markup).toContain(text);
    }
  });
});
