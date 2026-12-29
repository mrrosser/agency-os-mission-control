import type { NextRequest } from "next/server";
import { isOneClickRequest } from "@/lib/crm/one-click-request";
import { unsubscribeWarmReconnectQaToken } from "@/lib/crm/warm-reconnect-qa";
import { secureWarmReconnectQaJson } from "@/lib/crm/warm-reconnect-qa-route";

export const dynamic = "force-dynamic";
export const revalidate = 0;
const result = { ok: true, testMode: true, message: "Your test unsubscribe request has been received. Real subscriptions are unchanged." };
export async function GET() { return secureWarmReconnectQaJson(result); }
export async function HEAD() { return new Response(null, { headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" } }); }

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  try {
    if (!(await isOneClickRequest(request))) return GET();
    const { token } = await context.params;
    await unsubscribeWarmReconnectQaToken(token);
  } catch {
    // Omit the dynamic URL, token and caught error.
    const response = secureWarmReconnectQaJson(
      { ok: false, testMode: true, message: "Please retry later." },
      503
    );
    response.headers.set("Retry-After", "60");
    return response;
  }
  return GET();
}
