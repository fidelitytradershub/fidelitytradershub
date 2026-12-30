"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabaseClient";
import FthGrowthAiSimple from "./growth-ai-simple";

type LeadSource = "x" | "tiktok" | "instagram" | "facebook" | "youtube" | "whatsapp" | "website" | "referral" | "other";
type ProductInterest = "prop_firm" | "tradingview" | "both" | "unknown";
type LeadStatus = "new" | "qualified" | "contacted" | "replied" | "registered" | "whatsapp_joined" | "customer" | "not_interested";
type ActivityType = "discovered" | "qualified" | "contacted" | "public_engagement" | "replied" | "registered" | "journal_claimed" | "whatsapp_joined" | "purchased" | "note";
type OutreachChannel = "public_social" | "whatsapp" | "email";

type Lead = {
  id: string;
  full_name: string;
  social_handle: string | null;
  email: string | null;
  phone: string | null;
  source: LeadSource;
  source_url: string | null;
  product_interest: ProductInterest;
  status: LeadStatus;
  whatsapp_opt_in: boolean;
  email_opt_in: boolean;
  consent_note: string | null;
  notes: string | null;
  first_contacted_at: string | null;
  last_contacted_at: string | null;
  last_contact_channel: string | null;
  created_at: string;
  updated_at: string;
};

type MessageDraft = {
  id: string;
  lead_id: string;
  draft_text: string;
  status: string;
  created_at: string;
};

type Activity = {
  id: string;
  lead_id: string;
  activity_type: ActivityType;
  channel: string | null;
  details: string | null;
  created_at: string;
};

type FormState = {
  full_name: string;
  social_handle: string;
  email: string;
  phone: string;
  source: LeadSource;
  source_url: string;
  product_interest: ProductInterest;
  notes: string;
  whatsapp_opt_in: boolean;
  email_opt_in: boolean;
  consent_note: string;
};

const INITIAL_FORM: FormState = {
  full_name: "",
  social_handle: "",
  email: "",
  phone: "",
  source: "x",
  source_url: "",
  product_interest: "prop_firm",
  notes: "",
  whatsapp_opt_in: false,
  email_opt_in: false,
  consent_note: "",
};

const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  qualified: "Qualified",
  contacted: "Contacted",
  replied: "Replied",
  registered: "Registered",
  whatsapp_joined: "Joined WhatsApp",
  customer: "Customer",
  not_interested: "Not interested",
};

const SOURCE_LABELS: Record<LeadSource, string> = {
  x: "X",
  tiktok: "TikTok",
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  whatsapp: "WhatsApp",
  website: "Website",
  referral: "Referral",
  other: "Other",
};

const INTEREST_LABELS: Record<ProductInterest, string> = {
  prop_firm: "Prop Firm",
  tradingview: "TradingView",
  both: "Both products",
  unknown: "Not yet known",
};

const ACTIVITY_LABELS: Record<ActivityType, string> = {
  discovered: "Prospect added",
  qualified: "Marked qualified",
  contacted: "Outreach logged",
  public_engagement: "Public engagement logged",
  replied: "Reply received",
  registered: "Website registration",
  journal_claimed: "Free journal claimed",
  whatsapp_joined: "Joined WhatsApp",
  purchased: "Purchase recorded",
  note: "Note added",
};

function isMissingLeadTables(message: string, code?: string) {
  return code === "42P01" || code === "PGRST205" || /fth_leads|fth_lead_activities/i.test(message) && /does not exist|could not find|schema cache/i.test(message);
}

function isSafeHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function csvCell(value: unknown) {
  const raw = value == null ? "" : String(value);
  const text = /^[\s]*[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + text.replace(/"/g, '""') + '"';
}

function availableOutreachChannels(lead: Lead): OutreachChannel[] {
  const channels: OutreachChannel[] = [];
  if (lead.source_url && ["x", "tiktok", "instagram", "facebook", "youtube"].includes(lead.source)) channels.push("public_social");
  if (lead.phone && lead.whatsapp_opt_in) channels.push("whatsapp");
  if (lead.email && lead.email_opt_in) channels.push("email");
  return channels;
}

function statusClass(status: LeadStatus) {
  if (status === "customer" || status === "registered" || status === "whatsapp_joined") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  if (status === "contacted" || status === "replied" || status === "qualified") return "border-blue-500/30 bg-blue-500/10 text-blue-300";
  if (status === "not_interested") return "border-rose-500/30 bg-rose-500/10 text-rose-300";
  return "border-slate-700 bg-slate-800 text-slate-300";
}

export default function FthLeadCentre() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [draftsByLead, setDraftsByLead] = useState<Record<string, MessageDraft>>({});
  const [copiedLeadId, setCopiedLeadId] = useState<string | null>(null);
  const [counts, setCounts] = useState({
    discovered: 0,
    qualified: 0,
    contacted: 0,
    replies: 0,
    registered: 0,
    journalClaims: 0,
    whatsappJoins: 0,
    purchases: 0,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loggingLeadId, setLoggingLeadId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [databaseReady, setDatabaseReady] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [interestFilter, setInterestFilter] = useState("all");
  const [selectedOutreachChannels, setSelectedOutreachChannels] = useState<Record<string, OutreachChannel>>({});

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError("");

    const [
      leadsResult,
      activitiesResult,
      discoveredResult,
      qualifiedResult,
      contactedResult,
      repliesResult,
      registeredResult,
      journalResult,
      whatsappResult,
      purchasesResult,
      draftsResult,
    ] = await Promise.all([
      supabase.from("fth_leads").select("*").order("created_at", { ascending: false }).limit(300),
      supabase.from("fth_lead_activities").select("*").order("created_at", { ascending: false }).limit(30),
      supabase.from("fth_lead_activities").select("id", { count: "exact", head: true }).eq("activity_type", "discovered"),
      supabase.from("fth_leads").select("id", { count: "exact", head: true }).eq("status", "qualified"),
      supabase.from("fth_leads").select("id", { count: "exact", head: true }).not("first_contacted_at", "is", null),
      supabase.from("fth_lead_activities").select("id", { count: "exact", head: true }).eq("activity_type", "replied"),
      supabase.from("fth_lead_activities").select("id", { count: "exact", head: true }).eq("activity_type", "registered"),
      supabase.from("fth_lead_activities").select("id", { count: "exact", head: true }).eq("activity_type", "journal_claimed"),
      supabase.from("fth_lead_activities").select("id", { count: "exact", head: true }).eq("activity_type", "whatsapp_joined"),
      supabase.from("fth_lead_activities").select("id", { count: "exact", head: true }).eq("activity_type", "purchased"),
      supabase.from("fth_lead_message_drafts").select("id, lead_id, draft_text, status, created_at").order("created_at", { ascending: false }).limit(300),
    ]);

    const firstError = [
      leadsResult.error, activitiesResult.error, discoveredResult.error,
      qualifiedResult.error, contactedResult.error, repliesResult.error,
      registeredResult.error, journalResult.error, whatsappResult.error,
      purchasesResult.error,
    ].find(Boolean);

    if (firstError) {
      const message = firstError.message || "Unable to load the Lead Centre.";
      setDatabaseReady(!isMissingLeadTables(message, firstError.code));
      setError(message);
      setLoading(false);
      return;
    }

    setDatabaseReady(true);
    const latestDrafts: Record<string, MessageDraft> = {};
    for (const draft of (draftsResult.data ?? []) as MessageDraft[]) {
      if (!latestDrafts[draft.lead_id]) latestDrafts[draft.lead_id] = draft;
    }
    setDraftsByLead(latestDrafts);
    setLeads((leadsResult.data ?? []) as Lead[]);
    setActivities((activitiesResult.data ?? []) as Activity[]);
    setCounts({
      discovered: discoveredResult.count ?? 0,
      qualified: qualifiedResult.count ?? 0,
      contacted: contactedResult.count ?? 0,
      replies: repliesResult.count ?? 0,
      registered: registeredResult.count ?? 0,
      journalClaims: journalResult.count ?? 0,
      whatsappJoins: whatsappResult.count ?? 0,
      purchases: purchasesResult.count ?? 0,
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const filteredLeads = useMemo(() => {
    const query = search.trim().toLowerCase();
    return leads.filter((lead) => {
      const matchesQuery = !query || [
        lead.full_name, lead.social_handle, lead.email, lead.phone, lead.source_url, lead.notes,
      ].some((value) => String(value ?? "").toLowerCase().includes(query));
      const matchesSource = sourceFilter === "all" || lead.source === sourceFilter;
      const matchesStatus = statusFilter === "all" || lead.status === statusFilter;
      const matchesInterest = interestFilter === "all" || lead.product_interest === interestFilter;
      return matchesQuery && matchesSource && matchesStatus && matchesInterest;
    });
  }, [leads, search, sourceFilter, statusFilter, interestFilter]);

  const leadNameById = useMemo(
    () => new Map(leads.map((lead) => [lead.id, lead.full_name])),
    [leads]
  );

  async function copyDraft(lead: Lead) {
    const draft = draftsByLead[lead.id];
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft.draft_text);
      setCopiedLeadId(lead.id);
      setNotice(`Message for ${lead.full_name} copied. Paste it on ${SOURCE_LABELS[lead.source]}, then log completed outreach.`);
    } catch {
      setError("Copy failed in this browser. Select the message text and copy it manually.");
    }
  }

  async function addLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.full_name.trim()) {
      setError("Enter the prospect's name or public handle.");
      return;
    }
    if (form.source_url.trim() && !isSafeHttpUrl(form.source_url.trim())) {
      setError("Use a valid public http:// or https:// source URL.");
      return;
    }
    if (form.whatsapp_opt_in && !form.phone.trim()) {
      setError("Add a WhatsApp number before recording WhatsApp permission.");
      return;
    }
    if (form.email_opt_in && !form.email.trim()) {
      setError("Add an email address before recording email permission.");
      return;
    }
    if ((form.whatsapp_opt_in || form.email_opt_in) && !form.consent_note.trim()) {
      setError("Record how and when the person gave permission to receive messages.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const payload = {
      full_name: form.full_name.trim(),
      social_handle: form.social_handle.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      source: form.source,
      source_url: form.source_url.trim() || null,
      product_interest: form.product_interest,
      status: "new" as LeadStatus,
      notes: form.notes.trim() || null,
      whatsapp_opt_in: form.whatsapp_opt_in,
      email_opt_in: form.email_opt_in,
      consent_note: form.consent_note.trim() || null,
      consent_recorded_at: form.whatsapp_opt_in || form.email_opt_in ? new Date().toISOString() : null,
      created_by: authData.user?.id ?? null,
    };

    const { data, error: insertError } = await supabase
      .from("fth_leads")
      .insert(payload)
      .select("*")
      .single();

    if (insertError || !data) {
      setError(insertError?.message ?? "Could not save this prospect.");
      setSaving(false);
      return;
    }

    await supabase.from("fth_lead_activities").insert({
      lead_id: data.id,
      activity_type: "discovered",
      channel: form.source,
      details: "Prospect added to the FTH Lead Centre.",
      created_by: authData.user?.id ?? null,
    });

    setForm(INITIAL_FORM);
    setShowForm(false);
    setNotice("Prospect added to the Lead Centre.");
    setSaving(false);
    await loadWorkspace();
  }

  async function updateStatus(lead: Lead, nextStatus: LeadStatus) {
    if (lead.status === nextStatus) return;
    if (nextStatus === "contacted") {
      const permittedContact = Boolean((lead.phone && lead.whatsapp_opt_in) || (lead.email && lead.email_opt_in));
      const publicSocialSource = Boolean(lead.source_url && ["x", "tiktok", "instagram", "facebook", "youtube"].includes(lead.source));
      if (!permittedContact && !publicSocialSource) {
        setError("Record contact permission or a public post link before marking this person as contacted.");
        return;
      }
    }
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const { error: updateError } = await supabase
      .from("fth_leads")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", lead.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    const matchingActivity: Partial<Record<LeadStatus, ActivityType>> = {
      qualified: "qualified",
      contacted: "contacted",
      replied: "replied",
      registered: "registered",
      whatsapp_joined: "whatsapp_joined",
      customer: "purchased",
    };
    const activityType = matchingActivity[nextStatus];
    if (activityType) {
      await supabase.from("fth_lead_activities").insert({
        lead_id: lead.id,
        activity_type: activityType,
        channel: "manual",
        details: `Lead status changed to ${STATUS_LABELS[nextStatus]}.`,
        created_by: authData.user?.id ?? null,
      });
    }
    if (nextStatus === "contacted") {
      const now = new Date().toISOString();
      await supabase.from("fth_leads").update({
        first_contacted_at: lead.first_contacted_at ?? now,
        last_contacted_at: now,
        last_contact_channel: "manual",
        updated_at: now,
      }).eq("id", lead.id);
    }
    setNotice(`Updated ${lead.full_name} to ${STATUS_LABELS[nextStatus]}.`);
    await loadWorkspace();
  }

  async function revokeMarketingPermission(lead: Lead) {
    const hasPermission = lead.whatsapp_opt_in || lead.email_opt_in;
    if (!hasPermission) return;
    const confirmed = window.confirm(`Disable all WhatsApp and email marketing permission for ${lead.full_name}?`);
    if (!confirmed) return;

    setLoggingLeadId(lead.id);
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const { error: updateError } = await supabase
      .from("fth_leads")
      .update({
        whatsapp_opt_in: false,
        email_opt_in: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id);

    if (updateError) {
      setError(updateError.message);
      setLoggingLeadId(null);
      return;
    }

    const { error: activityError } = await supabase.from("fth_lead_activities").insert({
      lead_id: lead.id,
      activity_type: "note",
      channel: "manual",
      details: "All direct marketing permissions disabled after permission withdrawal or admin request. Previous consent record retained for audit.",
      created_by: authData.user?.id ?? null,
    });
    if (activityError) setError(activityError.message);
    else setNotice(`WhatsApp and email marketing permissions disabled for ${lead.full_name}.`);
    setLoggingLeadId(null);
    await loadWorkspace();
  }

  async function logOutreach(lead: Lead, channel: OutreachChannel) {
    const availableChannels = availableOutreachChannels(lead);
    if (!availableChannels.includes(channel)) {
      setError("This contact route is not available. Confirm the person's permission before using WhatsApp or email.");
      return;
    }
    const activityType: ActivityType = channel === "public_social" ? "public_engagement" : "contacted";
    const message = channel === "public_social"
      ? "Public social engagement manually completed by an FTH team member."
      : `Permitted ${channel} outreach manually completed by an FTH team member.`;

    setLoggingLeadId(lead.id);
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("fth_leads")
      .update({
        status: lead.status === "new" || lead.status === "qualified" ? "contacted" : lead.status,
        first_contacted_at: lead.first_contacted_at ?? now,
        last_contacted_at: now,
        last_contact_channel: channel,
        updated_at: now,
      })
      .eq("id", lead.id);

    if (updateError) {
      setError(updateError.message);
      setLoggingLeadId(null);
      return;
    }

    const { error: activityError } = await supabase.from("fth_lead_activities").insert({
      lead_id: lead.id,
      activity_type: activityType,
      channel,
      details: message,
      created_by: authData.user?.id ?? null,
    });
    if (activityError) setError(activityError.message);
    else setNotice(`Outreach logged for ${lead.full_name}. This records your action; it does not send a message.`);
    setLoggingLeadId(null);
    await loadWorkspace();
  }

  async function addActivity(lead: Lead, type: ActivityType) {
    setLoggingLeadId(lead.id);
    setError("");
    setNotice("");
    const { data: authData } = await supabase.auth.getUser();
    const channel = type === "whatsapp_joined" ? "whatsapp" : type === "journal_claimed" ? "website" : "manual";
    const details = type === "registered"
      ? "Website registration confirmed by an FTH team member."
      : type === "journal_claimed"
        ? "Free trading journal claim confirmed by an FTH team member."
        : type === "whatsapp_joined"
          ? "WhatsApp community membership confirmed by an FTH team member."
          : "Purchase confirmed by an FTH team member.";
    const { error: activityError } = await supabase.from("fth_lead_activities").insert({
      lead_id: lead.id,
      activity_type: type,
      channel,
      details,
      created_by: authData.user?.id ?? null,
    });
    if (activityError) {
      setError(activityError.message);
      setLoggingLeadId(null);
      return;
    }

    const statusForActivity: Partial<Record<ActivityType, LeadStatus>> = {
      registered: "registered",
      whatsapp_joined: "whatsapp_joined",
      purchased: "customer",
    };
    const newStatus = statusForActivity[type];
    if (newStatus) {
      await supabase.from("fth_leads").update({
        status: newStatus,
        updated_at: new Date().toISOString(),
      }).eq("id", lead.id);
    }

    setNotice(`${ACTIVITY_LABELS[type]} recorded for ${lead.full_name}.`);
    setLoggingLeadId(null);
    await loadWorkspace();
  }

  function exportCsv() {
    const header = [
      "Name", "Social handle", "Email", "Phone", "Source", "Source URL",
      "Product interest", "Status", "WhatsApp opt-in", "Email opt-in",
      "First contacted", "Last contacted", "Created at", "Notes",
    ];
    const rows = filteredLeads.map((lead) => [
      lead.full_name, lead.social_handle, lead.email, lead.phone,
      SOURCE_LABELS[lead.source], lead.source_url,
      INTEREST_LABELS[lead.product_interest], STATUS_LABELS[lead.status],
      lead.whatsapp_opt_in ? "Yes" : "No", lead.email_opt_in ? "Yes" : "No",
      lead.first_contacted_at, lead.last_contacted_at, lead.created_at, lead.notes,
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `fth-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const metrics = [
    { label: "Found", value: counts.discovered, helper: "Traders saved", tone: "text-white" },
    { label: "Contacted", value: counts.contacted, helper: "You messaged them", tone: "text-blue-300" },
    { label: "Registered", value: counts.registered, helper: "On fidelitytradershub.com", tone: "text-emerald-300" },
    { label: "Joined", value: counts.whatsappJoins, helper: "WhatsApp group", tone: "text-green-300" },
    { label: "Paid", value: counts.purchases, helper: "Bought a product", tone: "text-amber-300" },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-800 bg-slate-900 p-6 sm:p-8">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl">
            <p className="text-xs font-black uppercase tracking-[.18em] text-lime-300">Simple Growth AI</p>
            <h2 className="mt-2 text-3xl font-black sm:text-4xl">Get clients, simple</h2>
            <p className="mt-3 text-sm leading-6 text-slate-300">
              Find Nigerian forex traders, message them personally, get them registered, into the WhatsApp group, and buying FTH products.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void loadWorkspace()} disabled={loading} className="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-200 hover:border-slate-500 disabled:opacity-50">
              {loading ? "Refreshing..." : "Refresh"}
            </button>
            <button type="button" onClick={exportCsv} disabled={filteredLeads.length === 0} className="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-200 hover:border-slate-500 disabled:opacity-50">
              Export CSV
            </button>
            <button type="button" onClick={() => setShowForm((value) => !value)} className="rounded-xl bg-lime-400 px-4 py-3 text-sm font-black text-slate-950 hover:bg-lime-300">
              {showForm ? "Close form" : "+ Add person"}
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
        <strong>Simple rule:</strong> free public conversations first, no X credits, no scraped numbers. WhatsApp/email only with explicit consent. You approve and send every message yourself.
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{metric.label}</p>
            <p className={`mt-2 text-3xl font-black tabular-nums ${metric.tone}`}>{loading ? "…" : metric.value.toLocaleString("en-NG")}</p>
            <p className="mt-1 text-xs text-slate-500">{metric.helper}</p>
          </div>
        ))}
      </div>

      <FthGrowthAiSimple onAddPerson={() => setShowForm(true)} />

      {notice && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}

      {!databaseReady && (
        <div className="rounded-2xl border border-amber-500/30 bg-slate-900 p-5">
          <h3 className="font-black text-amber-200">Database setup required</h3>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            The Lead Centre tables are not available yet. Run the SQL migration
            <code className="mx-1 rounded bg-slate-950 px-2 py-1">supabase/migrations/20261226170000_fth_lead_centre.sql</code>
            in your Supabase SQL Editor, then refresh this page.
          </p>
        </div>
      )}


      {showForm && (
        <form onSubmit={addLead} className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
          <div className="mb-5">
            <p className="text-xs font-black uppercase tracking-wider text-lime-300">Lead register</p>
            <h3 className="mt-1 text-xl font-black">Add a prospect</h3>
            <p className="mt-1 text-sm text-slate-400">Add public-profile leads or people who have voluntarily shared their contact details with FTH.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="text-sm font-semibold text-slate-300">
              Name / public handle *
              <input required value={form.full_name} onChange={(event) => setForm((current) => ({ ...current, full_name: event.target.value }))} placeholder="Trader name or display name" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
            </label>
            <label className="text-sm font-semibold text-slate-300">
              Social handle
              <input value={form.social_handle} onChange={(event) => setForm((current) => ({ ...current, social_handle: event.target.value }))} placeholder="@username" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
            </label>
            <label className="text-sm font-semibold text-slate-300">
              Source
              <select value={form.source} onChange={(event) => setForm((current) => ({ ...current, source: event.target.value as LeadSource }))} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white">
                {Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-300">
              Product interest
              <select value={form.product_interest} onChange={(event) => setForm((current) => ({ ...current, product_interest: event.target.value as ProductInterest }))} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white">
                {Object.entries(INTEREST_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-300">
              Email address
              <input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} placeholder="name@example.com" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
            </label>
            <label className="text-sm font-semibold text-slate-300">
              WhatsApp number
              <input value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} placeholder="+234..." className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
            </label>
            <label className="text-sm font-semibold text-slate-300 md:col-span-2 xl:col-span-3">
              Public post / profile URL
              <input type="url" value={form.source_url} onChange={(event) => setForm((current) => ({ ...current, source_url: event.target.value }))} placeholder="https://x.com/... or https://www.tiktok.com/@..." className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
            </label>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
              <input type="checkbox" checked={form.whatsapp_opt_in} onChange={(event) => setForm((current) => ({ ...current, whatsapp_opt_in: event.target.checked }))} className="mt-1 h-4 w-4 accent-lime-400" />
              <span><strong className="block text-white">WhatsApp marketing permission confirmed</strong><span className="mt-1 block text-xs text-slate-400">Tick only if the person explicitly agreed to receive FTH WhatsApp messages.</span></span>
            </label>
            <label className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
              <input type="checkbox" checked={form.email_opt_in} onChange={(event) => setForm((current) => ({ ...current, email_opt_in: event.target.checked }))} className="mt-1 h-4 w-4 accent-lime-400" />
              <span><strong className="block text-white">Email marketing permission confirmed</strong><span className="mt-1 block text-xs text-slate-400">Tick only if the person explicitly agreed to receive FTH email updates.</span></span>
            </label>
          </div>
          {(form.whatsapp_opt_in || form.email_opt_in) && (
            <label className="mt-4 block text-sm font-semibold text-slate-300">
              Consent record / source *
              <input required value={form.consent_note} onChange={(event) => setForm((current) => ({ ...current, consent_note: event.target.value }))} placeholder="For example: checked WhatsApp opt-in on FTH registration form, 26 Dec 2026" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
            </label>
          )}
          <label className="mt-4 block text-sm font-semibold text-slate-300">
            Notes
            <textarea value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} rows={3} placeholder="What did the trader ask for? Any useful context?" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white" />
          </label>
          <div className="mt-5 flex flex-wrap gap-2">
            <button disabled={saving} type="submit" className="rounded-xl bg-lime-400 px-5 py-3 font-black text-slate-950 disabled:opacity-50">{saving ? "Saving..." : "Save prospect"}</button>
            <button type="button" onClick={() => { setShowForm(false); setForm(INITIAL_FORM); }} className="rounded-xl border border-slate-700 px-5 py-3 font-bold text-slate-300">Cancel</button>
          </div>
        </form>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
        <section className="min-w-0 rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-xl font-black">People we're following</h3>
              <p className="mt-1 text-sm text-slate-400">{filteredLeads.length} shown · latest 300 records loaded</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, handle, email..." className="min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                <option value="all">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                <option value="all">All sources</option>
                {Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={interestFilter} onChange={(event) => setInterestFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white">
                <option value="all">All products</option>
                {Object.entries(INTEREST_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            {loading && <p className="rounded-xl bg-slate-950 p-5 text-sm text-slate-400">Loading prospects...</p>}
            {!loading && filteredLeads.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center">
                <p className="font-bold text-white">No prospects yet</p>
                <p className="mt-1 text-sm text-slate-400">Use the free searches above, share the registration link, or add someone who contacted FTH directly.</p>
              </div>
            )}
            {filteredLeads.map((lead) => {
              const outreachChannels = availableOutreachChannels(lead);
              const selectedChannel = selectedOutreachChannels[lead.id] ?? outreachChannels[0] ?? "public_social";
              const busy = loggingLeadId === lead.id;
              return (
                <article key={lead.id} className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
                  <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_230px] lg:items-start">
                    <div className="min-w-0 max-w-full">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="break-words font-black text-white">{lead.full_name}</h4>
                        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusClass(lead.status)}`}>{STATUS_LABELS[lead.status]}</span>
                      </div>
                      {lead.social_handle && <p className="mt-1 break-all text-sm text-slate-400">{lead.social_handle}</p>}
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
                        <span>{SOURCE_LABELS[lead.source]}</span>
                        <span>{INTEREST_LABELS[lead.product_interest]}</span>
                        <span>Added {formatDate(lead.created_at)}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        {lead.email && <span className="min-w-0 break-all text-slate-300">{lead.email}{lead.email_opt_in ? " · email opt-in" : " · no email opt-in"}</span>}
                        {lead.phone && <span className="min-w-0 break-all text-slate-300">{lead.phone}{lead.whatsapp_opt_in ? " · WhatsApp opt-in" : " · no WhatsApp opt-in"}</span>}
                      </div>
                      {lead.notes && <p className="mt-3 max-w-full whitespace-pre-wrap break-words text-sm leading-5 text-slate-300 [overflow-wrap:anywhere]">{lead.notes}</p>}
                      {draftsByLead[lead.id] && (
                        <div className="mt-4 min-w-0 rounded-xl border border-lime-400/30 bg-lime-400/5 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-black uppercase tracking-wide text-lime-300">Message to send</p>
                            <button type="button" onClick={() => void copyDraft(lead)} className="rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-black text-slate-950">
                              {copiedLeadId === lead.id ? "Copied ✓" : "Copy message"}
                            </button>
                          </div>
                          <p className="mt-2 max-w-full whitespace-pre-wrap break-words text-sm leading-5 text-slate-200 [overflow-wrap:anywhere]">{draftsByLead[lead.id].draft_text}</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" onClick={() => void copyDraft(lead)} className="rounded-lg bg-lime-400 px-3 py-2 text-xs font-black text-slate-950">1. Copy message</button>
                            {lead.source_url && isSafeHttpUrl(lead.source_url) && (
                              <a href={lead.source_url} target="_blank" rel="noreferrer" className="rounded-lg border border-sky-400/50 px-3 py-2 text-xs font-black text-sky-300">2. Open profile / post</a>
                            )}
                            <span className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-400">3. Send there, then Log completed outreach →</span>
                          </div>
                        </div>
                      )}
                      {lead.source_url && <a href={lead.source_url && isSafeHttpUrl(lead.source_url) ? lead.source_url : undefined} target="_blank" rel="noreferrer" className="mt-3 inline-block max-w-full break-all text-xs font-bold text-sky-300 underline [overflow-wrap:anywhere]">Open source post / profile</a>}
                      {lead.first_contacted_at && <p className="mt-2 text-xs text-slate-500">First reached: {formatDate(lead.first_contacted_at)} · Last contact: {formatDate(lead.last_contacted_at)} ({lead.last_contact_channel || "—"})</p>}
                    </div>
                    <div className="flex w-full min-w-0 flex-col gap-2">
                      <label className="text-xs font-semibold text-slate-400">
                        Pipeline status
                        <select value={lead.status} onChange={(event) => void updateStatus(lead, event.target.value as LeadStatus)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white">
                          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      {outreachChannels.length > 0 && (
                        <label className="text-xs font-semibold text-slate-400">
                          Contact route
                          <select value={selectedChannel} onChange={(event) => setSelectedOutreachChannels((current) => ({ ...current, [lead.id]: event.target.value as OutreachChannel }))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white">
                            {outreachChannels.map((channel) => <option key={channel} value={channel}>{channel === "public_social" ? "Public social reply" : channel === "whatsapp" ? "WhatsApp (opt-in)" : "Email (opt-in)"}</option>)}
                          </select>
                        </label>
                      )}
                      <button type="button" disabled={outreachChannels.length === 0 || busy} onClick={() => void logOutreach(lead, selectedChannel)} className="rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-40">
                        {busy ? "Saving..." : "Log completed outreach"}
                      </button>
                      <p className="text-[11px] leading-4 text-slate-500">{outreachChannels.length > 0 ? "Log only after the public reply or permission-based message has actually been sent." : "Add a public post link or record opt-in permission before direct outreach."}</p>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" disabled={busy} onClick={() => void addActivity(lead, "replied")} className="rounded-lg border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 disabled:opacity-40">Log reply</button>
                        <button type="button" disabled={busy} onClick={() => void addActivity(lead, "registered")} className="rounded-lg border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 disabled:opacity-40">Registered</button>
                        <button type="button" disabled={busy} onClick={() => void addActivity(lead, "whatsapp_joined")} className="rounded-lg border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 disabled:opacity-40">Joined WA</button>
                        <button type="button" disabled={busy} onClick={() => void addActivity(lead, "journal_claimed")} className="rounded-lg border border-slate-700 px-2 py-2 text-xs font-bold text-slate-300 disabled:opacity-40">Free journal</button>
                        <button type="button" disabled={busy} onClick={() => void addActivity(lead, "purchased")} className="col-span-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-2 text-xs font-black text-emerald-300 disabled:opacity-40">Record purchase</button>
                      </div>
                      {(lead.email_opt_in || lead.whatsapp_opt_in) && (
                        <button type="button" disabled={busy} onClick={() => void revokeMarketingPermission(lead)} className="rounded-lg border border-rose-500/30 px-2 py-2 text-xs font-bold text-rose-300 disabled:opacity-40">
                          Revoke all marketing opt-ins
                        </button>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {lead.email && lead.email_opt_in && <a href={`mailto:${lead.email}`} className="flex-1 rounded-lg border border-slate-700 px-2 py-2 text-center text-xs font-bold text-slate-300">Email</a>}
                        {lead.phone && lead.whatsapp_opt_in && <a href={`https://wa.me/${lead.phone.replace(/[^0-9]/g, "")}`} target="_blank" rel="noreferrer" className="flex-1 rounded-lg border border-slate-700 px-2 py-2 text-center text-xs font-bold text-slate-300">WhatsApp</a>}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="min-w-0 rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
          <h3 className="text-xl font-black">Recent activity</h3>
          <p className="mt-1 text-sm text-slate-400">Latest 30 recorded events</p>
          <div className="mt-4 space-y-3">
            {activities.length === 0 && <p className="rounded-xl bg-slate-950 p-4 text-sm text-slate-500">No activity recorded yet.</p>}
            {activities.map((activity) => (
              <div key={activity.id} className="border-l-2 border-slate-700 pl-3">
                <p className="text-sm font-bold text-slate-200">{ACTIVITY_LABELS[activity.activity_type]}</p>
                <p className="mt-1 text-xs text-slate-400">{leadNameById.get(activity.lead_id) || "Prospect"} · {activity.channel || "manual"}</p>
                <p className="mt-1 text-[11px] text-slate-500">{formatDate(activity.created_at)}</p>
                {activity.details && <p className="mt-1 break-words text-xs leading-4 text-slate-400 [overflow-wrap:anywhere]">{activity.details}</p>}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
