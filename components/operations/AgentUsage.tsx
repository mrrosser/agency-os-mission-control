"use client";

import { useRef, useState } from "react";
import { ChartNoAxesColumn, FileJson } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decodeUsageJson, MAX_USAGE_BYTES, usageSummary, type UsageSummary } from "@/lib/agents/usage-summary";

const count = (value: number | null) => value === null ? "Unknown" : value.toLocaleString("en-US");
const elapsed = (value: number | null) => value === null ? "Unknown" : `${count(value)} ms`;
function usd(micros: number | null) {
  if (micros === null) return "Unknown";
  const cents = String(micros % 1_000_000).padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return `$${count(Math.floor(micros / 1_000_000))}.${cents}`;
}

const tokens = [
  ["input_tokens", "Input"], ["cached_input_tokens", "Cached"], ["output_tokens", "Output"], ["helper_tokens", "Helper"],
] as const;
const activity = [
  ["launches", "Launches"], ["messages", "Messages"], ["tool_elapsed_ms", "Tools (ms)"], ["wait_ms", "Wait (ms)"],
] as const;
const sectionStyle = "rounded-xl border border-zinc-800 bg-zinc-900/50 p-4";

export function UsageReport({ summary }: { summary: UsageSummary }) {
  const [showActivity, setShowActivity] = useState(false);
  const { ledger, inference } = summary;
  const columns = showActivity ? activity : tokens;
  const peak = Math.max(1, ...summary.projects.map((row) => row.responses ?? 0));

  return (
    <div className="space-y-4 text-sm tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
          <span className={summary.coverage === "partial" ? "text-amber-300" : "text-emerald-300"}>
            {summary.coverage === "partial" ? "Partial coverage" : "Complete coverage"}
          </span>
          <time>{summary.start}</time> to <time>{summary.end_exclusive}</time> (exclusive)
        </div>
        <div className="rounded-lg bg-black/60 p-1">
          {["Tokens", "Activity"].map((label, i) => (
            <Button key={label} variant="ghost" size="sm" aria-pressed={showActivity === Boolean(i)}
              className="aria-pressed:bg-cyan-400/15 aria-pressed:text-cyan-200" onClick={() => setShowActivity(Boolean(i))}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1 xl:gap-0">
        <div aria-hidden="true" className="hidden grid-cols-6 gap-3 px-4 pb-2 text-right text-xs text-zinc-400 xl:grid">
          <span className="text-left">Project</span><span>Responses</span>
          {columns.map(([key, label]) => <span key={key}>{label}</span>)}
        </div>
        {summary.projects.map((row) => (
          <div key={row.project} className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800 px-4 py-3 text-xs xl:grid-cols-6 xl:items-center xl:rounded-none xl:border-x-0 xl:border-b-0 xl:text-right">
            <h3 className="break-words text-left text-sm font-medium text-cyan-100">{row.project}</h3>
            <div className="text-right">
              <span className="text-zinc-400 xl:sr-only">Responses </span>{count(row.responses)}
              {row.responses !== null && (
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-800">
                  <div className="h-full rounded-full bg-cyan-400" style={{ width: `${row.responses * 100 / peak}%` }} />
                </div>
              )}
            </div>
            {columns.map(([key, label]) => (
              <div key={key} className="min-w-0 break-words">
                <span className="mb-1 block text-zinc-400 xl:sr-only">{label} </span>{count(row[key])}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="grid gap-3 text-xs leading-relaxed text-zinc-300 lg:grid-cols-3">
        <div className={sectionStyle}>
          <h3 className="mb-1 font-medium text-cyan-200">Pro 200 reference</h3>
          <p className="text-base font-semibold text-white">$200 / month</p>
          <p>Subscription tokens are unpriced. Cached and helper tokens are subsets. Infrastructure and estimated compute are excluded.</p>
        </div>
        <div className={sectionStyle}>
          <h3 className="mb-1 font-medium text-cyan-200">API ledger · USD</h3>
          <p>Settled · {usd(ledger.settled_micro_usd)} ({count(ledger.settled_count)})</p>
          <p>On hold · {usd(ledger.held_micro_usd)} ({count(ledger.held_count)})</p>
          <p>Unmatched · {count(ledger.unmatched_count)}</p>
        </div>
        <div className={sectionStyle}>
          <h3 className="mb-1 font-medium text-cyan-200">Inference</h3>
          <p>Attempts · {count(inference.attempts)}</p>
          <p>Retries · {count(inference.retries)} &nbsp; Fallbacks · {count(inference.fallbacks)}</p>
          <p>Requests · {elapsed(inference.request_ms)}</p>
          <p>Local · {elapsed(inference.local_ms)}</p>
        </div>
      </div>
    </div>
  );
}

export function AgentUsage() {
  const input = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<UsageSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function preview(file: File) {
    setBusy(true);
    setReport(null);
    setNotice("");
    try {
      if (file.size > MAX_USAGE_BYTES) throw new Error();
      const summary = usageSummary.parse(decodeUsageJson(new Uint8Array(await file.arrayBuffer())));
      setReport(summary);
    } catch {
      setNotice("Choose a usage-summary.v1 JSON export up to 16 KiB. Raw logs and extra fields are rejected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="usage-title" aria-busy={busy} className="space-y-4 rounded-2xl border border-cyan-500/20 bg-zinc-950/90 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="usage-title" className="flex flex-wrap items-center gap-2 font-semibold">
            <ChartNoAxesColumn className="size-5 text-cyan-300" /> Project usage
          </h2>
          <p className="mt-1 text-xs text-zinc-400">Sync is off. Preview a summary on this device. Closing it clears the preview.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" hidden accept=".json,application/json" aria-label="Usage summary JSON"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void preview(file);
            }} />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}><FileJson /> Preview file</Button>
          {report && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setReport(null); setNotice(""); }}>Close</Button>}
        </div>
      </div>
      {report && <UsageReport summary={report} />}
      <p role="status" className="text-xs text-cyan-100 empty:hidden">{busy ? "Working…" : notice}</p>
    </section>
  );
}
