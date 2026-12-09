"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

type AnyRow = Record<string, any>;

type OrderRow = {
  id: string;
  source: "TradingView" | "Prop Firm" | "Prop Firm Request";
  customerId: string;
  customerName: string;
  email: string;
  product: string;
  amount: number | null;
  currency: string;
  paymentState: string;
  deliveryState: string;
  createdAt: string;
  raw: AnyRow;
};

function money(value: number | null, currency = "NGN") {
  if (value === null || !Number.isFinite(value)) return "Not recorded";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: currency || "NGN",
    maximumFractionDigits: 0,
  }).format(value);
}

function readable(value: unknown) {
  return String(value ?? "unknown").replace(/_/g, " ");
}

function statusTone(value: string) {
  const normalized = value.toLowerCase();
  if (["delivered", "completed", "approved", "paid", "verified", "active"].includes(normalized)) {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  }
  if (["rejected", "cancelled", "failed", "not_delivered"].includes(normalized)) {
    return "border-red-500/30 bg-red-500/10 text-red-300";
  }
  return "border-amber-500/30 bg-amber-500/10 text-amber-200";
}

export default function AdminOrdersPage() {
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [error, setError] = useState("");
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [deposits, setDeposits] = useState<AnyRow[]>([]);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [deliveryFilter, setDeliveryFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError("");

      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        if (active) {
          setAccessDenied(true);
          setLoading(false);
        }
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", authData.user.id)
        .maybeSingle();

      if (profileError || !["admin", "super_admin", "finance"].includes(profile?.role ?? "")) {
        if (active) {
          setAccessDenied(true);
          setLoading(false);
        }
        return;
      }

      const [tvResult, propResult, requestResult, depositsResult, customersResult] = await Promise.all([
        supabase.from("tradingview_purchases").select("*, tradingview_plans!tradingview_purchases_plan_id_fkey(name, duration_days, access_type)").is("archived_at", null).order("created_at", { ascending: false }).limit(1000),
        supabase.from("prop_offer_purchases").select("*, prop_offers!prop_offer_purchases_offer_id_fkey(account_size, prop_programs!prop_offers_program_id_fkey(name, phase, prop_firms!prop_programs_prop_firm_id_fkey(name)))").is("archived_at", null).order("created_at", { ascending: false }).limit(1000),
        supabase.from("prop_firm_requests").select("*").is("archived_at", null).order("created_at", { ascending: false }).limit(1000),
        supabase.from("deposits").select("*").is("archived_at", null).order("submitted_at", { ascending: false }).limit(500),
        supabase.rpc("get_admin_customers"),
      ]);

      const failures = [
        tvResult.error && `TradingView: ${tvResult.error.message}`,
        propResult.error && `Prop Firm purchases: ${propResult.error.message}`,
        requestResult.error && `Prop Firm requests: ${requestResult.error.message}`,
        depositsResult.error && `Payments: ${depositsResult.error.message}`,
        customersResult.error && `Customer directory: ${customersResult.error.message}`,
      ].filter(Boolean);

      const customers = (customersResult.data ?? []) as AnyRow[];
      const customerMap = new Map(customers.map((customer) => [customer.id, customer]));

      const normalize = (
        rows: AnyRow[],
        source: OrderRow["source"],
      ): OrderRow[] =>
        rows.map((row) => {
          const customer = customerMap.get(row.user_id);
          const nestedPlan = Array.isArray(row.tradingview_plans) ? row.tradingview_plans[0] : row.tradingview_plans;
          const nestedOffer = Array.isArray(row.prop_offers) ? row.prop_offers[0] : row.prop_offers;
          const nestedProgram = Array.isArray(nestedOffer?.prop_programs) ? nestedOffer.prop_programs[0] : nestedOffer?.prop_programs;
          const nestedFirm = Array.isArray(nestedProgram?.prop_firms) ? nestedProgram.prop_firms[0] : nestedProgram?.prop_firms;
          const firmName = row.prop_firm || nestedFirm?.name || "Prop Firm";
          const product = source === "TradingView"
            ? `TradingView — ${nestedPlan?.name || row.plan_name || "Plan"}`
            : source === "Prop Firm"
              ? `${firmName} — USD ${Number(nestedOffer?.account_size ?? row.account_size ?? 0).toLocaleString()} ${nestedProgram?.phase || row.phase || ""}`.trim()
              : `${firmName} — ${row.account_size || "Account size not specified"} ${row.phase || ""}`.trim();
          const deliveryState = source === "TradingView"
            ? readable(row.fulfillment_status || row.status || "pending")
            : source === "Prop Firm"
              ? readable(row.fulfillment_status || "pending_delivery")
              : readable(row.status || "pending");
          const paymentState = source === "Prop Firm Request"
            ? row.funded_at ? "Funding recorded — verify payment record" : "Check linked payment"
            : row.admin_verified_amount !== null && row.admin_verified_amount !== undefined
              ? "Amount verified by admin"
              : row.amount_paid !== null && row.amount_paid !== undefined && Number(row.amount_paid) > 0
                ? "Amount recorded — verification required"
                : "Payment not confirmed here";

          return {
            id: String(row.id),
            source,
            customerId: String(row.user_id || ""),
            customerName: customer?.full_name || customer?.display_name || customer?.email || "Customer record unavailable",
            email: customer?.email || row.purchase_email || "",
            product,
            amount: row.total_price !== undefined ? Number(row.total_price) : row.total_target !== undefined ? Number(row.total_target) : null,
            currency: row.currency || "NGN",
            paymentState,
            deliveryState,
            createdAt: row.created_at || row.funded_at || "",
            raw: row,
          };
        });

      const allOrders = [
        ...normalize((tvResult.data ?? []) as AnyRow[], "TradingView"),
        ...normalize((propResult.data ?? []) as AnyRow[], "Prop Firm"),
        ...normalize((requestResult.data ?? []) as AnyRow[], "Prop Firm Request"),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      if (active) {
        setOrders(allOrders);
        setDeposits((depositsResult.data ?? []) as AnyRow[]);
        if (failures.length) setError(failures.join(" | "));
        setLoading(false);
      }
    }

    load().catch((loadError) => {
      if (active) {
        setError(loadError instanceof Error ? loadError.message : "Could not load orders.");
        setLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      const matchesSearch = !query || [
        order.customerName,
        order.email,
        order.product,
        order.id,
        order.source,
      ].some((value) => value.toLowerCase().includes(query));
      const matchesSource = sourceFilter === "all" || order.source === sourceFilter;
      const matchesDelivery = deliveryFilter === "all" || order.deliveryState.toLowerCase().includes(deliveryFilter);
      const matchesPayment = paymentFilter === "all" || order.paymentState.toLowerCase().includes(paymentFilter);
      return matchesSearch && matchesSource && matchesDelivery && matchesPayment;
    });
  }, [orders, search, sourceFilter, deliveryFilter, paymentFilter]);

  const needsDelivery = orders.filter((order) =>
    ["pending_delivery", "processing", "pending"].includes(order.deliveryState.toLowerCase())
  ).length;
  const paymentReview = deposits.filter((deposit) =>
    ["pending", "awaiting_verification"].includes(String(deposit.status || "").toLowerCase())
  ).length;
  const amountVerified = orders.filter((order) =>
    order.paymentState.toLowerCase().includes("verified")
  ).length;

  if (loading) {
    return <main className="min-h-screen bg-slate-950 p-8 text-white">Loading FTH orders...</main>;
  }

  if (accessDenied) {
    return <main className="min-h-screen bg-slate-950 p-8 text-white"><h1 className="text-2xl font-bold">Admin access required</h1><p className="mt-2 text-slate-400">Please sign in with an authorised FTH admin account.</p><Link href="/admin" className="mt-5 inline-block text-blue-300 underline">Return to Admin</Link></main>;
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-white sm:px-8">
      <div className="mx-auto max-w-[1500px]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[.18em] text-blue-400">Fidelity Traders Hub</p>
            <h1 className="mt-2 text-3xl font-black">Unified Orders</h1>
            <p className="mt-2 text-sm text-slate-400">TradingView, Prop Firm purchases, outside requests and payment review.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/admin" className="rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold hover:bg-slate-900">Admin Home</Link>
            <button onClick={() => window.location.reload()} className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold hover:bg-blue-500">Refresh orders</button>
          </div>
        </div>

        {error && <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">Some records could not be loaded: {error}</div>}

        <section className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["All product orders", orders.length, "Across the three order sources"],
            ["Payment review", paymentReview, "Deposits awaiting verification"],
            ["Needs delivery / action", needsDelivery, "Pending or processing fulfilment"],
            ["Admin amount verified", amountVerified, "Amount field marked by admin"],
          ].map(([label, value, note]) => (
            <div key={String(label)} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <p className="text-sm text-slate-400">{label}</p>
              <p className="mt-2 text-3xl font-black tabular-nums">{value}</p>
              <p className="mt-1 text-xs text-slate-500">{note}</p>
            </div>
          ))}
        </section>

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">All orders</h2>
              <p className="mt-1 text-xs text-slate-500">Payment and fulfilment are shown separately. An amount entered on an order is not proof of payment.</p>
            </div>
            <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-bold">{filteredOrders.length} shown</span>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search customer, email, order ID..." className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-blue-500" />
            <select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm"><option value="all">All products</option><option value="TradingView">TradingView</option><option value="Prop Firm">Prop Firm inventory</option><option value="Prop Firm Request">Outside Prop Firm requests</option></select>
            <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm"><option value="all">All payment states</option><option value="verified">Admin verified</option><option value="recorded">Amount recorded</option><option value="payment">Payment not confirmed</option></select>
            <select value={deliveryFilter} onChange={(event) => setDeliveryFilter(event.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm"><option value="all">All delivery states</option><option value="pending">Pending</option><option value="processing">Processing</option><option value="delivered">Delivered</option><option value="completed">Completed</option></select>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-500">
                <tr><th className="px-3 py-3">Customer</th><th className="px-3 py-3">Product</th><th className="px-3 py-3">Source</th><th className="px-3 py-3">Order amount</th><th className="px-3 py-3">Payment record</th><th className="px-3 py-3">Delivery</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">Order ID</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredOrders.map((order) => (
                  <tr key={order.source + order.id} className="align-top hover:bg-slate-800/40">
                    <td className="px-3 py-4"><p className="font-bold">{order.customerName}</p><p className="mt-1 text-xs text-slate-500">{order.email || order.customerId}</p></td>
                    <td className="max-w-[260px] px-3 py-4 font-semibold">{order.product}</td>
                    <td className="px-3 py-4 text-slate-300">{order.source}</td>
                    <td className="px-3 py-4 font-bold">{money(order.amount, order.currency)}</td>
                    <td className="px-3 py-4"><span className={`inline-flex rounded-full border px-2.5 py-1 text-xs capitalize ${statusTone(order.paymentState)}`}>{order.paymentState}</span></td>
                    <td className="px-3 py-4"><span className={`inline-flex rounded-full border px-2.5 py-1 text-xs capitalize ${statusTone(order.deliveryState)}`}>{order.deliveryState}</span></td>
                    <td className="whitespace-nowrap px-3 py-4 text-xs text-slate-400">{order.createdAt ? new Date(order.createdAt).toLocaleString() : "—"}</td>
                    <td className="max-w-[150px] break-all px-3 py-4 font-mono text-[11px] text-slate-500">{order.id}</td>
                  </tr>
                ))}
                {filteredOrders.length === 0 && <tr><td colSpan={8} className="px-3 py-12 text-center text-slate-500">No matching orders found.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl font-bold">Payment verification queue</h2><p className="mt-1 text-xs text-slate-500">These are deposit records, not extra product orders. Use the Payments & Deposits workspace to approve or reject them.</p></div>
            <Link href="/admin" className="text-sm font-bold text-blue-300 underline">Open payment workspace</Link>
          </div>
          <div className="mt-4 space-y-3">
            {deposits.filter((deposit) => ["pending", "awaiting_verification"].includes(String(deposit.status || "").toLowerCase())).slice(0, 20).map((deposit) => (
              <div key={deposit.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4">
                <div><p className="font-bold">{deposit.purpose || deposit.payment_purpose || deposit.description || "Payment submitted"}</p><p className="mt-1 text-xs text-slate-500">Reference: {deposit.payment_reference || deposit.reference || deposit.id}</p></div>
                <div className="text-right"><p className="font-bold">{money(Number(deposit.amount ?? deposit.amount_requested ?? 0), deposit.currency || "NGN")}</p><span className={`mt-1 inline-flex rounded-full border px-2 py-1 text-xs capitalize ${statusTone(String(deposit.status))}`}>{readable(deposit.status)}</span></div>
              </div>
            ))}
            {paymentReview === 0 && <p className="py-6 text-center text-sm text-slate-500">No deposits currently awaiting verification.</p>}
          </div>
        </section>
      </div>
    </main>
  );
}
