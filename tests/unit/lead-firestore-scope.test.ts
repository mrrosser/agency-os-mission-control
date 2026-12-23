import { describe, expect, it, vi } from "vitest";
import { matchesLeadLocation } from "@/lib/leads/location";
import { fetchFirestoreLeads } from "@/lib/leads/providers/firestore";
import { sourceLeads } from "@/lib/leads/sourcing";
import type { LeadCandidate } from "@/lib/leads/types";

const { db, enrich } = vi.hoisted(() => ({
  db: {
    collection: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    get: vi.fn(),
  },
  enrich: vi.fn(async (leads: LeadCandidate[]) => leads),
}));
vi.mock("@/lib/firebase-admin", () => ({ getAdminDb: () => db }));
vi.mock("@/lib/leads/providers/firecrawl", () => ({ enrichLeadsWithFirecrawl: enrich }));

function snapshot(rows: Array<[string, string?, unknown?]>) {
  db.get.mockResolvedValueOnce({
    size: rows.length,
    docs: rows.map(([id, businessUnit, location]) => ({
      id,
      data: () => ({ company: id, businessUnit, location, website: "https://" + id + ".example" }),
    })),
  });
}

describe("Firestore lead sourcing", () => {
  it("defaults the request to RT and excludes unclassified or unrelated records before enrichment", async () => {
    snapshot([
      ["gallery", "rosser_nft_gallery", "Jackson, MS"],
      ["unknown", undefined, "Jackson, MS"],
      ["retired", "ai_cofoundry", "Jackson, MS"],
      ["offsite", "rt_solutions", "Jackson, TN"],
      ["missing", "rt_solutions"],
      ["malformed", "rt_solutions", { state: "MS" }],
      ["approved", "rt_solutions", "Jackson, MS"],
    ]);
    const result = await sourceLeads(
      { sources: ["firestore"], location: "Jackson, Mississippi", includeEnrichment: true },
      { uid: "owner", firecrawlKey: "mock" },
    );
    expect(db.collection).toHaveBeenCalledWith("leads");
    expect(db.where).toHaveBeenCalledWith("userId", "==", "owner");
    expect(db.orderBy).toHaveBeenCalledWith("createdAt", "desc");
    expect(enrich).toHaveBeenCalledOnce();
    expect(enrich.mock.calls[0][0].map((lead) => lead.id)).toEqual(["approved"]);
    expect(result.leads).toMatchObject([
      { id: "approved", businessUnit: "rt_solutions", scoreSignals: { locationMatch: true } },
    ]);
  });

  it("scopes the other brand independently and limits after filtering, even with no location", async () => {
    snapshot([["rt", "rt_solutions"], ["first", "rosser_nft_gallery"], ["next", "rosser_nft_gallery"]]);
    const result = await sourceLeads(
      { sources: ["firestore"], businessUnit: "rosser_nft_gallery", limit: 1 },
      { uid: "owner" },
    );
    expect(result.leads).toMatchObject([{ id: "first", businessUnit: "rosser_nft_gallery" }]);
    expect(db.limit.mock.calls[0][0]).toBeGreaterThan(1);
  });

  it("caps the read window and does not source retired units", async () => {
    snapshot([["unclassified"]]);
    expect(await fetchFirestoreLeads({ uid: "owner", limit: 100 })).toEqual([]);
    expect(db.limit).toHaveBeenCalledWith(100);
    expect(await fetchFirestoreLeads({ uid: "owner", limit: 5, businessUnit: "ai_cofoundry" })).toEqual([]);
    expect(db.get).toHaveBeenCalledOnce();
  });
});

describe("CRM locality matching", () => {
  it.each([
    ["New Orleans, Louisiana", "123 Test St, New Orleans, LA 70112, USA"],
    ["MS", "Biloxi, Mississippi"],
    ["Alabama", "Montgomery AL 36104"],
    ["Atlanta, GA", "Atlanta, Georgia, United States"],
    ["Atlanta", "Atlanta GA"],
    ["Texas", "Houston, TX 77002-0001"],
    ["Houston, TX 77002", "Houston, TX 77002-1234"],
    ["77002", "Houston, TX 77002-1234"],
    ["77002-1234", "Houston, TX 77002-1234"],
    ["Virginia", "Richmond, VA"],
    ["Washington, D.C.", "District of Columbia"],
    ["DC", "Washington, D.C. 20001"],
    ["Washington DC", "Washington, District of Columbia, USA"],
  ])("accepts %s in %s", (target, actual) => {
    expect(matchesLeadLocation(actual, target)).toBe(true);
  });

  it.each([
    ["AL", "Dallas, Texas"],
    ["GA", "Georgia Ave, Washington, DC"],
    ["Atlanta, GA", "Atlanta, TX"],
    ["Atlanta, GA", "Georgia"],
    ["Atlanta, GA", "Atlanta"],
    ["Atlanta", "East Atlanta, GA"],
    ["Virginia", "Charleston, West Virginia"],
    ["Washington, DC", "Seattle, WA"],
    ["Houston, TX 77002", "Houston, TX 77003"],
    ["77002-1234", "Houston, TX 77002-5678"],
    ["77002-1234", "Houston, TX 77002"],
    ["77002", "Houston, TX"],
    ["Mississippi", ""],
  ])("rejects %s in %s", (target, actual) => {
    expect(matchesLeadLocation(actual, target)).toBe(false);
  });
});
