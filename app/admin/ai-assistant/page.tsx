"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

type Role = "admin" | "super_admin" | "finance";

const PRODUCTS = [
  { id: "tv-premium", name: "TradingView Premium", price: "₦45,000/month", detail: "Co-sponsor option: ₦22,500/month" },
  { id: "tv-essential", name: "TradingView Essential", price: "₦23,000/month", detail: "Co-sponsor option: ₦11,500/month" },
  { id: "journal-pro", name: "Trade Journal Pro", price: "₦5,000", detail: "Ask the team to confirm the current billing period before promising access." },
  { id: "prop", name: "FTH-listed prop-firm offers", price: "From ₦30,000", detail: "Exact firm, phase, account size, availability and price must be checked before quoting." },
] as const;

const QUICK_REPLIES = [
  { label: "Greeting", text: "Hello! Thanks for reaching out to Fidelity Traders Hub. How can I help you today?" },
  { label: "Payment verification", text: "Thanks for sending this. Please allow our team to verify the payment before we confirm your order or activate any service. We'll update you once verification is complete." },
  { label: "Need staff assistance", text: "I want to make sure you get the correct information. Let me refer this to a member of our team to confirm for you." },
  { label: "Not sure / unavailable", text: "I don't want to give you incorrect information. Let me confirm the latest details with our team and get back to you." },
];

