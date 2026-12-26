"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabaseClient";

type Channel = "public_social" | "whatsapp" | "email";
type Purpose = "first_touch" | "reply" | "follow_up";
type DraftStatus = "draft" | "approved" | "rejected" | "sent_manually";
type Lead = {
  id: string;
  full_name: string;
  social_handle: string | null;
  source: string;
  source_url: string | null;
  product_interest: string;
  status: string;
  phone: string | null;
  email: string | null;
  whatsapp_opt_in: boolean;
  email_opt_in: boolean;
  consent_note: string | null;
  first_contacted_at: string | null;
};
type MessageDraft = {
  id: string;
  lead_id: string;
  channel: Channel;
  purpose: Purpose;
  product_recommendation: string;
  qualification_score: number;
  qualification_reason: string;
  draft_text: string;
  status: DraftStatus;
  created_at: string;
  approved_at: string | null;
  sent_at: string | null;
};

const CHANNEL_LABELS: Record<Channel, string> = {
  public_social: "Public social reply",
  whatsapp: "WhatsApp (opt-in only)",
  email: "Email (opt-in only)",
};
const PURPOSE_LABELS: Record<Purpose, string> = {
  first_touch: "First introduction",
  reply: "Reply to a public post / conversation",
  follow_up: "Follow-up to an existing conversation",
};
const PRODUCT_LABELS: Record<string, string> = {
  prop_firm: "Prop Firm",
  tradingview: "TradingView",
  both: "Both products",
  unknown: "Not enough evidence yet",
};

function isSocialLead(lead: Lead) {
  return Boolean(lead.source_url && ["x", "tiktok", "instagram", "facebook", "youtube"].includes(lead.source));
}
function allowedChannels(lead: Lead): Channel[] {
  const result: Channel[] = [];
  if (isSocialLead(lead)) result.push("public_social");
  if (lead.phone && lead.whatsapp_opt_in) result.push("whatsapp");
  if (lead.email && lead.email_opt_in) result.push("email");
  return result;
}
function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

