"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type Platform = "x" | "reddit" | "youtube" | "instagram" | "facebook" | "tiktok" | "website" | "other";
type ProspectType = "individual_trader" | "creator_or_educator" | "trading_community";
type ProductInterest = "prop_firm" | "tradingview" | "both" | "unknown";
type CandidateStatus = "pending_review" | "added_to_leads" | "dismissed";

type Candidate = {
  id: string;
  display_name: string;
  prospect_type: ProspectType;
  platform: Platform;
  source_url: string;
  source_title: string;
  product_interest: ProductInterest;
  intent_signal: string;
  relevance_reason: string;
  candidate_status: CandidateStatus;
  created_at: string;
};

const PLATFORM_LABELS: Record<Platform, string> = {
  x: "X",
  reddit: "Reddit",
  youtube: "YouTube",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  website: "Web",
  other: "Other",
};

const TYPE_LABELS: Record<ProspectType, string> = {
  individual_trader: "Forex trader",
  creator_or_educator: "Creator / educator",
  trading_community: "Trading community",
};

const INTEREST_LABELS: Record<ProductInterest, string> = {
  prop_firm: "Prop Firm",
  tradingview: "TradingView",
  both: "Both",
  unknown: "Not yet clear",
};

const SOURCE_BY_PLATFORM: Record<Platform, string> = {
  x: "x",
  reddit: "other",
  youtube: "youtube",
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
  website: "other",
  other: "other",
};