export default function FthAiAssistantPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [customerMessage, setCustomerMessage] = useState("");
  const [productId, setProductId] = useState("tv-premium");
  const [reply, setReply] = useState("");
  const [status, setStatus] = useState("Draft-only prototype");
  const [copied, setCopied] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      const { data: authData, error: authError } = await supabase.auth.getSession();
      const user = authData.session?.user;
      if (authError || !user) {
        router.replace("/logins");
        return;
      }
      const { data: profile, error } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      if (!active) return;
      if (error || !["admin", "super_admin", "finance"].includes(String(profile?.role))) {
        setAllowed(false);
        setChecking(false);
        return;
      }
      setAdminEmail(user.email || "");
      setAllowed(true);
      setChecking(false);
    }
    checkAccess();
    return () => { active = false; };
  }, [router]);

  const selectedProduct = useMemo(
    () => PRODUCTS.find((item) => item.id === productId) ?? PRODUCTS[0],
    [productId]
  );

  function createTemplateDraft() {
    const message = customerMessage.trim();
    if (!message) {
      setReply("Paste the customer's message first.");
      return;
    }
    const lower = message.toLowerCase();
    let response = "";
    if (/(paid|payment|transfer|receipt|proof|sent the money)/.test(lower)) {
      response = QUICK_REPLIES[1].text;
    } else if (/(refund|complain|complaint|not working|can't login|cannot login|access|expired|wrong account)/.test(lower)) {
      response = "Thanks for letting us know. I'm sorry about the inconvenience. I’m referring this to our support team so they can check your account and assist you. Please don't send your password or any OTP.";
    } else if (/(price|how much|cost|fee|premium|essential|journal|prop firm)/.test(lower)) {
      response = `Hello! Thanks for your interest in Fidelity Traders Hub. ${selectedProduct.name} is currently listed at ${selectedProduct.price}. ${selectedProduct.detail} Would you like me to explain the available option that suits you?`;
    } else {
      response = QUICK_REPLIES[3].text;
    }
    setReply(response);
    setStatus("Draft created — review before sending");
    setCopied(false);
  }

  async function generateAiDraft() {
    const message = customerMessage.trim();
    if (!message) { setReply("Paste the customer message first."); return; }
    setGenerating(true);
    setStatus("Preparing an AI draft for your review...");
    setCopied(false);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) { setStatus("Your session has expired. Please sign in again."); return; }
      const response = await fetch("/api/admin/ai-assistant/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ customerMessage: message, productContext: selectedProduct.name + ": " + selectedProduct.price + ". " + selectedProduct.detail }),
      });
      const result = await response.json();
      if (!response.ok) { setStatus(result.error || "Could not generate an AI draft."); return; }
      setReply(result.reply);
      setStatus("AI draft created with " + result.model + ". Review it before copying or sending.");
    } catch {
      setStatus("Could not reach the AI service. Check your connection and try again.");
    } finally { setGenerating(false); }
  }

  async function copyReply() {
    if (!reply.trim()) return;
    try {
      await navigator.clipboard.writeText(reply);
      setCopied(true);
    } catch {
      setCopied(false);
      setStatus("Copy was blocked by your browser. Select the reply and copy it manually.");
    }
  }

  if (checking) {
    return <main className="min-h-screen bg-slate-950 p-8 text-white">Checking administrator access...</main>;
  }

  if (!allowed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-5 text-white">
        <section className="max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center">
          <h1 className="text-2xl font-black">Admin access required</h1>
          <p className="mt-3 text-slate-400">This workspace is restricted to authorised FTH administrators.</p>
          <button onClick={() => router.push("/admin")} className="mt-6 rounded-xl bg-blue-600 px-5 py-3 font-bold">Back to Admin</button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-white sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-[.18em] text-blue-400">Fidelity Traders Hub</p>
            <h1 className="mt-2 text-3xl font-black">AI Sales Assistant</h1>
            <p className="mt-2 text-sm text-slate-400">Reply Studio · Signed in as {adminEmail}</p>
          </div>
          <button onClick={() => router.push("/admin")} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold hover:bg-slate-900">← Back to Admin</button>
        </div>

        <div className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4">
          <p className="font-bold text-amber-200">Safe preview mode — no WhatsApp messages are sent</p>
          <p className="mt-1 text-sm leading-6 text-amber-100/80">AI drafts are generated only when the server has been configured with an AI provider key. Every reply remains editable and requires staff review. This screen does not send WhatsApp messages or connect to a live customer inbox. Confirm prices and offers against the current FTH catalogue before sending.</p>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,.9fr)]">
          <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
            <h2 className="text-xl font-black">Create a customer reply</h2>
            <p className="mt-1 text-sm text-slate-400">Paste the customer's WhatsApp message and select the product they are asking about.</p>
            <label className="mt-5 block text-sm font-semibold text-slate-200">Customer message</label>
            <textarea value={customerMessage} onChange={(event) => setCustomerMessage(event.target.value)} rows={6} placeholder="Example: Hello, how much is TradingView Premium?" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-white outline-none focus:border-blue-500" />
            <label className="mt-4 block text-sm font-semibold text-slate-200">Product context for price questions</label>
            <select value={productId} onChange={(event) => setProductId(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white">
              {PRODUCTS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <button onClick={generateAiDraft} disabled={generating} className="mt-5 w-full rounded-xl bg-blue-600 px-5 py-3 font-black transition hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60">{generating ? "Preparing AI draft..." : "Generate AI reply draft"}</button>
            <button onClick={createTemplateDraft} className="mt-3 w-full rounded-xl border border-slate-700 px-5 py-3 text-sm font-bold hover:bg-slate-800">Use basic template instead</button>
            <p className="mt-3 text-xs text-slate-500">Draft logic is deliberately conservative. Payment, complaints and account problems are directed to a human instead of being treated as resolved.</p>
          </section>

          <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-black">Suggested reply</h2>
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-bold text-amber-200">Approval required</span>
            </div>
            <textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={9} placeholder="Your suggested reply will appear here. You can edit it before copying." className="mt-5 w-full rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm leading-7 text-white outline-none focus:border-blue-500" />
            <div className="mt-3 flex flex-wrap gap-3">
              <button onClick={copyReply} disabled={!reply.trim()} className="rounded-xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950 disabled:opacity-40">{copied ? "Copied" : "Copy reply"}</button>
              <button onClick={() => { setReply(""); setStatus("Draft-only prototype"); setCopied(false); }} className="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold">Clear</button>
            </div>
            <p className="mt-4 text-xs text-slate-500" aria-live="polite">{status}</p>
          </section>
        </div>

        <section className="mt-6 rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
          <h2 className="text-xl font-black">Approved quick replies</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {QUICK_REPLIES.map((item) => (
              <article key={item.label} className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold">{item.label}</h3>
                  <button onClick={() => { setReply(item.text); setCopied(false); }} className="text-xs font-bold text-blue-300 hover:text-blue-200">Use reply</button>
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-400">{item.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mt-6 rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
          <h2 className="text-xl font-black">Next build stages</h2>
          <ol className="mt-4 grid gap-3 text-sm text-slate-300 md:grid-cols-2">
            <li className="rounded-xl bg-slate-950 p-4"><strong className="text-emerald-300">1. Reply Studio</strong><br/>Prepare and review responses here. This prototype is the starting point.</li>
            <li className="rounded-xl bg-slate-950 p-4"><strong className="text-emerald-300">2. Server-side AI draft endpoint</strong><br/>Secure endpoint is in place; add the provider key in the hosting environment to activate it.</li>
            <li className="rounded-xl bg-slate-950 p-4"><strong>3. WhatsApp test connection</strong><br/>Create Meta Business assets and test using a separate test number.</li>
            <li className="rounded-xl bg-slate-950 p-4"><strong>4. Inbox + hybrid automation</strong><br/>Add staff approval, safe automatic FAQs, audit logs and manual takeover.</li>
          </ol>
        </section>
      </div>
    </main>
  );
}