export default function FthGrowthAiWorkbench() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [drafts, setDrafts] = useState<MessageDraft[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [channel, setChannel] = useState<Channel>("public_social");
  const [purpose, setPurpose] = useState<Purpose>("first_touch");
  const [postContext, setPostContext] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedLead = useMemo(
    () => leads.find((lead) => lead.id === selectedLeadId) ?? null,
    [leads, selectedLeadId],
  );
  const channels = useMemo(
    () => selectedLead ? allowedChannels(selectedLead) : [],
    [selectedLead],
  );
  const leadNames = useMemo(
    () => new Map(leads.map((lead) => [lead.id, lead.full_name])),
    [leads],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    const [leadResult, draftResult] = await Promise.all([
      supabase.from("fth_leads")
        .select("id, full_name, social_handle, source, source_url, product_interest, status, phone, email, whatsapp_opt_in, email_opt_in, consent_note, first_contacted_at")
        .order("created_at", { ascending: false }).limit(300),
      supabase.from("fth_lead_message_drafts")
        .select("*").order("created_at", { ascending: false }).limit(40),
    ]);
    const loadError = leadResult.error || draftResult.error;
    if (loadError) {
      setError(loadError.message.includes("fth_lead_message_drafts")
        ? "The AI draft queue database is not installed yet. Run the new FTH Growth AI migration in Supabase, then refresh."
        : loadError.message);
      setLoading(false);
      return;
    }
    const nextLeads = (leadResult.data ?? []) as Lead[];
    setLeads(nextLeads);
    setDrafts((draftResult.data ?? []) as MessageDraft[]);
    setSelectedLeadId((current) => current && nextLeads.some((lead) => lead.id === current)
      ? current : nextLeads[0]?.id ?? "");
    setLoading(false);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => {
    if (channels.length && !channels.includes(channel)) setChannel(channels[0]);
  }, [channels, channel]);

  async function generateDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLead) {
      setError("Add a prospect before generating a message.");
      return;
    }
    if (!channels.includes(channel)) {
      setError("This prospect does not have the required public source or recorded opt-in for that channel.");
      return;
    }
    if ((channel === "public_social" || purpose === "reply" || purpose === "follow_up") && !postContext.trim()) {
      setError("Add the public post or conversation context so the AI can write a relevant, appropriate draft.");
      return;
    }

    setGenerating(true);
    setError("");
    setNotice("");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setError("Your admin session has expired. Sign in again and retry.");
      setGenerating(false);
      return;
    }

    const response = await fetch("/api/admin/growth-ai/draft", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        leadId: selectedLead.id,
        channel,
        purpose,
        postContext: postContext.trim(),
      }),
    });
    const result = await response.json().catch(() => ({})) as {
      draft?: MessageDraft;
      error?: string;
      model?: string;
    };
    if (!response.ok || !result.draft) {
      setError(result.error || "Could not generate the draft.");
      setGenerating(false);
      return;
    }
    setNotice(`Draft created with ${result.model || "the configured AI model"}. It is waiting for your review; nothing was sent.`);
    setPostContext("");
    await loadData();
    setGenerating(false);
  }

  async function saveDraftText(draft: MessageDraft) {
    if (draft.status !== "draft" || !draft.draft_text.trim()) return;
    setBusyDraftId(draft.id);
    setError("");
    const { data, error: updateError } = await supabase.from("fth_lead_message_drafts")
      .update({ draft_text: draft.draft_text.trim(), updated_at: new Date().toISOString() })
      .eq("id", draft.id).eq("status", "draft").select("id").maybeSingle();
    if (updateError || !data) {
      setError(updateError?.message || "This draft is no longer editable. Refresh and try again.");
    } else {
      setNotice("Your edits have been saved. Review the wording before approving.");
    }
    setBusyDraftId(null);
    await loadData();
  }

  async function changeDraftStatus(draft: MessageDraft, status: "approved" | "rejected") {
    if (draft.status !== "draft") return;
    setBusyDraftId(draft.id);
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const patch = status === "approved"
      ? { status, approved_by: authData.user?.id ?? null, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() }
      : { status, updated_at: new Date().toISOString() };
    const { data: updatedDraft, error: updateError } = await supabase.from("fth_lead_message_drafts")
      .update(patch).eq("id", draft.id).eq("status", "draft").select("id").maybeSingle();
    if (updateError || !updatedDraft) {
      setError(updateError?.message || "This draft has already changed. Refresh and review its current status.");
      setBusyDraftId(null);
      return;
    }
    await supabase.from("fth_lead_activities").insert({
      lead_id: draft.lead_id,
      activity_type: "note",
      channel: "manual",
      details: status === "approved"
        ? `AI message draft approved by an FTH admin for ${draft.channel}. It was not sent by the system.`
        : `AI message draft rejected by an FTH admin for ${draft.channel}.`,
      created_by: authData.user?.id ?? null,
    });
    setNotice(status === "approved" ? "Draft approved. Copy it and send it manually when ready." : "Draft rejected.");
    setBusyDraftId(null);
    await loadData();
  }

  async function markAsSent(draft: MessageDraft) {
    if (draft.status !== "approved") return;
    const lead = leads.find((item) => item.id === draft.lead_id);
    if (!lead || !allowedChannels(lead).includes(draft.channel)) {
      setError("The contact route is no longer permitted. Check the prospect's source or opt-in before sending.");
      return;
    }
    const confirmed = window.confirm("Have you personally sent this exact message through the selected channel? Only confirm after it has actually been sent.");
    if (!confirmed) return;

    setBusyDraftId(draft.id);
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    const { data: markedDraft, error: updateError } = await supabase.from("fth_lead_message_drafts")
      .update({ status: "sent_manually", sent_by: authData.user?.id ?? null, sent_at: now, updated_at: now })
      .eq("id", draft.id).eq("status", "approved").select("id").maybeSingle();
    if (updateError || !markedDraft) {
      setError(updateError?.message || "This draft is no longer approved. Refresh and check its status.");
      setBusyDraftId(null);
      return;
    }

    const nextStatus = lead.status === "new" || lead.status === "qualified" ? "contacted" : lead.status;
    const { error: leadError } = await supabase.from("fth_leads").update({
      status: nextStatus,
      first_contacted_at: lead.first_contacted_at ?? now,
      last_contacted_at: now,
      last_contact_channel: draft.channel,
      updated_at: now,
    }).eq("id", lead.id);
    const { error: activityError } = await supabase.from("fth_lead_activities").insert({
      lead_id: lead.id,
      activity_type: "contacted",
      channel: draft.channel,
      details: `AI-assisted message was manually sent and confirmed by an FTH admin. Draft ID: ${draft.id}`,
      created_by: authData.user?.id ?? null,
    });
    if (leadError || activityError) {
      setError(leadError?.message || activityError?.message || "Message status saved, but the activity log needs checking.");
    } else {
      setNotice("Manual send recorded. The system did not send the message; you confirmed that you sent it.");
    }
    setBusyDraftId(null);
    await loadData();
  }

  async function copyDraft(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Message copied. Paste it into the selected platform yourself.");
    } catch {
      setError("Clipboard access was blocked by your browser. Select the message text and copy it manually.");
    }
  }

  const pendingCount = drafts.filter((draft) => draft.status === "draft").length;
  const approvedCount = drafts.filter((draft) => draft.status === "approved").length;
  const sentCount = drafts.filter((draft) => draft.status === "sent_manually").length;

  return (
    <section className="space-y-5 rounded-3xl border border-sky-500/25 bg-slate-950/70 p-5 sm:p-7">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-3xl">
          <p className="text-xs font-black uppercase tracking-[.18em] text-sky-300">Hybrid mode · human approval required</p>
          <h3 className="mt-2 text-2xl font-black text-white">FTH Growth AI Workbench</h3>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            Add public post context, ask AI to assess the prospect and prepare a message, then review and approve it.
            You remain in control of every message.
          </p>
        </div>
        <button type="button" onClick={() => void loadData()} disabled={loading}
          className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-bold text-slate-200 hover:border-slate-500 disabled:opacity-50">
          {loading ? "Refreshing..." : "Refresh workbench"}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Awaiting review</p>
          <p className="mt-2 text-2xl font-black text-amber-300">{pendingCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Approved to send</p>
          <p className="mt-2 text-2xl font-black text-sky-300">{approvedCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Manually sent</p>
          <p className="mt-2 text-2xl font-black text-emerald-300">{sentCount}</p>
        </div>
      </div>

      <form onSubmit={generateDraft} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
        <div className="mb-4">
          <h4 className="text-lg font-extrabold text-white">1. Qualify a prospect and draft a message</h4>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            AI uses the public handle, source, stated interest and context you provide. It does not read private inboxes or collect contact details.
          </p>
        </div>
        {leads.length === 0 ? (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
            Add a prospect in the Lead Centre first. Include a public post URL for public replies, or record genuine opt-in before choosing WhatsApp or email.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-300">
              Prospect
              <select value={selectedLeadId} onChange={(event) => setSelectedLeadId(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white">
                {leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.full_name} · {lead.source.toUpperCase()}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-300">
              Message channel
              <select value={channel} onChange={(event) => setChannel(event.target.value as Channel)} disabled={!channels.length}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white disabled:opacity-50">
                {channels.length
                  ? channels.map((item) => <option key={item} value={item}>{CHANNEL_LABELS[item]}</option>)
                  : <option value="public_social">No permitted channel yet</option>}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-300 md:col-span-2">
              Message purpose
              <select value={purpose} onChange={(event) => setPurpose(event.target.value as Purpose)}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white">
                {Object.entries(PURPOSE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-300 md:col-span-2">
              Public post or conversation context
              <textarea value={postContext} onChange={(event) => setPostContext(event.target.value)}
                rows={4} maxLength={3000}
                placeholder="Paste the public post text or summarize the conversation. Do not paste passwords, private account details or sensitive personal information."
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white placeholder:text-slate-500" />
            </label>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={generating || loading || !selectedLead || !channels.length}
            className="rounded-xl bg-sky-400 px-5 py-3 text-sm font-black text-slate-950 hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-50">
            {generating ? "Generating..." : "Generate AI assessment + draft"}
          </button>
          <span className="text-xs text-slate-500">Generation creates a draft only. It never sends or posts it.</span>
        </div>
      </form>

      {notice && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-lg font-extrabold text-white">2. Review and approve message drafts</h4>
          <span className="text-xs text-slate-500">Latest 40 drafts</span>
        </div>
        {drafts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 p-5 text-sm text-slate-400">
            No AI message drafts yet. Choose a prospect above and generate your first draft.
          </div>
        ) : drafts.map((draft) => (
          <article key={draft.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-extrabold text-white">{leadNames.get(draft.lead_id) || "Prospect"}</p>
                <p className="mt-1 text-xs text-slate-400">{CHANNEL_LABELS[draft.channel]} · {PURPOSE_LABELS[draft.purpose]} · {formatDate(draft.created_at)}</p>
              </div>
              <span className={`rounded-full border px-3 py-1 text-xs font-bold ${
                draft.status === "sent_manually" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" :
                draft.status === "approved" ? "border-sky-500/30 bg-sky-500/10 text-sky-200" :
                draft.status === "rejected" ? "border-rose-500/30 bg-rose-500/10 text-rose-200" :
                "border-amber-500/30 bg-amber-500/10 text-amber-100"
              }`}>{draft.status === "sent_manually" ? "Sent manually" : draft.status.replace("_", " ")}</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Qualification score</p>
                <p className="mt-1 text-xl font-black text-sky-300">{draft.qualification_score}/100</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">{draft.qualification_reason}</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Recommended product</p>
                <p className="mt-1 text-lg font-bold text-white">{PRODUCT_LABELS[draft.product_recommendation] || "Not yet known"}</p>
                <p className="mt-1 text-xs text-slate-400">Recommendation is AI-assisted; verify the prospect's actual needs.</p>
              </div>
            </div>
            <label className="mt-4 block text-sm font-semibold text-slate-300">
              Message draft
              <textarea readOnly={draft.status !== "draft"} value={draft.draft_text} rows={3}
                onChange={(event) => setDrafts((current) => current.map((item) => item.id === draft.id ? { ...item, draft_text: event.target.value } : item))}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-sm font-normal leading-6 text-white read-only:opacity-80" />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              {draft.status === "draft" && <button type="button" onClick={() => void saveDraftText(draft)} disabled={busyDraftId === draft.id || !draft.draft_text.trim()}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:opacity-50">
                Save edits
              </button>}
              <button type="button" onClick={() => void copyDraft(draft.draft_text)} disabled={draft.status === "draft" || draft.status === "rejected"}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-40">
                Copy approved message
              </button>
              {draft.status === "draft" && <>
                <button type="button" onClick={() => void changeDraftStatus(draft, "approved")} disabled={busyDraftId === draft.id}
                  className="rounded-xl bg-sky-400 px-3 py-2 text-xs font-black text-slate-950 disabled:opacity-50">
                  Approve draft
                </button>
                <button type="button" onClick={() => void changeDraftStatus(draft, "rejected")} disabled={busyDraftId === draft.id}
                  className="rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-200 disabled:opacity-50">
                  Reject
                </button>
              </>}
              {draft.status === "approved" && <>
                <button type="button" onClick={() => void markAsSent(draft)} disabled={busyDraftId === draft.id}
                  className="rounded-xl bg-emerald-400 px-3 py-2 text-xs font-black text-slate-950 disabled:opacity-50">
                  I sent this manually
                </button>
                <span className="self-center text-xs text-slate-500">Only use after you have actually sent it.</span>
              </>}
              {draft.status === "sent_manually" && <span className="self-center text-xs text-emerald-300">Confirmed sent: {formatDate(draft.sent_at)}</span>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
