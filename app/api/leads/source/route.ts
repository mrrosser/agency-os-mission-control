import { isDeepStrictEqual } from "node:util";
import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { withApiHandler, ApiError } from "@/lib/api/handler";
import { parseJson } from "@/lib/api/validation";
import { requireFirebaseAuth } from "@/lib/api/auth";
import { getAdminDb } from "@/lib/firebase-admin";
import { resolveSecret } from "@/lib/api/secrets";
import { sanitizeLogPayload } from "@/lib/api/guardrails";
import { sourceLeads } from "@/lib/leads/sourcing";
import type { LeadSourceRequest } from "@/lib/leads/types";
import { stripUndefined } from "@/lib/firestore/strip-undefined";
import { buildLeadDocId } from "@/lib/lead-runs/ids";
import { buildInitialLeadStageProgress } from "@/lib/lead-runs/stages";
import {
  normalizeBusinessUnit,
  resolveOfferCodeForBusinessUnit,
} from "@/lib/revenue/offers";

const bodySchema = z.object({
  // Allow longer natural-language descriptions; downstream providers may further truncate.
  query: z.string().min(1).max(500).optional(),
  industry: z.string().min(1).max(80).optional(),
  location: z.string().min(1).max(120).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  minScore: z.number().int().min(0).max(100).optional(),
  sources: z.array(z.enum(["googlePlaces", "firestore", "apifyMaps"])).optional(),
  includeEnrichment: z.boolean().optional(),
  businessUnit: z.enum(["rosser_nft_gallery", "rt_solutions"]).default("rt_solutions"),
  offerCode: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9-]+$/)
    .optional(),
  budget: z
    .object({
      maxCostUsd: z.number().positive().max(100).optional(),
      maxPages: z.number().int().positive().max(20).optional(),
      maxRuntimeSec: z.number().int().positive().max(180).optional(),
    })
    .optional(),
});

interface LeadSourceDiagnostics {
  requestedLimit: number;
  fetchedTotal: number;
  dedupedTotal: number;
  duplicatesRemoved: number;
  domainClusters: number;
  maxDomainClusterSize: number;
  scoredTotal: number;
  filteredByScore: number;
  withEmail: number;
  withoutEmail: number;
  budget: {
    maxCostUsd: number;
    maxPages: number;
    maxRuntimeSec: number;
    costUsedUsd: number;
    pagesUsed: number;
    runtimeSec: number;
    stopped: boolean;
    stopReason?: string;
    stopProvider?: string;
  };
}

