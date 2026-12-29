import { syncDisabled } from "@/lib/agents/usage-snapshots";

export const dynamic = "force-dynamic";

export function POST() {
  return syncDisabled("save");
}
