"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import { AlertTriangle, Calendar, CircleCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { PortfolioRegistrySummary } from "@/components/crm/portfolio-registry-summary";
import { RtIntakeInbox } from "@/components/crm/rt-intake-inbox";
import { WarmReconnectCampaign } from "@/components/crm/warm-reconnect-campaign";
import { WarmReconnectActivation } from "@/components/crm/warm-reconnect-activation";
import { WarmReconnectOwnerTest } from "@/components/crm/warm-reconnect-owner-test";
import { GoogleOAuthCallbackFeedback } from "@/components/integrations/GoogleOAuthCallbackFeedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/components/providers/auth-provider";
import {
  buildAuthHeaders,
  getResponseCorrelationId,
  readApiJson,
} from "@/lib/api/client";
import {
  CRM_PIPELINE_STAGE_ORDER,
  DEFAULT_OFFER_CODE_BY_BUSINESS,
  formatCrmPipelineStageLabel,
  getOffersForBusinessUnit,
  normalizeBusinessUnit,
  normalizeCrmPipelineStage,
  normalizeOfferCode,
  type BusinessUnitId,
  type CrmPipelineStage,
} from "@/lib/revenue/offers";
import type { PortfolioCrmRegistrySummary } from "@/lib/crm/portfolio-registry-types";
import type {
  WarmReconnectCampaignDraft,
  WarmReconnectReviewResponse,
} from "@/lib/crm/warm-reconnect-types";
import { toast } from "sonner";
import { OperatorWorkbench } from "@/components/crm/operator-workbench";
import { FirstPartyShareCards } from "@/components/crm/first-party-share-cards";
import { ConversationWorkspace } from "@/components/crm/conversation-workspace";
import { filterCrmPeople, type CrmWorkspace, type CrmBrandFilter } from "@/lib/crm/workbench";
import "./workbench.css";
import "@/components/crm/conversation-workspace.css";

interface Lead {
  id: string;
  companyName: string;
  founderName?: string;
  email?: string;
  phone?: string;
  source?: string;
  businessUnit: BusinessUnitId;
  offerCode: string;
  pipelineStage: CrmPipelineStage;
  lastTimelineAt?: string | null;
  timelineCount: number;
}

interface CustomerListResponse {
  sourceOfTruth: "paperclip" | "firestore_projected";
  customers: Array<{
    customerId: string;
    companyName: string;
    contactName?: string | null;
    email?: string | null;
    phone?: string | null;
    sourceLabel?: string | null;
    businessUnit?: BusinessUnitId;
    offerCode?: string;
    pipelineStage?: CrmPipelineStage;
    lastTimelineAt?: string | null;
    timelineCount?: number;
  }>;
}

interface TimelineEvent {
  eventId: string;
  type: string;
  channel: "email" | "sms" | "voice" | "calendar" | "social" | "pos" | "ads" | "system";
  summary: string;
  detail?: string | null;
  occurredAt?: string | null;
}

interface TimelineResponse {
  sourceOfTruth: "paperclip" | "firestore_projected";
  events: TimelineEvent[];
}

type DailyOutcomeStatus = "met" | "at_risk" | "missed" | "not_observed";

interface DailyOutcomeResponse {
  asOf: string;
  timeZone: string;
  outcomes: Array<{
    outcomeId: string;
    businessUnit: "rosser_nft_gallery" | "rt_solutions";
    organizationName: string;
    localDate: string;
    timeZone: string;
    asOf: string;
    status: DailyOutcomeStatus;
    winningKind: "meeting_booked" | "application_ready" | null;
    evidence: Array<{
      receiptId: string;
      kind: "meeting_booked" | "application_ready";
      title: string;
      sourceUrl: string | null;
      deadline: string | null;
      score: number | null;
      nextAction: string;
      approvalRequired: boolean;
    }>;
    counts: {
      verifiedMeetings: number;
      applicationReady: number;
      rejectedCandidates: number;
      observedRecords: number;
    };
    sourceHealth: {
      status: "observed" | "stale" | "unavailable";
      lastObservedAt: string | null;
      reasonCodes: string[];
    };
    alert: {
      active: boolean;
      severity: "none" | "warning" | "urgent";
      reason: string | null;
    };
  }>;
}

const STAGE_COLORS: Record<CrmPipelineStage, string> = {
  lead_capture: "bg-blue-500/10 text-blue-400",
  qualification: "bg-cyan-500/10 text-cyan-300",
  outreach: "bg-amber-500/10 text-amber-300",
  booking: "bg-purple-500/10 text-purple-300",
  proposal: "bg-indigo-500/10 text-indigo-300",
  deposit_received: "bg-emerald-500/10 text-emerald-300",
  won: "bg-green-500/10 text-green-400",
  lost: "bg-zinc-500/10 text-zinc-400",
};

