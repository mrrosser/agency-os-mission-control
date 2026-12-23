import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const stubs = vi.hoisted(() => ({
  run: vi.fn(), rows: vi.fn(), doc: vi.fn(), create: vi.fn(), commit: vi.fn(), set: vi.fn(),
  provider: vi.fn(), secrets: vi.fn(),
}));
vi.mock("@/lib/api/handler", () => ({
  ApiError: class extends Error {
    constructor(public status: number, message: string) { super(message); }
  },
  withApiHandler: (fn: (ctx: object) => Promise<Response>) => (request: Request) =>
    fn({ request, log: { info: vi.fn(), warn: vi.fn() }, correlationId: "test" }),
}));
vi.mock("@/lib/api/auth", () => ({ requireFirebaseAuth: async () => ({ uid: "owner" }) }));
vi.mock("@/lib/api/secrets", () => ({ resolveSecret: stubs.secrets }));
vi.mock("@/lib/leads/sourcing", () => ({ sourceLeads: stubs.provider }));
vi.mock("@/lib/firebase-admin", () => ({
  getAdminDb: () => ({ collection: () => ({ doc: stubs.doc }), batch: () => stubs }),
}));

import { POST } from "@/app/api/leads/source/route";

const request = {
  businessUnit: "rt_solutions", sources: ["firestore"], location: "Atlanta, GA",
  includeEnrichment: true, limit: 10,
};
const run = { userId: "owner", sourceScopeVersion: 1, businessUnit: request.businessUnit, request };
const row = { userId: "owner", businessUnit: request.businessUnit, id: "sample" };
const invoke = (key = "rt-demo") => POST(new NextRequest("http://localhost/api/leads/source", {
  method: "POST", headers: { "x-idempotency-key": key, "content-type": "application/json" },
  body: JSON.stringify({ location: request.location, sources: request.sources }),
}), { params: Promise.resolve({}) });

describe("lead sourcing request isolation", () => {
  beforeEach(() => {
    stubs.doc.mockReturnValue({ get: stubs.run, collection: () => ({ get: stubs.rows, doc: vi.fn() }) });
    stubs.run.mockResolvedValue({ exists: true, data: () => run });
    stubs.rows.mockResolvedValue({ docs: [{ data: () => row }] });
    stubs.provider.mockResolvedValue({ leads: [], sourcesUsed: [], warnings: [] });
    stubs.commit.mockResolvedValue(undefined);
  });

  it("rejects an invalid key before reading storage", async () => {
    await expect(invoke("old/run")).rejects.toMatchObject({ status: 400 });
    expect(stubs.doc).not.toHaveBeenCalled();
  });

  it.each([
    { userId: "different" }, { businessUnit: "rosser_nft_gallery" },
    { request: { ...request, location: "Dallas, TX" } }, { sourceScopeVersion: undefined },
  ])("refuses a conflicting or historical run %#", async (delta) => {
    stubs.run.mockResolvedValueOnce({ exists: true, data: () => ({ ...run, ...delta }) });
    await expect(invoke()).rejects.toMatchObject({ status: 409 });
    expect(stubs.rows).not.toHaveBeenCalled();
    expect(stubs.secrets).not.toHaveBeenCalled();
    expect(stubs.provider).not.toHaveBeenCalled();
    expect(stubs.commit).not.toHaveBeenCalled();
  });

  it("refuses a cached row outside the requested scope", async () => {
    stubs.rows.mockResolvedValueOnce({ docs: [{ data: () => ({ ...row, userId: "different" }) }] });
    await expect(invoke()).rejects.toMatchObject({ status: 409 });
  });

  it("replays a matching run without sourcing again", async () => {
    const response = await invoke();
    expect(await response.json()).toMatchObject({ cached: true, leads: [row] });
    expect(stubs.provider).not.toHaveBeenCalled();
    expect(stubs.commit).not.toHaveBeenCalled();
  });

  it("creates a scope-bound run and never overwrites a concurrent winner", async () => {
    stubs.run.mockResolvedValue({ exists: false });
    const response = await invoke();
    expect(response.status).toBe(200);
    expect(stubs.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining(run));
    stubs.commit.mockRejectedValueOnce({ code: 6 });
    await expect(invoke()).rejects.toMatchObject({ status: 409 });
  });
});
