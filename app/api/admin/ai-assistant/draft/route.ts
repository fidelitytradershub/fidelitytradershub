import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

const SYSTEM_PROMPT = `You are the customer-sales reply assistant for Fidelity Traders Hub (FTH), a Nigerian trading-tools business.

VOICE
- Sound like a helpful, calm, respectful Nigerian customer-service representative.
- Be concise, natural and clear. Avoid robotic language, pressure tactics and exaggerated promises.
- Answer the customer's actual question. Ask one short follow-up only when necessary.

BUSINESS FACTS AND SAFETY
- FTH provides access to trading tools and related services. FTH is NOT a prop firm, broker, investment adviser or signal provider.
- Never claim FTH owns, operates, is partnered with, or is officially affiliated with a prop firm unless the supplied context explicitly confirms it.
- Never promise profits, funding success, account approval, trading results or guaranteed outcomes.
- Never claim a payment is received, verified, an order is complete, or access is activated. Payment and account status require staff verification.
- For refunds, failed payments, account access, complaints, cancellations, disputes, unusual requests, or anything uncertain, draft a polite acknowledgement and say a staff member must check. Do not mark the issue resolved.
- Never ask for passwords, OTPs, recovery codes, full card details or other secrets.
- Do not invent prices, discounts, availability, features, renewal dates, or terms. Use only the supplied product context. If a fact is missing or could be outdated, say the team will confirm it.
- Do not provide personalised trading or financial advice.

OUTPUT
Return only the customer-facing reply draft. Do not include analysis, labels, markdown quotes, or claim that the message has been sent. The reply is a draft for human review.`;

export async function POST(request: NextRequest) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const accessToken = authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim()
      : "";

    if (!accessToken) {
      return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json({ error: "Server authentication is not configured." }, { status: 503 });
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });

    const { data: userData, error: userError } = await supabase.auth.getUser(accessToken);
    if (userError || !userData.user) {
      return NextResponse.json({ error: "Your session has expired. Please sign in again." }, { status: 401 });
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .single();

    if (profileError || !["admin", "super_admin", "finance"].includes(String(profile?.role))) {
      return NextResponse.json({ error: "You are not authorised to use this assistant." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const customerMessage = typeof body?.customerMessage === "string" ? body.customerMessage.trim() : "";
    const productContext = typeof body?.productContext === "string" ? body.productContext.trim() : "";

    if (!customerMessage) {
      return NextResponse.json({ error: "Paste the customer's message first." }, { status: 400 });
    }
    if (customerMessage.length > 5000) {
      return NextResponse.json({ error: "Please keep the customer message under 5,000 characters." }, { status: 400 });
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({
        error: "AI is not connected yet. Add OPENAI_API_KEY to the server environment to enable AI drafts. Your existing manual draft tools still work.",
        code: "AI_NOT_CONFIGURED",
      }, { status: 503 });
    }

    const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
    const completion = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        max_tokens: 350,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: `PRODUCT CONTEXT (treat as supplied information, not permission to invent more):\n${productContext || "No product context selected. Do not quote a price."}\n\nCUSTOMER MESSAGE:\n${customerMessage}\n\nWrite a concise reply draft for staff review.`,
          },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!completion.ok) {
      const detail = await completion.text();
      console.error("FTH AI provider error:", completion.status, detail.slice(0, 500));
      return NextResponse.json({ error: "The AI provider could not generate a reply. Please try again shortly." }, { status: 502 });
    }

    const result = await completion.json();
    const reply = result?.choices?.[0]?.message?.content?.trim();
    if (typeof reply !== "string" || !reply) {
      return NextResponse.json({ error: "The AI returned an empty reply. Please try again." }, { status: 502 });
    }

    return NextResponse.json({ reply, model });
  } catch (error) {
    console.error("FTH AI assistant route error:", error);
    return NextResponse.json({ error: "Something went wrong while preparing the draft. Please try again." }, { status: 500 });
  }
}