const CHANNEL_COLORS: Record<TimelineEvent["channel"], string> = {
  email: "bg-blue-500/10 text-blue-300",
  sms: "bg-amber-500/10 text-amber-300",
  voice: "bg-purple-500/10 text-purple-300",
  calendar: "bg-cyan-500/10 text-cyan-300",
  social: "bg-pink-500/10 text-pink-300",
  pos: "bg-emerald-500/10 text-emerald-300",
  ads: "bg-orange-500/10 text-orange-300",
  system: "bg-zinc-500/10 text-zinc-300",
};

const STAGE_COLUMNS = CRM_PIPELINE_STAGE_ORDER.map((stage) => ({
  id: stage,
  title: formatCrmPipelineStageLabel(stage),
  color: STAGE_COLORS[stage],
}));

function formatTimelineDate(value: string | null | undefined): string {
  if (!value) return "Pending";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "Pending";
  return new Date(parsed).toLocaleString();
}

function formatBusinessUnitLabel(value: BusinessUnitId): string {
  if (value === "rosser_nft_gallery") return "Rosser Gallery";
  if (value === "rt_solutions") return "RT.Solutions";
  return "RT.Solutions (legacy record)";
}

function formatDailyOutcomeStatus(value: DailyOutcomeStatus): string {
  if (value === "met") return "Met";
  if (value === "at_risk") return "At risk";
  if (value === "missed") return "Missed";
  return "Not observed";
}

const DAILY_OUTCOME_STATUS_COLORS: Record<DailyOutcomeStatus, string> = {
  met: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  at_risk: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  missed: "border-red-500/40 bg-red-500/10 text-red-300",
  not_observed: "border-zinc-600 bg-zinc-800 text-zinc-300",
};

