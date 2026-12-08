"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

type ProductType = "tradingview" | "prop" | "general";
type Role = "admin" | "super_admin" | "finance";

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
  const [adminRole, setAdminRole] = useState<Role | null>(null);
  const [discountProduct, setDiscountProduct] = useState<"tradingview" | "prop_firm">("tradingview");
  const [listedPrice, setListedPrice] = useState("");
  const [approvedPrice, setApprovedPrice] = useState("");
  const [discountCustomer, setDiscountCustomer] = useState("");
  const [creatingDiscount, setCreatingDiscount] = useState(false);
  const [createdDiscount, setCreatedDiscount] = useState("");
  const [customerMessage, setCustomerMessage] = useState("");
  const [productType, setProductType] = useState<ProductType>("tradingview");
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
      setAdminRole(String(profile?.role) as Role);
      setAllowed(true);
      setChecking(false);
    }
    checkAccess();
    return () => { active = false; };
  }, [router]);

  async function createTemplateDraft() {
    const message = customerMessage.trim();
    if (!message) {
      setReply("Paste the customer's message first.");
      return;
    }
    const lower = message.toLowerCase();
    const needsLiveCatalogue = productType === "tradingview" || productType === "prop";
    const isHumanHandoff = /(already paid|payment sent|sent (the )?(money|payment)|made (the )?payment|transferred|transfer sent|receipt (attached|sent)|proof of payment|i have paid|i paid|refund|complain|complaint|not working|can't login|cannot login|access problem|expired|wrong account|discount|cheaper|price reduction|promo|promotion|coupon|offer)/.test(lower);
    if (needsLiveCatalogue && !isHumanHandoff) {
      await generateAiDraft();
      return;
    }
    let response = "";
    if (/(already paid|payment sent|sent (the )?(money|payment)|made (the )?payment|transferred|transfer sent|receipt (attached|sent)|proof of payment|i have paid|i paid)/.test(lower)) {
      response = QUICK_REPLIES[1].text;
    } else if (/(refund|complain|complaint|not working|can't login|cannot login|access problem|expired|wrong account)/.test(lower)) {
      response = "Thanks for letting us know. I'm sorry about the inconvenience. I’m referring this to our support team so they can check your account and assist you. Please don't send your password or any OTP.";
    } else if (/(discount|cheaper|price reduction|promo|promotion|coupon|offer)/.test(lower)) {
      response = "Thanks for your interest! What amount are you comfortable paying for this offer? I can submit your requested price to our team for approval. If we agree on a reduced price, our team will create a discount code for you to use at website checkout. Which product or plan are you interested in?";
    } else if (productType === "prop") {
      const readyToBuy = /(ready to buy|want to buy|how (do i|can i) (pay|purchase)|make payment|payment method|checkout|buy now)/.test(lower);
      response = readyToBuy
        ? "Great! Once you've chosen the exact prop-firm account you want, our team will send you the link to that account on the FTH website. Click the link, review the account details and complete your payment securely on the website. Which firm, programme and account size would you like?"
        : "Hello! Thanks for your interest in FTH prop-firm offers. We can help you choose from the firms, programmes and account sizes currently listed on our Marketplace. Which firm or account size are you interested in?";
    } else if (productType === "general") {
      response = "Hello! Thanks for contacting Fidelity Traders Hub. We currently assist with enquiries about our listed TradingView subscriptions and selected prop-firm offers. What would you like to know?";
    } else {
      const requestedTier = lower.match(/\b(essential|plus|premium)\b/)?.[1];
      if (requestedTier) {
        const tierLabel = requestedTier.charAt(0).toUpperCase() + requestedTier.slice(1);
        response = `Thanks for your interest in TradingView ${tierLabel}! You can view the current ${tierLabel} subscription options, access types and listed prices on our Marketplace: https://www.fidelitytradershub.com/marketplace. If you’re ready to proceed, let us know which available access option you prefer and our team will guide you through checkout.`;
      } else {
        response = "Hello! Thanks for contacting Fidelity Traders Hub about TradingView. We can help you compare the available subscription tiers, access types and durations. Which plan are you interested in: Essential, Plus or Premium? I’ll confirm the current price and availability before quoting.";
      }
    }
    setReply(response);
    setStatus("Draft created — review before sending");
    setCopied(false);
  }

  async function generateAiDraft() {
    const message = customerMessage.trim();
    if (!message) { setReply("Paste the customer message first."); return; }
    setGenerating(true);
    setStatus("Loading current FTH catalogue and preparing your draft...");
    setCopied(false);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) { setStatus("Your session has expired. Please sign in again."); return; }
      const response = await fetch("/api/admin/ai-assistant/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ customerMessage: message, productType }),
      });
      const result = await response.json();
      if (!response.ok) { setStatus(result.error || "Could not generate an AI draft."); return; }
      setReply(result.reply);
      setStatus("AI draft created from the live FTH catalogue using " + result.model + ". Review it before copying or sending.");
    } catch {
      setStatus("Could not reach the AI service. Check your connection and try again.");
    } finally { setGenerating(false); }
  }

  async function createApprovedDiscountCode() {
    if (!["admin", "super_admin"].includes(String(adminRole))) {
      setStatus("Only an authorised admin or super admin can create discount codes.");
      return;
    }

    const listed = Number(listedPrice);
    const approved = Number(approvedPrice);
    if (!Number.isFinite(listed) || !Number.isFinite(approved) || listed <= 0 || approved < 0 || approved >= listed) {
      setStatus("Enter valid prices. The approved price must be lower than the listed price.");
      return;
    }
    if (!window.confirm(`Confirm approval: reduce this customer's price from NGN ${listed.toLocaleString()} to NGN ${approved.toLocaleString()}?`)) return;

    setCreatingDiscount(true);
    setCreatedDiscount("");
    setStatus("Creating a restricted discount code...");
    try {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const bytes = new Uint8Array(10);
      window.crypto.getRandomValues(bytes);
      const code = "FTH-" + Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      const { data: codeId, error } = await supabase.rpc("admin_create_discount_code", {
        p_code: code,
        p_kind: "fixed",
        p_value: Number((listed - approved).toFixed(2)),
        p_applies_to: [discountProduct],
        p_maximum_discount: Number((listed - approved).toFixed(2)),
        p_minimum_order: listed,
        p_max_total_uses: 1,
        p_max_uses_per_user: 1,
        p_expires_at: expiresAt,
      });
      if (error || !codeId) {
        setStatus(error?.message || "The discount code was not confirmed as created. Check the main Admin discount-code page.");
        return;
      }

      const { data: savedCode, error: verifyError } = await supabase
        .from("discount_codes")
        .select("id, code, active, expires_at, applies_to, max_total_uses")
        .eq("id", codeId)
        .maybeSingle();

      if (verifyError || !savedCode || !savedCode.active || savedCode.code !== code) {
        setStatus("The code creation request returned, but its active status could not be verified. Do not send a code yet; check Admin → Discount Codes.");
        return;
      }

      setCreatedDiscount(code);
      const productLabel = discountProduct === "prop_firm" ? "Prop Firm" : "TradingView";
      setReply(`Your ${productLabel} discount has been approved. Please use code ${code} at FTH website checkout. It is valid for one successful redemption and expires in 48 hours. Please make sure the selected product matches the approved offer.`);
      setCopied(false);
      setStatus("Discount code created and active. Review the customer reply before sending.");
    } catch {
      setStatus("Could not create or verify the discount code. Please check the Admin discount-code page before trying again.");
    } finally {
      setCreatingDiscount(false);
    }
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
          <p className="mt-1 text-sm leading-6 text-amber-100/80">AI drafts now retrieve active products and current prices from the FTH Marketplace when you generate a reply. Prop-firm offers with no stock are excluded. Every reply remains editable and requires staff review.</p>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,.9fr)]">
          <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
            <h2 className="text-xl font-black">Create a customer reply</h2>
            <p className="mt-1 text-sm text-slate-400">Paste the customer's WhatsApp message and choose which FTH catalogue to check.</p>
            <label className="mt-5 block text-sm font-semibold text-slate-200">Customer message</label>
            <textarea value={customerMessage} onChange={(event) => setCustomerMessage(event.target.value)} rows={6} placeholder="Example: Hello, do you have a $10,000 prop-firm challenge account?" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-white outline-none focus:border-blue-500" />
            <label className="mt-4 block text-sm font-semibold text-slate-200">Product category</label>
            <select value={productType} onChange={(event) => setProductType(event.target.value as ProductType)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white">
              <option value="tradingview">TradingView subscriptions</option>
              <option value="prop">Prop Firm accounts</option>
              <option value="general">General FTH questions / support</option>
            </select>
            <button onClick={generateAiDraft} disabled={generating} className="mt-5 w-full rounded-xl bg-blue-600 px-5 py-3 font-black transition hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60">{generating ? "Checking catalogue..." : "Generate AI reply draft"}</button>
            <button onClick={createTemplateDraft} className="mt-3 w-full rounded-xl border border-slate-700 px-5 py-3 text-sm font-bold hover:bg-slate-800">{productType === "tradingview" || productType === "prop" ? "Check live catalogue (recommended)" : "Use basic template instead"}</button>
            <p className="mt-3 text-xs text-slate-500">Payment, complaints and account problems are directed to a human instead of being treated as resolved.</p>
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

        <section className="mt-6 rounded-3xl border border-emerald-500/30 bg-slate-900 p-5 sm:p-7">
          <h2 className="text-xl font-black">Admin discount approval & code creation</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">Use this only after you have personally agreed the reduced price with the customer. The code is limited to the selected product category, one total redemption, and 48 hours. It is not customer-locked: whoever redeems it first can use it.</p>
          {["admin", "super_admin"].includes(String(adminRole)) ? (
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold text-slate-200">Customer name or reference (optional)</label>
                <input value={discountCustomer} onChange={(event) => setDiscountCustomer(event.target.value)} placeholder="Customer / WhatsApp reference" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-200">Product category</label>
                <select value={discountProduct} onChange={(event) => setDiscountProduct(event.target.value as "tradingview" | "prop_firm")} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white">
                  <option value="tradingview">TradingView</option>
                  <option value="prop_firm">Prop Firm</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-200">Current listed price (NGN)</label>
                <input type="number" min="1" value={listedPrice} onChange={(event) => setListedPrice(event.target.value)} placeholder="e.g. 45000" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-200">Agreed customer price (NGN)</label>
                <input type="number" min="0" value={approvedPrice} onChange={(event) => setApprovedPrice(event.target.value)} placeholder="e.g. 40000" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white" />
              </div>
              <div className="md:col-span-2">
                <button type="button" onClick={createApprovedDiscountCode} disabled={creatingDiscount || !listedPrice || !approvedPrice} className="w-full rounded-xl bg-emerald-500 px-5 py-3 font-black text-slate-950 disabled:cursor-wait disabled:opacity-50">{creatingDiscount ? "Creating code..." : "Approve price & create one-use code"}</button>
                {createdDiscount && <p className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">Active code: <strong>{createdDiscount}</strong> — the customer reply has been prepared on the right.</p>}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-amber-300">Code creation is restricted to admin and super admin roles. Finance users can prepare replies but cannot create codes here.</p>
          )}
        </section>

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
            <li className="rounded-xl bg-slate-950 p-4"><strong className="text-emerald-300">1. Live catalogue lookup</strong><br/>TradingView and Prop Firm replies now request current Marketplace data.</li>
            <li className="rounded-xl bg-slate-950 p-4"><strong className="text-emerald-300">2. Human-reviewed AI drafts</strong><br/>Replies remain editable; nothing is sent automatically.</li>
            <li className="rounded-xl bg-slate-950 p-4"><strong>3. WhatsApp test connection</strong><br/>Test with a separate Meta test number before considering the existing business number.</li>
            <li className="rounded-xl bg-slate-950 p-4"><strong>4. Inbox + hybrid automation</strong><br/>Add staff approval, safe automatic FAQs, audit logs and manual takeover.</li>
          </ol>
        </section>
      </div>
    </main>
  );
}
