import "server-only";

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createLogger } from "@/lib/logging";

// This build cannot synchronize. Do not read request bodies, credentials or runtime flags.
export function syncDisabled(action: "latest" | "save") {
  const correlationId = randomUUID();
  createLogger({ correlationId, route: "agents.usage." + action }).info("usage.disabled", { status: 404 });
  return NextResponse.json({ error: "Private sync is disabled" }, {
    status: 404,
    headers: { "Cache-Control": "private, no-store", "X-Correlation-Id": correlationId },
  });
}