export default function CRMPage() {
  const { user } = useAuth();
  const [workspace, setWorkspace] = useState<CrmWorkspace>("people");
  const showOAuthOutreach = useCallback(() => setWorkspace("outreach"), []);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [brandFilter, setBrandFilter] = useState<CrmBrandFilter>("all");
  const addContactButtonRef = useRef<HTMLButtonElement>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [leadsLoadError, setLeadsLoadError] = useState<string | null>(null);
  const [leadsLoadComplete, setLeadsLoadComplete] = useState(false);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [sourceOfTruth, setSourceOfTruth] = useState<"paperclip" | "firestore_projected">(
    "firestore_projected"
  );
  const [timelineSource, setTimelineSource] = useState<"paperclip" | "firestore_projected">(
    "firestore_projected"
  );
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const selectedLeadIdRef = useRef<string | null>(null);
  const timelineAbortRef = useRef<AbortController | null>(null);
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([]);
  const [updatingLeadId, setUpdatingLeadId] = useState<string | null>(null);
  const [dailyOutcomes, setDailyOutcomes] = useState<DailyOutcomeResponse | null>(null);
  const [loadingDailyOutcomes, setLoadingDailyOutcomes] = useState(false);
  const [dailyOutcomeError, setDailyOutcomeError] = useState<string | null>(null);
  const [portfolioRegistry, setPortfolioRegistry] = useState<PortfolioCrmRegistrySummary | null>(
    null
  );
  const [loadingPortfolioRegistry, setLoadingPortfolioRegistry] = useState(false);
  const [portfolioRegistryError, setPortfolioRegistryError] = useState<string | null>(null);
  const [warmReconnectCampaign, setWarmReconnectCampaign] = useState<WarmReconnectCampaignDraft | null>(null);
  const [loadingWarmReconnectCampaign, setLoadingWarmReconnectCampaign] = useState(false);
  const [warmReconnectCampaignError, setWarmReconnectCampaignError] = useState<string | null>(null);
  const warmReconnectAbortRef = useRef<AbortController | null>(null);
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [newLeadData, setNewLeadData] = useState({
    companyName: "",
    founderName: "",
    email: "",
    phone: "",
    businessUnit: "rt_solutions" as BusinessUnitId,
    offerCode: DEFAULT_OFFER_CODE_BY_BUSINESS.rt_solutions,
  });

  const offerOptions = useMemo(
    () => getOffersForBusinessUnit(newLeadData.businessUnit),
    [newLeadData.businessUnit]
  );

  const visibleLeads = useMemo(() => filterCrmPeople(leads, peopleQuery, brandFilter), [leads, peopleQuery, brandFilter]);
  const selectedLead = useMemo(
    () => visibleLeads.find((lead) => lead.id === selectedLeadId) || null,
    [visibleLeads, selectedLeadId]
  );
  useEffect(() => {
    if (selectedLeadId && !visibleLeads.some((lead) => lead.id === selectedLeadId)) {
      setSelectedLeadId(null);
      setTimelineEvents([]);
    }
  }, [visibleLeads, selectedLeadId]);

  const leadsByStage = useMemo(() => {
    const grouped = Object.fromEntries(
      CRM_PIPELINE_STAGE_ORDER.map((stage) => [stage, [] as Lead[]])
    ) as Record<CrmPipelineStage, Lead[]>;

    for (const lead of visibleLeads) {
      grouped[lead.pipelineStage].push(lead);
    }

    return grouped;
  }, [visibleLeads]);

  useEffect(() => {
    const normalized = normalizeOfferCode(newLeadData.offerCode);
    const hasOffer = offerOptions.some((offer) => offer.code === normalized);
    if (hasOffer) return;
    setNewLeadData((prev) => ({
      ...prev,
      offerCode: DEFAULT_OFFER_CODE_BY_BUSINESS[prev.businessUnit],
    }));
  }, [newLeadData.offerCode, offerOptions]);

  useEffect(() => {
    if (!user) {
      warmReconnectAbortRef.current?.abort();
      setPortfolioRegistry(null);
      setWarmReconnectCampaign(null);
      return;
    }
    void loadWarmReconnectCampaign();
    void loadCustomers();
    void loadDailyOutcomes();
    return () => warmReconnectAbortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  async function loadWarmReconnectCampaign() {
    if (!user) return;
    warmReconnectAbortRef.current?.abort();
    const controller = new AbortController();
    warmReconnectAbortRef.current = controller;
    setLoadingPortfolioRegistry(true);
    setPortfolioRegistry(null);
    setPortfolioRegistryError(null);
    setLoadingWarmReconnectCampaign(true);
    setWarmReconnectCampaign(null);
    setWarmReconnectCampaignError(null);
    try {
      const headers = await buildAuthHeaders(user);
      const res = await fetch("/api/crm/warm-reconnect/review", {
        method: "GET",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await readApiJson<WarmReconnectReviewResponse & { error?: string }>(res);
      if (controller.signal.aborted || warmReconnectAbortRef.current !== controller) return;
      if (!res.ok) {
        const cid = getResponseCorrelationId(res);
        throw new Error(data.error || `Reconnect preview is unavailable${cid ? ` cid=${cid}` : ""}`);
      }
      setPortfolioRegistry(data.registrySummary);
      setWarmReconnectCampaign(data.campaign);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      if (warmReconnectAbortRef.current !== controller) return;
      const message = error instanceof Error ? error.message : String(error);
      setPortfolioRegistry(null);
      setPortfolioRegistryError(message);
      setWarmReconnectCampaign(null);
      setWarmReconnectCampaignError(message);
    } finally {
      if (warmReconnectAbortRef.current === controller) {
        warmReconnectAbortRef.current = null;
        setLoadingPortfolioRegistry(false);
        setLoadingWarmReconnectCampaign(false);
      }
    }
  }

  async function loadDailyOutcomes() {
    if (!user) return;
    setLoadingDailyOutcomes(true);
    setDailyOutcomeError(null);
    try {
      const headers = await buildAuthHeaders(user);
      const res = await fetch("/api/revenue/daily-outcomes", {
        method: "GET",
        headers,
        cache: "no-store",
      });
      const data = await readApiJson<DailyOutcomeResponse & { error?: string }>(res);
      if (!res.ok) {
        const cid = getResponseCorrelationId(res);
        throw new Error(data.error || `Daily proof is unavailable${cid ? ` cid=${cid}` : ""}`);
      }
      setDailyOutcomes(data);
    } catch (error) {
      setDailyOutcomes(null);
      setDailyOutcomeError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingDailyOutcomes(false);
    }
  }

  useEffect(() => {
    selectedLeadIdRef.current = selectedLeadId;
    if (!user || !selectedLeadId) {
      timelineAbortRef.current?.abort();
      setTimelineEvents([]);
      setLoadingTimeline(false);
      return;
    }
    void loadTimeline(selectedLeadId);
    return () => timelineAbortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, selectedLeadId]);

  async function loadCustomers() {
    if (!user) return;
    setLoadingLeads(true);
    setLeadsLoadError(null);
    try {
      const headers = await buildAuthHeaders(user);
      const res = await fetch("/api/crm/customers?limit=200", {
        method: "GET",
        headers,
        cache: "no-store",
      });
      const data = await readApiJson<CustomerListResponse & { error?: string }>(res);
      if (!res.ok) {
        const cid = getResponseCorrelationId(res);
        throw new Error(data.error || `Failed to load CRM customers${cid ? ` cid=${cid}` : ""}`);
      }

      const nextLeads = data.customers.map((customer) => ({
        id: customer.customerId,
        companyName: customer.companyName,
        founderName: customer.contactName || "",
        email: customer.email || "",
        phone: customer.phone || "",
        source: customer.sourceLabel || undefined,
        businessUnit: normalizeBusinessUnit(customer.businessUnit),
        offerCode:
          normalizeOfferCode(customer.offerCode) ||
          DEFAULT_OFFER_CODE_BY_BUSINESS[normalizeBusinessUnit(customer.businessUnit)],
        pipelineStage: normalizeCrmPipelineStage(customer.pipelineStage),
        lastTimelineAt: customer.lastTimelineAt || null,
        timelineCount: Number(customer.timelineCount || 0),
      }));

      setLeads(nextLeads);
      setLeadsLoadComplete(true);
      setSourceOfTruth(data.sourceOfTruth);
      setSelectedLeadId((current) => {
        if (current && nextLeads.some((lead) => lead.id === current)) return current;
        return nextLeads[0]?.id || null;
      });
    } catch (error) {
      setLeadsLoadError(error instanceof Error ? error.message : "Unable to load pipeline contacts.");
      setLeadsLoadComplete(false);
      toast.error("Failed to load CRM", {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setLoadingLeads(false);
    }
  }

  async function loadTimeline(customerId: string) {
    if (!user) return;
    timelineAbortRef.current?.abort();
    const controller = new AbortController();
    timelineAbortRef.current = controller;
    setLoadingTimeline(true);
    try {
      const headers = await buildAuthHeaders(user);
      const res = await fetch(`/api/crm/customers/${encodeURIComponent(customerId)}/timeline?limit=50`, {
        method: "GET",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await readApiJson<TimelineResponse & { error?: string }>(res);
      if (controller.signal.aborted || timelineAbortRef.current !== controller) return;
      if (!res.ok) {
        const cid = getResponseCorrelationId(res);
        throw new Error(data.error || `Failed to load customer timeline${cid ? ` cid=${cid}` : ""}`);
      }
      setTimelineEvents(data.events || []);
      setTimelineSource(data.sourceOfTruth);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      toast.error("Failed to load timeline", {
        description: error instanceof Error ? error.message : String(error),
      });
      if (timelineAbortRef.current === controller) setTimelineEvents([]);
    } finally {
      if (timelineAbortRef.current === controller) {
        timelineAbortRef.current = null;
        setLoadingTimeline(false);
      }
    }
  }

  async function updateLeadStage(leadId: string, nextStage: CrmPipelineStage) {
    if (!user || updatingLeadId === leadId) return;

    const currentLead = leads.find((lead) => lead.id === leadId);
    if (!currentLead || currentLead.pipelineStage === nextStage) return;

    const previousStage = currentLead.pipelineStage;
    selectedLeadIdRef.current = leadId;
    setSelectedLeadId(leadId);
    setUpdatingLeadId(leadId);
    setLeads((current) =>
      current.map((lead) => (lead.id === leadId ? { ...lead, pipelineStage: nextStage } : lead))
    );

    try {
      const headers = await buildAuthHeaders(user, {
        idempotencyKey: crypto.randomUUID(),
      });
      const res = await fetch(`/api/crm/customers/${encodeURIComponent(leadId)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          pipelineStage: nextStage,
        }),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        const cid = getResponseCorrelationId(res);
        throw new Error(data.error || `Failed to update stage${cid ? ` cid=${cid}` : ""}`);
      }
      toast.success("Pipeline stage updated");
      if (selectedLeadIdRef.current === leadId) {
        await loadTimeline(leadId);
      }
    } catch (error) {
      setLeads((current) =>
        current.map((lead) =>
          lead.id === leadId && lead.pipelineStage === nextStage
            ? { ...lead, pipelineStage: previousStage }
            : lead
        )
      );
      toast.error("Failed to move lead", {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setUpdatingLeadId((current) => (current === leadId ? null : current));
    }
  }

  const onDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;

    const nextStage = destination.droppableId as CrmPipelineStage;
    if (!CRM_PIPELINE_STAGE_ORDER.includes(nextStage)) return;
    await updateLeadStage(draggableId, nextStage);
  };

  function openContactTimeline(leadId: string) {
    setSelectedLeadId(leadId);
    document.getElementById("crm-contact-timeline")?.scrollIntoView({ block: "start", behavior: "auto" });
    document.getElementById("crm-contact-timeline")?.focus({ preventScroll: true });
  }

  const handleCreateLead = async () => {
    if (!user || !newLeadData.companyName.trim()) return;
    try {
      const headers = await buildAuthHeaders(user, {
        idempotencyKey: crypto.randomUUID(),
      });
      const res = await fetch("/api/crm/customers", {
        method: "POST",
        headers,
        body: JSON.stringify({
          companyName: newLeadData.companyName.trim(),
          contactName: newLeadData.founderName.trim() || undefined,
          email: newLeadData.email.trim() || undefined,
          phone: newLeadData.phone.trim() || undefined,
          businessUnit: newLeadData.businessUnit,
          offerCode: newLeadData.offerCode,
          pipelineStage: "lead_capture",
        }),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        const cid = getResponseCorrelationId(res);
        throw new Error(data.error || `Failed to create customer${cid ? ` cid=${cid}` : ""}`);
      }
      setNewLeadOpen(false);
      setNewLeadData({
        companyName: "",
        founderName: "",
        email: "",
        phone: "",
        businessUnit: "rt_solutions",
        offerCode: DEFAULT_OFFER_CODE_BY_BUSINESS.rt_solutions,
      });
      toast.success("Lead created");
      await loadCustomers();
    } catch (error) {
      toast.error("Error creating lead", {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <div className="crm-page min-h-screen">
      <OperatorWorkbench active={workspace} onChange={setWorkspace} onAdd={() => setNewLeadOpen(true)} addButtonRef={addContactButtonRef} registry={portfolioRegistry} loading={loadingPortfolioRegistry} />
      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="text-xs">
          <p className="text-zinc-400">
            Editable lead pipeline source:{" "}
            <span className="text-zinc-200">
              {sourceOfTruth === "paperclip" ? "Paperclip" : "Projected Firestore fallback"}
            </span>
          </p>
        </div>

        <Dialog open={newLeadOpen} onOpenChange={setNewLeadOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto border-zinc-800 bg-zinc-950 text-white" onCloseAutoFocus={(event) => { event.preventDefault(); addContactButtonRef.current?.focus(); }}>
            <DialogHeader>
              <DialogTitle>Add a contact</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-4">
              <div className="space-y-2">
                <Label htmlFor="crm-company">Company or display name</Label>
                <Input
                  id="crm-company"
                  value={newLeadData.companyName}
                  onChange={(e) => setNewLeadData({ ...newLeadData, companyName: e.target.value })}
                  className="border-zinc-700 bg-zinc-900"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="crm-name">Contact name</Label>
                <Input
                  id="crm-name"
                  value={newLeadData.founderName}
                  onChange={(e) => setNewLeadData({ ...newLeadData, founderName: e.target.value })}
                  className="border-zinc-700 bg-zinc-900"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="crm-email">Email</Label>
                <Input
                  id="crm-email" type="email" autoComplete="email"
                  value={newLeadData.email}
                  onChange={(e) => setNewLeadData({ ...newLeadData, email: e.target.value })}
                  className="border-zinc-700 bg-zinc-900"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="crm-phone">Phone</Label>
                <Input
                  id="crm-phone" type="tel" autoComplete="tel"
                  value={newLeadData.phone}
                  onChange={(e) => setNewLeadData({ ...newLeadData, phone: e.target.value })}
                  className="border-zinc-700 bg-zinc-900"
                />
              </div>
              <div className="space-y-2">
                <Label>Business Unit</Label>
                <Select
                  value={newLeadData.businessUnit}
                  onValueChange={(value) =>
                    setNewLeadData({
                      ...newLeadData,
                      businessUnit: normalizeBusinessUnit(value),
                    })
                  }
                >
                  <SelectTrigger className="border-zinc-700 bg-zinc-900">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-zinc-800 bg-zinc-950 text-zinc-100">
                    <SelectItem value="rt_solutions">RT.Solutions</SelectItem>
                    <SelectItem value="rosser_nft_gallery">Rosser Gallery</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Offer Package</Label>
                <Select
                  value={normalizeOfferCode(newLeadData.offerCode)}
                  onValueChange={(value) => setNewLeadData({ ...newLeadData, offerCode: value })}
                >
                  <SelectTrigger className="border-zinc-700 bg-zinc-900">
                    <SelectValue placeholder="Select offer" />
                  </SelectTrigger>
                  <SelectContent className="border-zinc-800 bg-zinc-950 text-zinc-100">
                    {offerOptions.map((offer) => (
                      <SelectItem key={offer.code} value={offer.code}>
                        {offer.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-zinc-400">Adding a contact does not subscribe them to email or authorize outreach.</p>
              <Button onClick={handleCreateLead} className="min-h-12 w-full" disabled={!newLeadData.companyName.trim()}>
                Save contact
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="mb-8 empty:hidden">
      <GoogleOAuthCallbackFeedback onResult={showOAuthOutreach} />
      </div>

      <div id="crm-panel-assistant" role="tabpanel" aria-labelledby="crm-tab-assistant" hidden={workspace !== "assistant"} className="crm-panel">
        <ConversationWorkspace user={user} active={workspace === "assistant"} onNavigate={(destination) => {
          setWorkspace(destination);
          document.getElementById(`crm-tab-${destination}`)?.focus();
        }} />
      </div>

      <div id="crm-panel-outreach" role="tabpanel" aria-labelledby="crm-tab-outreach" hidden={workspace !== "outreach"} className="crm-panel">
      <WarmReconnectOwnerTest />
      <details className="crm-registry-detail">
      <summary>Imported registry and permission evidence</summary>
      <PortfolioRegistrySummary
        summary={portfolioRegistry}
        loading={loadingPortfolioRegistry}
        error={portfolioRegistryError}
      />
      </details>

      <WarmReconnectCampaign
        campaign={warmReconnectCampaign}
        loading={loadingWarmReconnectCampaign}
        error={warmReconnectCampaignError}
      />

      <WarmReconnectActivation campaign={warmReconnectCampaign} />
      </div>

      <div id="crm-panel-share" role="tabpanel" aria-labelledby="crm-tab-share" hidden={workspace !== "share"} className="crm-panel">
        <FirstPartyShareCards />
      </div>

      <div id="crm-panel-activity" role="tabpanel" aria-labelledby="crm-tab-activity" hidden={workspace !== "activity"} className="crm-panel">
      <section
        aria-labelledby="daily-outcome-heading"
        className="mb-6 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 sm:p-4"
        data-testid="crm-daily-outcome-proof"
      >
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="daily-outcome-heading" className="text-base font-semibold text-white">
              Today&apos;s outcome proof
            </h2>
            <p className="text-xs text-zinc-400">
              A discovery does not count. Success requires a confirmed meeting receipt or a complete,
              open, application-ready opportunity.
            </p>
          </div>
          <p className="text-[11px] text-zinc-500">
            As of {dailyOutcomes ? formatTimelineDate(dailyOutcomes.asOf) : "pending"}
            {dailyOutcomes ? ` · ${dailyOutcomes.timeZone}` : ""}
          </p>
        </div>

        {loadingDailyOutcomes ? (
          <p className="rounded-lg border border-zinc-800 p-4 text-sm text-zinc-500">
            Verifying today&apos;s receipts…
          </p>
        ) : dailyOutcomeError ? (
          <div className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-red-200">Proof unavailable — not counted</p>
              <p className="break-words text-xs text-red-200/70">{dailyOutcomeError}</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(dailyOutcomes?.outcomes || []).map((outcome) => {
              const winner =
                outcome.evidence.find((item) => item.kind === outcome.winningKind) ||
                outcome.evidence[0] ||
                null;
              return (
                <article
                  key={outcome.outcomeId}
                  className="min-w-0 rounded-lg border border-zinc-800 bg-black/40 p-3"
                  data-business-unit={outcome.businessUnit}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-white">
                        {outcome.organizationName}
                      </h3>
                      <p className="text-[11px] text-zinc-500">{outcome.localDate}</p>
                    </div>
                    <Badge
                      variant="outline"
                      className={DAILY_OUTCOME_STATUS_COLORS[outcome.status]}
                    >
                      {outcome.status === "met" ? (
                        <CircleCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                      ) : null}
                      {formatDailyOutcomeStatus(outcome.status)}
                    </Badge>
                  </div>

                  {winner ? (
                    <div className="mt-3 space-y-2">
                      <p className="break-words text-sm text-zinc-100">{winner.title}</p>
                      <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-400">
                        <span>
                          {winner.kind === "meeting_booked" ? "Confirmed meeting" : "Application ready"}
                        </span>
                        {winner.score !== null ? <span>· Fit {winner.score}</span> : null}
                        {winner.deadline ? (
                          <span>· {winner.kind === "meeting_booked" ? "Starts" : "Deadline"} {formatTimelineDate(winner.deadline)}</span>
                        ) : null}
                      </div>
                      <p className="break-words text-xs text-zinc-400">{winner.nextAction}</p>
                      {winner.sourceUrl ? (
                        <a
                          href={winner.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block text-xs text-blue-300 underline underline-offset-2"
                        >
                          Open public source
                        </a>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <p className="text-sm text-zinc-300">
                        {outcome.status === "not_observed"
                          ? "No current source receipt is available for this organization."
                          : "No qualifying receipt yet today."}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {outcome.counts.rejectedCandidates} candidate
                        {outcome.counts.rejectedCandidates === 1 ? "" : "s"} failed closed.
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      </div>

      <div id="crm-panel-people" role="tabpanel" aria-labelledby="crm-tab-people" hidden={workspace !== "people"} className="crm-panel">
      {user && workspace === "people" && brandFilter !== "rosser_nft_gallery" && (
        <RtIntakeInbox key={user.uid} user={user} />
      )}
      <div className="crm-filterbar">
        <label htmlFor="crm-search">Find a pipeline contact<input id="crm-search" type="search" value={peopleQuery} onChange={(event) => setPeopleQuery(event.target.value)} placeholder="Name, organization, email or phone" /></label>
        <label htmlFor="crm-brand-filter">Business<select id="crm-brand-filter" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value as CrmBrandFilter)}><option value="all">Both businesses</option><option value="rosser_nft_gallery">Rosser Gallery</option><option value="rt_solutions">RT Solutions</option></select></label>
      </div>
      <p className="mb-4 text-xs text-zinc-400" role="status">{loadingLeads ? "Loading pipeline contacts…" : !leadsLoadComplete ? "Pipeline count unavailable until the source loads." : `${visibleLeads.length} of ${leads.length} loaded pipeline contacts. Imported registry people are reviewed separately under Outreach.`}</p>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="rounded-xl border border-zinc-900 bg-zinc-950/30 p-3 md:overflow-x-auto">
          {leadsLoadError ? (
            <div role="alert" className="p-5 text-sm text-amber-200"><p>Pipeline contacts could not be loaded.</p><p className="mt-2 break-words text-xs">{leadsLoadError}</p><Button type="button" className="mt-4 min-h-11" onClick={() => void loadCustomers()}>Try loading contacts again</Button></div>
          ) : loadingLeads || !leadsLoadComplete ? (
            <div className="flex min-h-[320px] items-center justify-center text-sm text-zinc-500">
              Loading CRM customers...
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden" data-testid="crm-mobile-list">
                <div className="flex items-center justify-between px-1 pb-1">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Customers</h2>
                    <p className="text-xs text-zinc-500">Update a stage from any phone.</p>
                  </div>
                  <Badge variant="secondary" className="bg-zinc-800 text-zinc-300">
                    {visibleLeads.length}
                  </Badge>
                </div>

                {visibleLeads.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-10 text-center text-sm text-zinc-500">
                    {leads.length ? "No matching contacts. Try a different search or business." : "No pipeline contacts yet. Add a contact above to get started."}
                  </p>
                ) : (
                  visibleLeads.map((lead) => {
                    const isSelected = lead.id === selectedLeadId;
                    const isUpdating = lead.id === updatingLeadId;
                    return (
                      <Card
                        key={lead.id}
                        className={`border-zinc-800 bg-zinc-950 ${
                          isSelected ? "border-blue-500/50 ring-1 ring-blue-500/40" : ""
                        }`}
                      >
                        <CardContent className="space-y-4 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="truncate font-semibold text-white">{lead.companyName}</h3>
                              <p className="truncate text-sm text-zinc-400">
                                {lead.founderName || "No contact name"}
                              </p>
                            </div>
                            <Badge variant="secondary" className="shrink-0 bg-zinc-800 text-zinc-300">
                              {lead.timelineCount}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <Badge className={STAGE_COLORS[lead.pipelineStage]}>
                              {formatCrmPipelineStageLabel(lead.pipelineStage)}
                            </Badge>
                            <Badge variant="outline" className="border-zinc-700 text-zinc-300">
                              {lead.offerCode}
                            </Badge>
                          </div>

                          <label className="block space-y-2 text-xs font-medium text-zinc-300">
                            <span>Pipeline stage</span>
                            <select
                              aria-label={`Pipeline stage for ${lead.companyName}`}
                              value={lead.pipelineStage}
                              disabled={isUpdating}
                              onChange={(event) =>
                                void updateLeadStage(lead.id, event.target.value as CrmPipelineStage)
                              }
                              className="h-11 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 disabled:cursor-wait disabled:opacity-60"
                            >
                              {STAGE_COLUMNS.map((stage) => (
                                <option key={stage.id} value={stage.id}>
                                  {stage.title}
                                </option>
                              ))}
                            </select>
                          </label>

                          <div className="flex items-center justify-between gap-3 border-t border-zinc-900 pt-3">
                            <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-500">
                              <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{formatBusinessUnitLabel(lead.businessUnit)}</span>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-pressed={isSelected}
                              onClick={() => openContactTimeline(lead.id)}
                              className="shrink-0 border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
                            >
                              {isSelected ? "Timeline selected" : "View timeline"}
                            </Button>
                          </div>
                          {isUpdating ? (
                            <p className="text-xs text-cyan-300" role="status">
                              Updating pipeline stage...
                            </p>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  })
                )}
              </div>

              <div className="hidden md:block" data-testid="crm-desktop-board">
                <DragDropContext onDragEnd={onDragEnd}>
                  <div className="flex min-w-[1260px] gap-6" aria-label="CRM pipeline drag board">
                    {STAGE_COLUMNS.map((column) => {
                      const stageId = column.id as CrmPipelineStage;
                      const stageLeads = leadsByStage[stageId];
                      return (
                        <div key={column.id} className="min-w-[280px] flex-1">
                          <div className="mb-4 flex items-center justify-between rounded-lg border border-white/5 bg-zinc-900/50 p-3">
                            <span className="font-semibold text-zinc-200">{column.title}</span>
                            <Badge variant="secondary" className="bg-zinc-800 text-zinc-400">
                              {stageLeads.length}
                            </Badge>
                          </div>

                          <Droppable droppableId={column.id}>
                            {(provided, snapshot) => (
                              <div
                                {...provided.droppableProps}
                                ref={provided.innerRef}
                                className={`min-h-[500px] space-y-3 rounded-xl p-2 transition-colors ${
                                  snapshot.isDraggingOver ? "bg-zinc-900/30" : "bg-transparent"
                                }`}
                              >
                                {stageLeads.map((lead, index) => (
                                  <Draggable key={lead.id} draggableId={lead.id} index={index}>
                                    {(dragProvided, dragSnapshot) => {
                                      const isSelected = lead.id === selectedLeadId;
                                      return (
                                        <Card
                                          ref={dragProvided.innerRef}
                                          {...dragProvided.draggableProps}
                                          {...dragProvided.dragHandleProps}
                                          onClick={() => openContactTimeline(lead.id)}
                                          className={`cursor-pointer border-zinc-800 bg-zinc-950 transition-all ${
                                            dragSnapshot.isDragging
                                              ? "rotate-2 shadow-2xl ring-2 ring-blue-500/50"
                                              : isSelected
                                                ? "border-blue-500/50 shadow-lg ring-1 ring-blue-500/40"
                                                : "shadow-sm hover:border-zinc-700"
                                          }`}
                                        >
                                          <CardContent className="space-y-3 p-4">
                                            <div className="flex items-start justify-between gap-2">
                                              <div className="min-w-0">
                                                <h3 className="truncate font-semibold text-white">
                                                  {lead.companyName}
                                                </h3>
                                                <p className="truncate text-sm text-zinc-400">
                                                  {lead.founderName || "No contact name"}
                                                </p>
                                              </div>
                                              <Badge
                                                variant="secondary"
                                                className="bg-zinc-800 text-zinc-300"
                                              >
                                                {lead.timelineCount}
                                              </Badge>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                              <Badge className={STAGE_COLORS[lead.pipelineStage]}>
                                                {formatCrmPipelineStageLabel(lead.pipelineStage)}
                                              </Badge>
                                              <Badge
                                                variant="outline"
                                                className="border-zinc-700 text-zinc-300"
                                              >
                                                {lead.offerCode}
                                              </Badge>
                                            </div>
                                            <div className="flex items-center justify-between border-t border-zinc-900 pt-2">
                                              <div className="flex items-center gap-2 text-xs text-zinc-500">
                                                <Calendar className="h-3 w-3" aria-hidden="true" />
                                                <span>{formatBusinessUnitLabel(lead.businessUnit)}</span>
                                              </div>
                                              {lead.email ? (
                                                <MailIcon className="h-3 w-3 text-zinc-500" />
                                              ) : (
                                                <span className="text-[11px] text-zinc-600">no email</span>
                                              )}
                                            </div>
                                          </CardContent>
                                        </Card>
                                      );
                                    }}
                                  </Draggable>
                                ))}
                                {provided.placeholder}
                              </div>
                            )}
                          </Droppable>
                        </div>
                      );
                    })}
                  </div>
                </DragDropContext>
              </div>
            </>
          )}
        </div>

        <Card className="border-zinc-800 bg-zinc-950">
          <CardContent className="space-y-4 p-4">
            <div className="space-y-1">
              <h2 id="crm-contact-timeline" tabIndex={-1} className="scroll-mt-20 text-lg font-semibold text-white">Contact activity</h2>
              <p className="text-xs text-zinc-400">
                Source: {timelineSource === "paperclip" ? "Paperclip" : "Projected Firestore fallback"}
              </p>
            </div>

            {selectedLead ? (
              <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
                <p className="text-sm font-semibold text-white">{selectedLead.companyName}</p>
                <p className="text-xs text-zinc-400">{selectedLead.founderName || "No contact name"}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge className={STAGE_COLORS[selectedLead.pipelineStage]}>
                    {formatCrmPipelineStageLabel(selectedLead.pipelineStage)}
                  </Badge>
                  <Badge variant="outline" className="border-zinc-700 text-zinc-300">
                    {selectedLead.offerCode}
                  </Badge>
                </div>
                <div className="mt-3 space-y-1 text-xs text-zinc-500">
                  <p>{selectedLead.email || "No email on file"}</p>
                  <p>{selectedLead.phone || "No phone on file"}</p>
                  <p>Last activity: {formatTimelineDate(selectedLead.lastTimelineAt)}</p>
                </div>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-6 text-center text-sm text-zinc-500">
                Select a customer to inspect timeline state.
              </p>
            )}

            <div className="space-y-3">
              {loadingTimeline ? (
                <p className="text-sm text-zinc-500">Loading timeline...</p>
              ) : !selectedLead || timelineEvents.length === 0 ? (
                <p className="text-sm text-zinc-500">No customer-linked activity yet.</p>
              ) : (
                timelineEvents.map((event) => (
                  <div
                    key={event.eventId}
                    className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-sm text-white">{event.summary}</p>
                        {event.detail ? (
                          <p className="text-xs text-zinc-400">{event.detail}</p>
                        ) : null}
                      </div>
                      <Badge className={CHANNEL_COLORS[event.channel]}>{event.channel}</Badge>
                    </div>
                    <p className="mt-2 text-[11px] text-zinc-500">
                      {formatTimelineDate(event.occurredAt)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
      </div>
    </div>
  );
}

function MailIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}
