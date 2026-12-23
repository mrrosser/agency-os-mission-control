import { NextResponse } from "next/server";
import { requireFirebaseAuth } from "@/lib/api/auth";
import { ApiError, withApiHandler } from "@/lib/api/handler";
import {
  authorizeIntakeWriter, intakeOwner, intakeSchema, listIntake, receiveIntake,
} from "@/lib/crm/rt-intake";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const privateHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function rejectQuery(request: Request) {
  if (new URL(request.url).search) throw new ApiError(400, "No query parameters are accepted.");
}

export const POST = withApiHandler(
  async ({ request, correlationId, log }) => {
    authorizeIntakeWriter(request);
    rejectQuery(request);
    const uid = intakeOwner();
    if (!uuid.test(request.headers.get("x-correlation-id") || "")) {
      throw new ApiError(400, "An intake correlation ID is required.");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      throw new ApiError(415, "RT intake requires JSON.");
    }
    if (Number(request.headers.get("content-length")) > 8192) {
      throw new ApiError(413, "Intake is too large.");
    }
    const body = await request.text();
    if (Buffer.byteLength(body) > 8192) throw new ApiError(413, "Intake is too large.");
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      throw new ApiError(400, "Invalid intake JSON.");
    }
    const parsed = intakeSchema.safeParse(raw);
    if (!parsed.success || parsed.data.customerId !== request.headers.get("x-idempotency-key")) {
      throw new ApiError(400, "Invalid intake record or reference.");
    }
    const { customerId, fingerprint } = parsed.data;
    const { replayed } = await receiveIntake(uid, parsed.data);
    log.info("crm.rt_intake.received", { replayed });
    return NextResponse.json(
      { correlationId, customerId, fingerprint, replayed, status: "received" },
      { headers: privateHeaders }
    );
  },
  { route: "crm.rt_intake.receive", persistServerErrors: false }
);

export const GET = withApiHandler(
  async ({ request, correlationId, log }) => {
    const user = await requireFirebaseAuth(request, log);
    rejectQuery(request);
    if (user.uid !== intakeOwner()) throw new ApiError(403, "RT intake is owner-only.");
    const items = await listIntake(user.uid);
    log.info("crm.rt_intake.listed", { count: items.length });
    return NextResponse.json({ correlationId, items }, { headers: privateHeaders });
  },
  { route: "crm.rt_intake.list", persistServerErrors: false }
);
