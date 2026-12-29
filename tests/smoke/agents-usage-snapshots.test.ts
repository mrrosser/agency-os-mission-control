import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/agents/usage-snapshots/latest/route";
import { POST } from "@/app/api/agents/usage-snapshots/route";

describe("preview-only release", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, "false", "true"])("disables reads and writes even with flag %s", async (flag) => {
    vi.stubEnv("AGENT_USAGE_SNAPSHOTS_ENABLED", flag);
    vi.stubEnv("AGENT_USAGE_OWNER_UIDS", "alpha");
    const ids = new Set<string | null>();
    for (const handler of [GET, POST]) {
      const response = handler();
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("x-correlation-id")).toBeTruthy();
      ids.add(response.headers.get("x-correlation-id"));
      expect(await response.json()).toEqual({ error: "Private sync is disabled" });
    }
    expect(ids.size).toBe(2);
  });
});
