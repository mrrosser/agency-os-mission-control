import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { ApiError } from "@/lib/api/handler";
import { assertPortfolioRegistryAccess } from "@/lib/crm/portfolio-registry";
import { getAdminDb } from "@/lib/firebase-admin";

const inquiryServices = {
  "ai-team-training": "speaking",
  "ai-lunch-learn": "speaking",
  "ai-business-lab": "speaking",
  "external-exposure-snapshot": "cybersecurity",
  "cybersecurity-baseline-review": "cybersecurity",
  "square-pos-catalog-security-review": "commerce",
  "secure-edge-autonomy-architecture-session": "defense",
} as const;

const name = z.string().trim().min(1).max(160).refine(value => !/\p{Cc}/u.test(value));
const itemSchema = z.object({
  customerId: z.string().regex(/^rt-intake-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/),
  businessUnit: z.literal("rt_solutions"),
  pipelineStage: z.literal("lead_capture"),
  companyName: name.nullable(),
  contactName: name,
  service: z.enum(["cofoundry", "automation", "data", "diagnostics", "cybersecurity",
    "commerce", "defense", "consulting", "speaking", "other"]),
  securityTier: z.enum(["free", "professional", "expert"]).nullable(),
  inquiryOffer: z.enum(Object.keys(inquiryServices) as [keyof typeof inquiryServices, ...(keyof typeof inquiryServices)[]]).nullable(),
  offerCode: z.enum(["RTS-AI-TEAM-TRAINING", "RTS-AI-LUNCH-LEARN", "RTS-CUSTOM-BUILD-DISCOVERY"]).nullable(),
  netlifyId: z.string().regex(/^[a-f0-9]{24}$/),
  submittedAt: z.iso.datetime({ offset: true }),
});

export type RtInboxItem = z.infer<typeof itemSchema>;

function matchesService({ service, securityTier, inquiryOffer, offerCode }: RtInboxItem) {
  if ((service === "cybersecurity") !== (securityTier !== null)) return false;
  if (inquiryOffer && inquiryServices[inquiryOffer] !== service) return false;
  if (inquiryOffer && service === "cybersecurity" && securityTier !== "professional") return false;
  if (inquiryOffer === "ai-team-training") return offerCode === "RTS-AI-TEAM-TRAINING";
  if (inquiryOffer === "ai-lunch-learn") return offerCode === "RTS-AI-LUNCH-LEARN";
  if (!inquiryOffer && ["cofoundry", "automation", "data", "consulting", "defense"].includes(service)) {
    return offerCode === "RTS-CUSTOM-BUILD-DISCOVERY";
  }
  return offerCode === null;
}

export const intakeSchema = itemSchema.extend({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
}).strict().refine(matchesService);
type Submission = z.infer<typeof intakeSchema>;

export function intakeOwner() {
  const uid = process.env.RT_INTAKE_OWNER_UID;
  if (!uid || uid.trim() !== uid || uid.length > 128 || uid.includes("/")) {
    throw new ApiError(503, "RT intake is not configured.");
  }
  return uid;
}

export function authorizeIntakeWriter(request: Request) {
  const token = process.env.RT_INTAKE_TOKEN;
  if (!token || token.length < 32 || /\s/.test(token)) {
    throw new ApiError(503, "RT intake is not configured.");
  }
  const supplied = request.headers.get("authorization") || "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(digest(supplied), digest("Bearer " + token))) {
    throw new ApiError(401, "Invalid intake credentials.");
  }
}

async function inbox(uid: string) {
  const access = await assertPortfolioRegistryAccess(uid);
  if (access.role !== "owner") throw new ApiError(403, "RT intake is owner-only.");
  // Deliberately outside the leads collection used by prospect sourcing and outreach.
  return getAdminDb().collection("workspaces").doc(access.workspaceId).collection("rt_intake");
}

export async function receiveIntake(uid: string, item: Submission) {
  const ref = (await inbox(uid)).doc(item.customerId);
  return getAdminDb().runTransaction(async tx => {
    const existing = await tx.get(ref);
    if (!existing.exists) {
      tx.create(ref, { ...item, receivedAt: FieldValue.serverTimestamp() });
      return { replayed: false };
    }
    // Network retries can produce multiple Netlify receipts. Keep the first
    // receipt and compare every logical field, including the sender digest.
    const stored = existing.data();
    for (const [key, value] of Object.entries(item)) {
      if (key !== "netlifyId" && key !== "submittedAt" && stored?.[key] !== value) {
        throw new ApiError(409, "This inquiry reference already has different details.");
      }
    }
    return { replayed: true };
  });
}

export async function listIntake(uid: string): Promise<RtInboxItem[]> {
  const snapshot = await (await inbox(uid)).orderBy("receivedAt", "desc").limit(50).get();
  // Only expose fields intended for the owner's inbox, including on older records.
  return snapshot.docs.map(doc => {
    const row = itemSchema.safeParse(doc.data());
    if (!row.success || row.data.customerId !== doc.id || !matchesService(row.data)) {
      throw new ApiError(500, "An RT inbox record needs review.");
    }
    return row.data;
  });
}