export default function FthGrowthAIProspectDiscovery() {
  const [query, setQuery] = useState(
    "Find Nigerian forex traders who are publicly asking for help choosing prop firm challenges, funded accounts, or TradingView subscriptions. Prefer real trader posts, not vendors, advertisements, or referral promotions."
  );
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from("fth_growth_prospect_candidates")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (loadError) {
      setError(/fth_growth_prospect_candidates|does not exist|schema cache/i.test(loadError.message)
        ? "Apply the FTH Growth AI discovery migration before using this workspace."
        : loadError.message);
    } else {
      setCandidates((data ?? []) as Candidate[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  async function discoverProspects() {
    if (query.trim().length < 12) {
      setError("Describe the type of forex trader or public signal you want to find.");
      return;
    }

    setSearching(true);
    setError("");
    setNotice("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error("Your admin session has expired. Sign in again.");

      const response = await fetch("/api/admin/growth-ai/discover", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ query: query.trim() }),
      });
      const payload = await response.json().catch(() => null) as
        | { message?: string; error?: string; prospectsFound?: number; newCandidatesSaved?: number; duplicatesSkipped?: number }
        | null;
      if (!response.ok || !payload) throw new Error(payload?.error || "Prospect discovery failed.");
      setNotice(payload.message || `Found ${payload.prospectsFound ?? 0} person or people.`);
      await loadCandidates();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to discover prospects.");
    } finally {
      setSearching(false);
    }
  }

  async function addToLeadCentre(candidate: Candidate) {
    if (candidate.candidate_status !== "pending_review") return;
    setSavingId(candidate.id);
    setError("");
    setNotice("");

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Your admin session has expired. Sign in again.");

      const note = [
        "Discovered through FTH Growth AI public web research.",
        `Research signal: ${candidate.relevance_reason}`,
        "No direct contact permission is recorded. Use only a permitted public engagement route or obtain opt-in before WhatsApp/email marketing.",
      ].join("\n");

      const { data: lead, error: leadError } = await supabase
        .from("fth_leads")
        .insert({
          full_name: candidate.display_name,
          source: SOURCE_BY_PLATFORM[candidate.platform],
          source_url: candidate.source_url,
          product_interest: candidate.product_interest,
          status: "new",
          whatsapp_opt_in: false,
          email_opt_in: false,
          consent_note: null,
          consent_recorded_at: null,
          notes: note,
          created_by: authData.user.id,
        })
        .select("id")
        .single();

      if (leadError || !lead) throw new Error(leadError?.message || "Could not add this candidate to the Lead Centre.");

      const { error: activityError } = await supabase.from("fth_lead_activities").insert({
        lead_id: lead.id,
        activity_type: "discovered",
        channel: "other",
        details: `Public-source candidate reviewed and added from ${PLATFORM_LABELS[candidate.platform]}. No direct marketing permission was assumed.`,
        created_by: authData.user.id,
      });
      if (activityError) throw new Error(`Lead added, but the activity could not be recorded: ${activityError.message}`);

      const { error: candidateError } = await supabase
        .from("fth_growth_prospect_candidates")
        .update({ candidate_status: "added_to_leads", linked_lead_id: lead.id })
        .eq("id", candidate.id);
      if (candidateError) throw new Error(`Lead added, but candidate status could not be updated: ${candidateError.message}`);

      setNotice(`${candidate.display_name} added to the Lead Centre. No message was sent and no contact permission was recorded.`);
      await loadCandidates();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to add this prospect.");
    } finally {
      setSavingId(null);
    }
  }

  async function dismissCandidate(candidate: Candidate) {
    const { error: dismissError } = await supabase
      .from("fth_growth_prospect_candidates")
      .update({ candidate_status: "dismissed" })
      .eq("id", candidate.id);
    if (dismissError) setError(dismissError.message);
    else {
      setNotice("Candidate dismissed from the review queue.");
      await loadCandidates();
    }
  }

  return (
    <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div className="max-w-3xl">
          <p className="text-xs font-black uppercase tracking-[.18em] text-lime-300">FTH customer finder</p>
          <h3 className="mt-2 text-2xl font-black text-white">Find potential customers</h3>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            The AI searches public posts for Nigerian traders who may need FTH products. It prioritises people asking questions—not people advertising their own services.
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
          Check each result before contacting
        </div>
      </div>

      <label className="mt-5 block text-sm font-semibold text-slate-300">
        Who should we find?
        <textarea
          value={query}
          onChange={(event) => setQuery(event.target.value.slice(0, 450))}
          rows={3}
          maxLength={450}
          className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm leading-6 text-white placeholder:text-slate-500"
          placeholder="Example: Nigerian forex traders publicly asking about prop firm challenges or TradingView."
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void discoverProspects()}
          disabled={searching || loading}
          className="rounded-xl bg-lime-400 px-5 py-3 text-sm font-black text-slate-950 hover:bg-lime-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {searching ? "Searching public sources..." : "Find potential customers"}
        </button>
        <button
          type="button"
          onClick={() => void loadCandidates()}
          disabled={loading || searching}
          className="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-200 hover:border-slate-500 disabled:opacity-50"
        >
          Refresh candidates
        </button>
        <span className="text-xs text-slate-400">Manual search is available now. Daily search is scheduled for 09:00 Nigeria time and runs automatically once CRON_SECRET and SUPABASE_SERVICE_ROLE_KEY are configured in Vercel Production. It saves public-source candidates only; it never sends messages.</span>
      </div>

      {error && <div role="alert" className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-lg font-black text-white">People to review</h4>
          <span className="text-xs text-slate-400">{candidates.length} recent candidate(s)</span>
        </div>

        {loading ? (
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-5 text-sm text-slate-400">Loading candidate queue...</div>
        ) : candidates.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-5 text-sm leading-6 text-slate-400">
            No people found yet. Select “Find potential customers” to search public posts.
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {candidates.map((candidate) => (
              <article key={candidate.id} className="rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h5 className="font-bold text-white">{candidate.display_name}</h5>
                      <span className="rounded-full border border-slate-700 px-2 py-1 text-[11px] text-slate-300">{PLATFORM_LABELS[candidate.platform]}</span>
                      <span className="rounded-full border border-slate-700 px-2 py-1 text-[11px] text-slate-300">{TYPE_LABELS[candidate.prospect_type]}</span>
                      <span className="rounded-full border border-slate-700 px-2 py-1 text-[11px] text-slate-300">{INTEREST_LABELS[candidate.product_interest]}</span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-300">{candidate.relevance_reason}</p>
                    <p className="mt-2 text-xs text-slate-500">Signal: {candidate.intent_signal.replaceAll("_", " ")}</p>
                    <a href={candidate.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-block break-all text-xs font-semibold text-lime-300 underline underline-offset-2">
                      Source: {candidate.source_title || candidate.source_url}
                    </a>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    candidate.candidate_status === "pending_review"
                      ? "bg-amber-500/10 text-amber-300"
                      : candidate.candidate_status === "added_to_leads"
                        ? "bg-emerald-500/10 text-emerald-300"
                        : "bg-slate-800 text-slate-300"
                  }`}>
                    {candidate.candidate_status === "pending_review" ? "Review this person" : candidate.candidate_status === "added_to_leads" ? "Saved for follow-up" : "Ignored"}
                  </span>
                </div>

                {candidate.candidate_status === "pending_review" && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void addToLeadCentre(candidate)}
                      disabled={savingId === candidate.id}
                      className="rounded-lg bg-lime-400 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-lime-300 disabled:opacity-50"
                    >
                      {savingId === candidate.id ? "Adding..." : "Save for follow-up"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void dismissCandidate(candidate)}
                      disabled={savingId === candidate.id}
                      className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-300 hover:border-slate-500 disabled:opacity-50"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
      <p className="mt-5 text-xs leading-5 text-slate-500">
        A result is only a possible customer, not a confirmed buyer. The search does not collect private phone numbers or send messages. People share their number by registering on the FTH website and choosing to be contacted.
      </p>
    </section>
  );
}
