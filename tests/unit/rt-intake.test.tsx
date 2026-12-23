import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RtInboxRows } from "@/components/crm/rt-intake-inbox";
import { intakeSchema } from "@/lib/crm/rt-intake";

vi.mock("@/lib/firebase-admin", () => ({ getAdminDb: vi.fn() }));

const base = {
  customerId: "rt-intake-55edce6e-c719-40df-95e8-33510116eede",
  netlifyId: "b".repeat(24), fingerprint: "f".repeat(64),
  submittedAt: "2026-12-22T15:40:12.031Z",
  contactName: "Synthetic Tester", companyName: null,
  businessUnit: "rt_solutions", pipelineStage: "lead_capture",
  service: "diagnostics", securityTier: null, inquiryOffer: null, offerCode: null,
};

describe("RT review-only inbox", () => {
  it.each([
    ["cofoundry", null, null, "RTS-CUSTOM-BUILD-DISCOVERY"],
    ["automation", null, null, "RTS-CUSTOM-BUILD-DISCOVERY"],
    ["data", null, null, "RTS-CUSTOM-BUILD-DISCOVERY"],
    ["defense", null, null, "RTS-CUSTOM-BUILD-DISCOVERY"],
    ["consulting", null, null, "RTS-CUSTOM-BUILD-DISCOVERY"],
    ["defense", null, "secure-edge-autonomy-architecture-session", null],
    ["commerce", null, "square-pos-catalog-security-review", null],
    ["speaking", null, "ai-team-training", "RTS-AI-TEAM-TRAINING"],
    ["speaking", null, "ai-lunch-learn", "RTS-AI-LUNCH-LEARN"],
    ["speaking", null, "ai-business-lab", null],
    ["speaking", null, null, null],
    ["cybersecurity", "professional", "external-exposure-snapshot", null],
    ["cybersecurity", "professional", "cybersecurity-baseline-review", null],
    ["cybersecurity", "free", null, null],
    ["cybersecurity", "expert", null, null],
    ["other", null, null, null],
    ["diagnostics", null, null, null],
    ["commerce", null, null, null],
  ])("accepts %s with tier %s and inquiry %s", (service, securityTier, inquiryOffer, offerCode) => {
    expect(intakeSchema.safeParse({ ...base, service, securityTier, inquiryOffer, offerCode }).success).toBe(true);
  });

  it("refuses conflicting service details, unexpected data and invalid receipt values", () => {
    for (const extra of [
      { customerId: "rt-intake-../x" }, { customerId: base.customerId.toUpperCase() },
      { companyName: "" }, { contactName: "   " }, { contactName: "x\nheader" },
      { fingerprint: "" }, { netlifyId: "b".repeat(23) }, { submittedAt: "yesterday" },
      { email: "synthetic@example.org" }, { sourceLabel: "other" }, { message: "a raw message" },
      { businessUnit: "rosser_nft_gallery" }, { pipelineStage: "outreach" },
      { service: "automation" }, { service: "cybersecurity" }, { securityTier: "free" },
      { service: "cybersecurity", securityTier: "expert", inquiryOffer: "external-exposure-snapshot" },
      { service: "speaking", inquiryOffer: "ai-team-training" },
      { service: "defense", inquiryOffer: "secure-edge-autonomy-architecture-session", offerCode: "RTS-CUSTOM-BUILD-DISCOVERY" },
      { offerCode: "RTS-QUICK-WEBSITE-SPRINT" }, { inquiryOffer: "unknown" },
      { inquiryOffer: "square-pos-catalog-security-review" },
    ]) expect(intakeSchema.safeParse({ ...base, ...extra }).success, JSON.stringify(extra)).toBe(false);
  });

  it("shows the selected workshop by name and the mapped discovery service", () => {
    const inquiry = intakeSchema.parse({ ...base, service: "speaking", inquiryOffer: "ai-team-training", offerCode: "RTS-AI-TEAM-TRAINING" });
    const discovery = intakeSchema.parse({ ...base, service: "data", offerCode: "RTS-CUSTOM-BUILD-DISCOVERY" });
    expect(renderToStaticMarkup(<RtInboxRows items={[inquiry]} />)).toContain("AI Team Training Workshop");
    expect(renderToStaticMarkup(<RtInboxRows items={[discovery]} />)).toContain("Custom Software + AI Build Discovery");
  });

  it("shows only reference and service details, with no outbound messaging controls", () => {
    const row = intakeSchema.parse({ ...base, contactName: "<example>", companyName: "Demo Studio" });
    const html = renderToStaticMarkup(<RtInboxRows items={[row]} />);
    expect(html).toContain("&lt;example&gt;");
    expect(html).toContain("Demo Studio");
    expect(html).toContain("Technology review");
    expect(html).toContain(row.netlifyId);
    expect(html).toContain(row.customerId.slice(10));
    expect(html).not.toContain(row.fingerprint);
    expect(html).not.toMatch(/<button|mailto:|<form/);
    expect(renderToStaticMarkup(<RtInboxRows items={[]} />)).toContain("No website requests");
  });
});
