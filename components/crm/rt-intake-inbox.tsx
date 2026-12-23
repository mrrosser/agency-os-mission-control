"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { buildAuthHeaders } from "@/lib/api/client";
import type { RtInboxItem } from "@/lib/crm/rt-intake";

const services: Record<RtInboxItem["service"], string> = {
  cofoundry: "AI tools", automation: "Automation", data: "Data and reporting",
  diagnostics: "Technology review", cybersecurity: "Cybersecurity", commerce: "Square and checkout",
  defense: "Edge and autonomy", consulting: "Technology strategy", speaking: "Speaking and workshops",
  other: "Other",
};

const interests: Record<NonNullable<RtInboxItem["inquiryOffer"]>, string> = {
  "ai-team-training": "AI Team Training Workshop",
  "ai-lunch-learn": "AI Lunch-and-Learn",
  "ai-business-lab": "AI Business Lab",
  "external-exposure-snapshot": "External Exposure Snapshot",
  "cybersecurity-baseline-review": "Cybersecurity Baseline Review",
  "square-pos-catalog-security-review": "Square POS & Catalog Security Review",
  "secure-edge-autonomy-architecture-session": "Secure Edge & Autonomy Architecture Session",
};

export function RtInboxRows({ items }: { items: RtInboxItem[] }) {
  if (!items.length) return <p role="status">No website requests in this inbox yet.</p>;
  return (
    <ol className="divide-y divide-zinc-800">
      {items.map(item => (
        <li key={item.customerId} className="grid gap-2 py-3 [overflow-wrap:anywhere] md:grid-cols-2">
          <div>
            <strong className="text-white">{item.contactName}</strong>
            {item.companyName && <span> · {item.companyName}</span>}
            <p>{services[item.service]}{item.securityTier && " · " + item.securityTier}</p>
            {item.inquiryOffer && <p>{interests[item.inquiryOffer]}</p>}
            {item.offerCode === "RTS-CUSTOM-BUILD-DISCOVERY" && <p>Custom Software + AI Build Discovery</p>}
          </div>
          <div className="text-xs leading-5">
            <time dateTime={item.submittedAt}>{new Date(item.submittedAt).toLocaleString()}</time>
            <div>Request <code>{item.customerId.slice("rt-intake-".length)}</code></div>
            <div>Netlify receipt <code>{item.netlifyId}</code></div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function OwnerInbox({ user }: { user: User }) {
  const [items, setItems] = useState<RtInboxItem[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/crm/rt-intake", {
        headers: await buildAuthHeaders(user),
        cache: "no-store", redirect: "error", signal: controller.signal,
      });
      if (!response.ok) {
        if (response.status === 403) return setError("Only the RT Solutions owner can view this inbox.");
        throw new Error();
      }
      const data = await response.json();
      if (!Array.isArray(data.items)) throw new Error();
      if (!controller.signal.aborted) setItems(data.items);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t load requests. Close and reopen the inbox to retry.");
    });
    return () => controller.abort();
  }, [user]);

  if (error) return <p role="alert" className="text-amber-200">{error}</p>;
  if (!items) return <p role="status">Loading requests…</p>;
  return (
    <>
      <p className="my-2">The latest 50 requests stay separate from outreach. Find the original message in{" "}
        <a className="underline text-cyan-200" href="https://app.netlify.com/projects/rtsolutions/forms/6a90bbe7b639700008dd6cd3"
          target="_blank" rel="noopener noreferrer">Netlify Forms ↗</a>.</p>
      <RtInboxRows items={items} />
    </>
  );
}

export function RtIntakeInbox({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mb-4 rounded-xl border border-zinc-800 bg-zinc-950/30 px-4 py-2 text-sm text-zinc-300" aria-label="RT Solutions website requests">
      <button type="button" aria-expanded={open} aria-controls="rt-inbox"
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-semibold text-white"
        onClick={() => setOpen(!open)}>
        RT Solutions website requests
        <span className="text-cyan-200">{open ? "Close" : "Review"}</span>
      </button>
      <div hidden={!open} id="rt-inbox" className="pb-2">
        {open && <OwnerInbox user={user} />}
      </div>
    </section>
  );
}