export const POST = withApiHandler(
  async ({ request, log, correlationId }) => {
    const body = await parseJson(request, bodySchema);
    const user = await requireFirebaseAuth(request, log);

    const requestPayload: LeadSourceRequest = {
      query: body.query,
      industry: body.industry,
      location: body.location,
      limit: body.limit || 10,
      minScore: body.minScore,
      sources: body.sources,
      includeEnrichment: body.includeEnrichment ?? true,
      businessUnit: body.businessUnit,
      offerCode: body.offerCode,
      budget: body.budget,
    };
    const businessUnit = normalizeBusinessUnit(requestPayload.businessUnit || "rt_solutions");
    const offerResolution = resolveOfferCodeForBusinessUnit(businessUnit, requestPayload.offerCode);
    const offerCode = offerResolution.offerCode;

    if (!requestPayload.query && !requestPayload.industry && !(requestPayload.sources || []).includes("firestore")) {
      throw new ApiError(400, "Provide a query or industry to source leads.");
    }

    const idempotencyKey = request.headers.get("x-idempotency-key") || "";
    if (idempotencyKey && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(idempotencyKey)) {
      throw new ApiError(400, "Invalid sourcing key.");
    }
    const runId = idempotencyKey || crypto.randomUUID();
    const runRef = getAdminDb().collection("lead_runs").doc(runId);
    const conflict = () => new ApiError(409, "Sourcing key unavailable. Start a new run.");
    if (idempotencyKey) {
      const existing = await runRef.get();
      if (existing.exists) {
        const run = existing.data();
        // Only replay results collected under the current provider isolation rules.
        if (!run || run.userId !== user.uid || run.businessUnit !== businessUnit ||
            run.sourceScopeVersion !== 1 || !isDeepStrictEqual(run.request, stripUndefined(requestPayload))) {
          throw conflict();
        }
        const leadsSnap = await runRef.collection("leads").get();
        const cached = leadsSnap.docs.map((doc) => doc.data());
        if (cached.some((row) => row.userId !== user.uid || row.businessUnit !== businessUnit)) {
          throw conflict();
        }
        return NextResponse.json({
          runId,
          leads: cached,
          sourcesUsed: run.sourcesUsed || [],
          warnings: run.warnings || [],
          cached: true,
        });
      }
    }

    log.info("lead.source.request", sanitizeLogPayload({
      ...requestPayload,
      correlationId,
      idempotency: Boolean(idempotencyKey),
    }));

    const googlePlacesKey = await resolveSecret(
      user.uid,
      "googlePlacesKey",
      "GOOGLE_PLACES_API_KEY"
    );

    const firecrawlKey = await resolveSecret(
      user.uid,
      "firecrawlKey",
      "FIRECRAWL_API_KEY"
    );
    const apifyToken = process.env.APIFY_TOKEN;

    const { leads, sourcesUsed, warnings, diagnostics } = await sourceLeads(requestPayload, {
      uid: user.uid,
      googlePlacesKey,
      firecrawlKey,
      apifyToken,
      log,
    });

    const routeWarnings = [...(warnings || [])];
    if (offerResolution.adjusted && offerResolution.requestedCode) {
      const warning = `offer_code '${offerResolution.requestedCode}' is not valid for business_unit '${businessUnit}'; defaulted to '${offerCode}'`;
      routeWarnings.unshift(warning);
      log.warn("lead.source.offer_code_adjusted", {
        requestedOfferCode: offerResolution.requestedCode,
        businessUnit,
        appliedOfferCode: offerCode,
      });
    }

    const rawTotal = diagnostics?.rawCount ?? leads.length;
    const dedupedTotal = diagnostics?.dedupedCount ?? leads.length;
    const duplicatesRemoved = diagnostics?.duplicatesRemoved ?? Math.max(0, rawTotal - dedupedTotal);
    const domainClusters = diagnostics?.domainClusters ?? 0;
    const maxDomainClusterSize = diagnostics?.maxDomainClusterSize ?? 0;

    const scored = leads
      .filter((lead) => (requestPayload.minScore ? (lead.score || 0) >= requestPayload.minScore : true))
      .sort((a, b) => (b.score || 0) - (a.score || 0));
    const filteredOut = Math.max(0, dedupedTotal - scored.length);
    const withEmail = scored.filter((lead) => Boolean(lead.email && lead.email.trim())).length;
    const sourceDiagnostics: LeadSourceDiagnostics = {
      requestedLimit: requestPayload.limit || 10,
      fetchedTotal: rawTotal,
      dedupedTotal,
      duplicatesRemoved,
      domainClusters,
      maxDomainClusterSize,
      scoredTotal: scored.length,
      filteredByScore: filteredOut,
      withEmail,
      withoutEmail: Math.max(0, scored.length - withEmail),
      budget: diagnostics?.budget || {
        maxCostUsd: Number(requestPayload.budget?.maxCostUsd || 0),
        maxPages: Number(requestPayload.budget?.maxPages || 0),
        maxRuntimeSec: Number(requestPayload.budget?.maxRuntimeSec || 0),
        costUsedUsd: 0,
        pagesUsed: 0,
        runtimeSec: 0,
        stopped: false,
      },
    };

    const batch = getAdminDb().batch();
    const leadsRef = runRef.collection("leads");
    scored.forEach((lead) => {
      const docId = buildLeadDocId({ source: lead.source, id: lead.id });
      batch.set(
        leadsRef.doc(docId),
        stripUndefined({
          ...lead,
          userId: user.uid,
          runId,
          businessUnit,
          offerCode,
          pipelineStage: "lead_capture",
          status: "new",
          stageProgress: buildInitialLeadStageProgress({
            includeEnrichment: requestPayload.includeEnrichment ?? true,
          }),
          createdAt: FieldValue.serverTimestamp(),
        }) as Record<string, unknown>,
        { merge: true }
      );
    });

    batch.create(
      runRef,
      stripUndefined({
        userId: user.uid,
        request: requestPayload,
        sourceScopeVersion: 1,
        businessUnit,
        offerCode,
        sourcesUsed,
        warnings: routeWarnings,
        candidateTotal: rawTotal,
        filteredOut,
        sourceDiagnostics,
        total: scored.length,
        createdAt: FieldValue.serverTimestamp(),
      }) as Record<string, unknown>,
    );

    try {
      await batch.commit();
    } catch (error) {
      // The create precondition protects the entire batch when two requests race.
      if ((error as { code?: unknown } | null)?.code === 6) throw conflict();
      throw error;
    }

    log.info("lead.source.completed", {
      runId,
      sourcesUsed,
      total: scored.length,
    });

    return NextResponse.json({
      runId,
      leads: scored,
      sourcesUsed,
      warnings: routeWarnings,
      candidateTotal: rawTotal,
      filteredOut,
      sourceDiagnostics,
    });
  },
  { route: "leads.source" }
);
