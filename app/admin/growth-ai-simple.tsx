"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const WHATSAPP_GROUP = "https://chat.whatsapp.com/F00u9rV9jx26kLTmyJtLtB";
const REGISTER_LINK = "https://fidelitytradershub.com/register?utm_source=whatsapp&utm_medium=social&utm_campaign=simple-growth-ai";

const FREE_SEARCHES = [
  { label: "X — Nigerian forex", url: "https://x.com/search?q=" + encodeURIComponent("Nigeria forex trader prop firm OR TradingView") + "&f=live" },
  { label: "X — XAUUSD Nigeria", url: "https://x.com/search?q=" + encodeURIComponent("XAUUSD Nigeria trader") + "&f=live" },
  { label: "TikTok — forex Nigeria", url: "https://www.tiktok.com/search?q=" + encodeURIComponent("forex trader Nigeria prop firm") },
  { label: "YouTube — forex Nigeria", url: "https://www.youtube.com/results?search_query=" + encodeURIComponent("forex trading Nigeria prop firm") },
  { label: "Facebook — forex Nigeria", url: "https://www.facebook.com/search/posts/?q=" + encodeURIComponent("forex traders Nigeria prop firm") },
];

const TEMPLATES = [
  { label: "Public reply", text: "Hello, I saw your forex post. We help Nigerian traders access prop firm accounts and TradingView plans, with Pay Small Small if you want to spread the cost. You can register free here: " + REGISTER_LINK + " and join our WhatsApp community: " + WHATSAPP_GROUP },
  { label: "WhatsApp (opt-in only)", text: "Hello, thanks for giving us permission to message you. Welcome to Fidelity Traders Hub. Register here: " + REGISTER_LINK + " then join the group: " + WHATSAPP_GROUP + " Tell me, are you interested in a prop firm account, TradingView, or both?" },
  { label: "Follow-up", text: "Hello, just checking in. Did you register on Fidelity Traders Hub? If you need help choosing a prop firm account or TradingView plan, reply here and I will guide you." },
];

export default function FthGrowthAiSimple({ onAddPerson }: { onAddPerson: () => void }) {
  const [copied, setCopied] = useState("");
  const [sourcing, setSourcing] = useState(false);
  const [sourceResult, setSourceResult] = useState("");
  async function runSourcing() {
    setSourcing(true); setSourceResult("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sign in again as admin.");
      const res = await fetch("/api/admin/growth-ai/source", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: "{}",
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "Sourcing failed.");
      setSourceResult([payload.message, ...(payload.notes || []), ...(payload.blockers || [])].join(" "));
    } catch (e) {
      setSourceResult(e instanceof Error ? e.message : "Sourcing failed.");
    } finally { setSourcing(false); }
  }
  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
  }
  return (
    <section className="rounded-3xl border border-lime-400/30 bg-slate-900 p-5 sm:p-7">
      <p className="text-xs font-black uppercase tracking-[.18em] text-lime-300">Simple Growth AI</p>
      <h3 className="mt-2 text-2xl font-black text-white">Clients sourced for you, simple</h3>
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl bg-slate-950 p-4">
          <p className="font-black text-lime-300">1. System finds traders</p>
          <p className="mt-1 text-sm text-slate-400">Runs daily 8am Nigeria time. Finds Nigerian forex prospects, scores them, saves leads + drafts. You approve before any message.</p>
          <button onClick={() => void runSourcing()} disabled={sourcing} className="mt-3 rounded-lg bg-lime-400 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-50">{sourcing ? "Finding traders..." : "▶ Run sourcing now"}</button>
          {sourceResult && <p className="mt-2 text-xs leading-5 text-slate-300">{sourceResult}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {FREE_SEARCHES.map((s) => <a key={s.label} href={s.url} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200">{s.label}</a>)}
          </div>
        </div>
        <div className="rounded-2xl bg-slate-950 p-4">
          <p className="font-black text-lime-300">2. Review found leads</p>
          <p className="mt-1 text-sm text-slate-400">Found leads appear below with score + evidence link. Add manually only if needed. Never scrape numbers.</p>
          <button onClick={onAddPerson} className="mt-3 rounded-lg bg-lime-400 px-4 py-2.5 text-xs font-black text-slate-950">+ Add person</button>
        </div>
        <div className="rounded-2xl bg-slate-950 p-4">
          <p className="font-black text-lime-300">3. Message, approve, send yourself</p>
          <p className="mt-1 text-sm text-slate-400">Copy a human message, edit it, send manually. Nothing sends automatically.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {TEMPLATES.map((t) => <button key={t.label} onClick={() => void copy(t.label, t.text)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200">{copied === t.label ? "Copied ✓" : "Copy: " + t.label}</button>)}
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-xs font-bold">
        <button onClick={() => void copy("register", REGISTER_LINK)} className="rounded-lg bg-emerald-500 px-3 py-2 text-slate-950">{copied === "register" ? "Copied ✓" : "Copy registration link"}</button>
        <a href={WHATSAPP_GROUP} target="_blank" rel="noreferrer" className="rounded-lg border border-emerald-500/40 px-3 py-2 text-emerald-300">Open WhatsApp group</a>
        <span className="px-1 py-2 text-slate-400">Share registration link on WhatsApp Status, X and Facebook. Traders give number + consent when they register.</span>
      </div>
    </section>
  );
}
