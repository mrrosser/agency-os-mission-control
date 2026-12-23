import "server-only";

import type { Logger } from "@/lib/logging";
import type { LeadBusinessUnit, LeadCandidate } from "@/lib/leads/types";
import { matchesLeadLocation } from "@/lib/leads/location";
import { getAdminDb } from "@/lib/firebase-admin";

interface FirestoreLeadParams {
    uid: string;
    limit: number;
    businessUnit?: LeadBusinessUnit;
    location?: string;
    log?: Logger;
}

export async function fetchFirestoreLeads(params: FirestoreLeadParams): Promise<LeadCandidate[]> {
    const { uid, limit, log, businessUnit = "rt_solutions", location } = params;
    if (businessUnit !== "rt_solutions" && businessUnit !== "rosser_nft_gallery") return [];

    // Reuse the owner/date index. Bound reads even when most recent rows are out of scope.
    const readLimit = Math.min(limit * 4, 100);
    const snapshot = await getAdminDb()
        .collection("leads")
        .where("userId", "==", uid)
        .orderBy("createdAt", "desc")
        .limit(readLimit)
        .get();

    const leads: LeadCandidate[] = [];
    for (const doc of snapshot.docs) {
        const data = doc.data();
        // Only the request may default to RT. Never relabel an unclassified CRM record.
        if (data.businessUnit !== businessUnit) continue;
        const address = typeof data.location === "string" ? data.location : undefined;
        if (location?.trim() && !matchesLeadLocation(address, location)) continue;
        leads.push({
            id: doc.id,
            businessUnit,
            companyName: data.company || data.companyName || "Unknown",
            founderName: data.name || data.founderName,
            email: data.email,
            phone: data.phone,
            website: data.website,
            location: address,
            industry: data.industry,
            source: "firestore",
            enriched: Boolean(data.website || data.phone),
        });
        if (leads.length >= limit) break;
    }
    log?.info("lead.source.firestore.fetched", { count: leads.length, read: snapshot.size });
    return leads;
}
