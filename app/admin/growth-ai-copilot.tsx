"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type LeadOption = {
  id: string;
  full_name: string;
  source: string;
  source_url: string | null;
  product_interest: string;
  status: string;
  phone: string | null;
  email: string | null;
  whatsapp_opt_in: boolean;
  email_opt_in: boolean;
};

type OutreachChannel = "public_social" | "whatsapp" | "email";

type Props = {
  leads: LeadOption[];
  onOutreachLogged: (leadId: string, channel: OutreachChannel) => Promise<void>;
};

const CHANNEL_LABELS: Record<OutreachChannel, string> = {
  public_social: "Public social reply",
  whatsapp: "WhatsApp (permission required)",
  email: "Email (permission required)",
};

function availableChannels(lead: LeadOption): OutreachChannel[] {
  const channels: OutreachChannel[] = [];
  if (lead.source_url && ["x", "tiktok", "instagram", "facebook", "youtube"].includes(lead.source)) {
    channels.push("public_social");
  }
  if (lead.phone && lead.whatsapp_opt_in) channels.push("whatsapp");
  if (lead.email && lead.email_opt_in) channels.push("email");
  return channels;
}

export default function FthGrowthAICopilot({ leads, onOutreachLogged }: Props) {
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [channel, setChannel] = useState<OutreachChannel>("public_social");
  const [context, setContext] = useState("");
  const [offerDetails, setOfferDetails] = useState("");
  const [draft, setDraft] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [logging, setLogging] = useState(false);

  const selectedLead = useMemo(
    () => leads.find((lead) => lead.id === selectedLeadId) ?? null,
    [leads, selectedLeadId]
  );
  const channels = useMemo(
    () => (selectedLead ? availableChannels(selectedLead) : []),
    [selectedLead]
  );

  useEffect(() => {
    if (!leads.some((lead) => lead.id === selectedLeadId)) {
      setSelectedLeadId(leads[0]?.id ?? "");
    }
  }, [leads, selectedLeadId]);

  useEffect(() => {
    if (channels.length && !channels.includes(channel)) setChannel(channels[0]);
  }, [channels, channel]);

  async function generateDraft() {
    if (!selectedLead || !channels.includes(channel)) {
      setError("Select a prospect with a permitted contact route before generating a message.");
      return;
    }

    setGenerating(true);
    setError("");
    setNotice("");
    setDraft("");

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        throw new Error("Your session has expired. Sign in again and retry.");
      }

      const response = await fetch("/api/admin/growth-ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          leadId: selectedLead.id,
          channel,
          context: context.trim(),
          offerDetails: offerDetails.trim(),
        }),
      });

      const payload = await response.json().catch(() => null) as
        | { draft?: string; error?: string }
        | null;

      if (!response.ok || !payload?.draft) {
        throw new Error(payload?.error || "Growth AI could not create a draft.");
      }

      setDraft(payload.draft);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to generate a draft.");
    } finally {
      setGenerating(false);
    }
  }

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
      setNotice("Draft copied. Review it before sending.");
    } catch {
      setError("Clipboard access was unavailable. Select the draft text and copy it manually.");
    }
  }

  async function logAsSent() {
    if (!selectedLead || !draft.trim()) return;
    setLogging(true);
    setError("");
    setNotice("");
    try {
      await onOutreachLogged(selectedLead.id, channel);
      setNotice("Log attempt completed. Check the Lead Centre activity list to confirm; Growth AI did not send the message.");
    } finally {
      setLogging(false);
    }
  }

  return (
    <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-3xl">
          <p className="text-xs font-black uppercase tracking-[.18em] text-lime-300">Hybrid assistant · Human approval required</p>
          <h3 className="mt-2 text-2xl font-black text-white">Growth AI Follow-up Copilot</h3>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            Choose a prospect and a permitted channel. AI prepares the next step and message; your team reviews, edits and sends it.
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
          No automatic sending
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <label className="block text-sm font-semibold text-slate-300">
          Prospect
          <select
            value={selectedLeadId}
            onChange={(event) => {
              setSelectedLeadId(event.target.value);
              setDraft("");
              setError("");
              setNotice("");
            }}
            disabled={!leads.length}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white disabled:opacity-50"
          >
            {!leads.length && <option value="">No prospects added yet</option>}
            {leads.map((lead) => (
              <option key={lead.id} value={lead.id}>
                {lead.full_name} · {lead.product_interest.replaceAll("_", " ")} · {lead.status.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-sm font-semibold text-slate-300">
          Approved contact route
          <select
            value={channel}
            onChange={(event) => {
              setChannel(event.target.value as OutreachChannel);
              setDraft("");
              setError("");
              setNotice("");
            }}
            disabled={!channels.length}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white disabled:opacity-50"
          >
            {channels.map((availableChannel) => (
              <option key={availableChannel} value={availableChannel}>{CHANNEL_LABELS[availableChannel]}</option>
            ))}
          </select>
        </label>

        <label className="block text-sm font-semibold text-slate-300 lg:col-span-2">
          Conversation context <span className="font-normal text-slate-500">(optional — do not enter contact details or sensitive information)</span>
          <textarea
            value={context}
            onChange={(event) => setContext(event.target.value.slice(0, 1200))}
            rows={3}
            placeholder="Example: They asked how to get a $10k two-phase challenge and wanted to know the payment options."
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white placeholder:text-slate-600"
          />
        </label>

        <label className="block text-sm font-semibold text-slate-300 lg:col-span-2">
          Confirmed offer details <span className="font-normal text-slate-500">(optional — enter only verified prices or terms)</span>
          <input
            value={offerDetails}
            onChange={(event) => setOfferDetails(event.target.value.slice(0, 600))}
            placeholder="Example: 10K two-phase challenge, current price ₦[confirmed price], payment options [confirmed terms]."
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white placeholder:text-slate-600"
          />
        </label>
      </div>

      {!channels.length && selectedLead && (
        <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
          No permitted route is recorded for this prospect. Ask them to opt in through an FTH form before WhatsApp or email marketing, or add a public social post link for a public reply.
        </div>
      )}

      {error && <div role="alert" className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
      {notice && <div role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void generateDraft()}
          disabled={generating || !selectedLead || !channels.includes(channel)}
          className="rounded-xl bg-lime-400 px-5 py-3 text-sm font-black text-slate-950 hover:bg-lime-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {generating ? "Preparing message..." : "Generate AI follow-up"}
        </button>
        <span className="self-center text-xs text-slate-500">Contact details are checked on the server and are not sent to the AI model.</span>
      </div>

      {draft && (
        <div className="mt-5 rounded-2xl border border-slate-700 bg-slate-950 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-lime-300">Editable AI draft</p>
              <p className="mt-1 text-xs text-slate-500">Review every claim and replace any placeholder before sending.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void copyDraft()} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-slate-500">Copy draft</button>
              <button type="button" onClick={() => setDraft("")} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-300 hover:border-slate-500">Discard</button>
            </div>
          </div>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={12}
            className="mt-4 w-full resize-y rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm leading-6 text-slate-100"
            aria-label="Editable AI outreach draft"
          />
          <button
            type="button"
            onClick={() => void logAsSent()}
            disabled={logging || !draft.trim()}
            className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200 hover:bg-emerald-500/15 disabled:opacity-50"
          >
            {logging ? "Logging activity..." : "I sent this — log outreach"}
          </button>
          <p className="mt-2 text-xs leading-5 text-slate-500">Use this only after you have actually sent the message yourself. This button records the activity; it does not send anything.</p>
        </div>
      )}
    </section>
  );
}
