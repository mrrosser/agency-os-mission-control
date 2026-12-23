import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/crm/rt-intake/route";
import { ApiError } from "@/lib/api/handler";
import { requireFirebaseAuth } from "@/lib/api/auth";
import { assertPortfolioRegistryAccess } from "@/lib/crm/portfolio-registry";
import { getAdminDb } from "@/lib/firebase-admin";

vi.mock("@/lib/api/auth", () => ({ requireFirebaseAuth: vi.fn() }));
vi.mock("@/lib/crm/portfolio-registry", () => ({ assertPortfolioRegistryAccess: vi.fn() }));
vi.mock("@/lib/firebase-admin", () => ({ getAdminDb: vi.fn() }));

const owner = "demo-owner";
const workspaceId = "workspace_default_" + owner;
const token = randomUUID();
const correlationId = randomUUID();
const url = "https://example.org/api/crm/rt-intake";
const context = { params: Promise.resolve({}) };
const item = {
  customerId: "rt-intake-" + randomUUID(), businessUnit: "rt_solutions", pipelineStage: "lead_capture",
  companyName: null, contactName: "Synthetic Test", service: "speaking", securityTier: null,
  inquiryOffer: "ai-business-lab", offerCode: null, netlifyId: "b".repeat(24),
  fingerprint: "f".repeat(64), submittedAt: "2026-12-22T21:00:00Z",
};

function submit(body: unknown = item, extra: Record<string, string> = {}) {
  return POST(new NextRequest(url, {
    method: "POST", body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json", Authorization: "Bearer " + token,
      "X-Correlation-ID": correlationId, "X-Idempotency-Key": item.customerId, ...extra,
    },
  }), context);
}

function fakeDatabase() {
  const stored = new Map<string, Record<string, unknown>>();
  const tx = {
    get: async (id: string) => ({ exists: stored.has(id), data: () => stored.get(id) }),
    create: vi.fn((id: string, data: Record<string, unknown>) => {
      if (stored.has(id)) throw Error("Already exists");
      stored.set(id, data);
    }),
  };
  const get = async () => ({ docs: [...stored].map(([id, row]) => ({ id, data: () => row })) });
  const limit = vi.fn(() => ({ get }));
  const orderBy = vi.fn(() => ({ limit }));
  const collection = vi.fn((root: string) => {
    expect(root).toBe("workspaces");
    return { doc: (workspace: string) => {
      expect(workspace).toBe(workspaceId);
      return { collection: (name: string) => {
        expect(name).toBe("rt_intake");
        return { doc: (id: string) => id, orderBy };
      } };
    } };
  });
  const db = { collection, runTransaction: (execute: (transaction: typeof tx) => Promise<unknown>) => execute(tx) };
  vi.mocked(getAdminDb).mockReturnValue(db as never);
  return { stored, tx, limit, orderBy };
}

describe("CRM RT intake", () => {
  beforeEach(() => {
    vi.stubEnv("RT_INTAKE_OWNER_UID", owner);
    vi.stubEnv("RT_INTAKE_TOKEN", token);
    vi.mocked(requireFirebaseAuth).mockResolvedValue({ uid: owner } as never);
    vi.mocked(assertPortfolioRegistryAccess).mockResolvedValue({ workspaceId, role: "owner" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("creates only a private inbox receipt and replays the first identical inquiry", async () => {
    const { stored, tx } = fakeDatabase();
    const response = await submit();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({
      customerId: item.customerId, fingerprint: item.fingerprint, status: "received",
      correlationId, replayed: false,
    });
    expect(assertPortfolioRegistryAccess).toHaveBeenCalledWith(owner);
    expect(stored.get(item.customerId)).toEqual({ ...item, receivedAt: expect.anything() });
    const retry = await submit({ ...item, netlifyId: "c".repeat(24), submittedAt: "2026-12-22T21:01:00Z" });
    expect(await retry.json()).toMatchObject({ replayed: true, status: "received" });
    expect((await submit({ ...item, companyName: "Different" })).status).toBe(409);
    expect((await submit({ ...item, fingerprint: "a".repeat(64) })).status).toBe(409);
    expect(stored.get(item.customerId)).toMatchObject(item);
    expect(tx.create).toHaveBeenCalledTimes(1);
    expect(requireFirebaseAuth).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain(item.contactName);
  });

  it("rejects missing configuration and unbound submissions before any Firestore interaction", async () => {
    expect((await submit(item, { Authorization: "Bearer " + randomUUID() })).status).toBe(401);
    expect((await submit(item, { "X-Correlation-Id": "invalid" })).status).toBe(400);
    expect((await submit(item, { "X-Idempotency-Key": randomUUID() })).status).toBe(400);
    expect((await submit(item, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await submit({ ...item, note: "x".repeat(8200) })).status).toBe(413);
    const invalid = await submit({ ...item, raw: "Do not echo" });
    expect(invalid.status).toBe(400);
    expect(await invalid.text()).not.toContain("Do not echo");
    vi.stubEnv("RT_INTAKE_OWNER_UID", "");
    expect((await submit()).status).toBe(503);
    vi.stubEnv("RT_INTAKE_OWNER_UID", owner);
    vi.stubEnv("RT_INTAKE_TOKEN", "short");
    expect((await submit()).status).toBe(503);
    expect(assertPortfolioRegistryAccess).not.toHaveBeenCalled();
    expect(getAdminDb).not.toHaveBeenCalled();
  });

  it("limits display to the owner and excludes all internal receipt fields", async () => {
    const { stored, orderBy, limit } = fakeDatabase();
    stored.set(item.customerId, { ...item, receivedAt: new Date(), extraInternalField: "private" });
    const response = await GET(new NextRequest(url), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.json();
    const { fingerprint, ...visible } = item;
    expect(body).toEqual({ items: [visible], correlationId: expect.any(String) });
    expect(JSON.stringify(body)).not.toContain(fingerprint);
    expect(orderBy).toHaveBeenCalledWith("receivedAt", "desc");
    expect(limit).toHaveBeenCalledWith(50);
    expect(assertPortfolioRegistryAccess).toHaveBeenCalledWith(owner);
    expect((await GET(new NextRequest(url + "?uid=other"), context)).status).toBe(400);
  });

  it("enforces Firebase read authorization and active owner membership for both operations", async () => {
    vi.mocked(requireFirebaseAuth).mockRejectedValueOnce(new ApiError(401, "Authentication required"));
    const denied = await GET(new NextRequest(url, { headers: { Authorization: "Bearer " + token } }), context);
    expect(denied.status).toBe(401);
    expect(denied.headers.get("cache-control")).toContain("no-store");
    vi.mocked(requireFirebaseAuth).mockResolvedValueOnce({ uid: "other" } as never);
    expect((await GET(new NextRequest(url), context)).status).toBe(403);
    expect(assertPortfolioRegistryAccess).not.toHaveBeenCalled();
    vi.mocked(assertPortfolioRegistryAccess).mockResolvedValueOnce({ workspaceId, role: "admin" });
    expect((await GET(new NextRequest(url), context)).status).toBe(403);
    vi.mocked(assertPortfolioRegistryAccess).mockRejectedValueOnce(new ApiError(403, "Inactive"));
    expect((await submit()).status).toBe(403);
    expect(getAdminDb).not.toHaveBeenCalled();
  });
});
