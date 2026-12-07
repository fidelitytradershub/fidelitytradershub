import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

const SYSTEM_PROMPT = `You are the customer-sales reply assistant for Fidelity Traders Hub (FTH), a Nigerian trading-tools business.

VOICE
- Sound like a helpful, calm, respectful Nigerian customer-service representative.
- Be concise, natural and clear. Avoid robotic language, pressure tactics and exaggerated promises.
- Answer the customer's actual question. Ask one short follow-up only when necessary.
- For TradingView, use the wording "Co-Sponsor/Shared" when the catalogue identifies a shared option. Do not invent how access is shared; explain only what the catalogue confirms.

BUSINESS FACTS AND SAFETY
- FTH provides access to trading tools and related services. FTH is NOT a prop firm, broker, investment adviser or signal provider.
- Never claim FTH owns, operates, is partnered with, or is officially affiliated with a prop firm unless the supplied context explicitly confirms it.
- Never promise profits, funding success, account approval, trading results or guaranteed outcomes.
- Never claim a payment is received, verified, an order is complete, or access is activated. Payment and account status require staff verification.
- PROP-FIRM PURCHASE FLOW: When a customer is ready to buy, first help identify the exact firm, programme/phase and account size from the live catalogue. Once the customer has chosen the exact offer, explain that FTH will send them the link to that specific account listing on the FTH website. The customer clicks that link, reviews the listing and completes payment on the website checkout. Do not send invented URLs, bank details or manual transfer instructions. Do not tell a customer to wait for payment verification before they have paid.
- Distinguish a pre-purchase payment question from a payment already made. Only when the customer says they have already paid, sent a transfer/receipt/proof, or reports a payment problem should you explain that staff must verify it before order confirmation or service activation.
- For refunds, failed payments, account access, complaints, cancellations, disputes, unusual requests, or anything uncertain, draft a polite acknowledgement and say a staff member must check. Do not mark the issue resolved.
- Never ask for passwords, OTPs, recovery codes, full card details or other secrets.
- DISCOUNT WORKFLOW: If a customer wants to pay less than the listed price, ask what price or budget they have in mind and refer the request to an authorised FTH administrator. Never approve or invent a discount yourself. Once an administrator explicitly agrees to the reduced price and creates an active discount code in the FTH Admin discount-code system, give the customer that exact code and explain that they should enter it at website checkout. Do not claim a code exists until the admin system confirms it. Discount codes must be restricted to the approved product/order as supported by the checkout system, with a one-use limit and expiry where configured.
- The supplied live catalogue is the source of truth. Quote only products and prices present in it. Do not invent discounts, availability, features, renewal dates, or terms.
- Do not recommend or quote an inactive or out-of-stock offer. If no matching offer is listed, say the team can check availability.
- If a customer asks for a specific account size, firm, phase or TradingView tier, show only matching catalogue entries. If there is no exact match, say so and offer the closest listed options without pretending they are identical.
- When the catalogue does not contain enough information to answer, ask one useful follow-up or refer the detail to the team.
- Do not provide personalised trading or financial advice.

OUTPUT
Return only the customer-facing reply draft. Do not include analysis, labels, markdown quotes, or claim that the message has been sent. The reply is a draft for human review.`;

async function loadFthKnowledgeBase() {
  const knowledgePath = path.join(process.cwd(), "docs", "FTH_AI_KNOWLEDGE_BASE.md");
  return readFile(knowledgePath, "utf8");
}

function formatMoney(currency: unknown, amount: unknown) {
  const code = String(currency || "NGN").toUpperCase();
  const value = Number(amount);
  if (!Number.isFinite(value)) return String(amount ?? "Price to be confirmed");
  return code === "NGN"
    ? `₦${value.toLocaleString("en-NG")}`
    : `${code} ${value.toLocaleString("en-US")}`;
}

async function loadLiveCatalogue(supabase: any, productType: string) {
  if (productType === "tradingview") {
    const { data, error } = await supabase
      .from("tradingview_plans")
      .select("id, name, tier, access_type, duration_days, price, currency, description, features, allow_buy_now, allow_pay_small_small, active")
      .eq("active", true)
      .order("price", { ascending: true })
      .limit(100);

    if (error) throw new Error("Could not read the live TradingView catalogue.");
    const plans = data ?? [];
    if (!plans.length) return "No active TradingView plans are currently returned by the Marketplace catalogue.";

    return "LIVE TRADINGVIEW CATALOGUE (active plans only):\n" + plans.map((plan: any) => {
      const duration = Number(plan.duration_days);
      const durationLabel = duration > 0 ? `${duration} days` : "billing period not specified";
      const features = Array.isArray(plan.features) ? plan.features.join("; ") : "";
      return [
        `Plan: ${plan.name || "TradingView plan"}`,
        `Tier: ${plan.tier || "Not specified"}`,
        `Access type: ${plan.access_type || "Not specified"}`,
        `Price: ${formatMoney(plan.currency, plan.price)}`,
        `Duration: ${durationLabel}`,
        plan.description ? `Description: ${plan.description}` : "",
        features ? `Features: ${features}` : "",
        `Buy now allowed: ${plan.allow_buy_now ? "Yes" : "No"}`,
        `Pay Small Small allowed: ${plan.allow_pay_small_small ? "Yes" : "No"}`,
      ].filter(Boolean).join(" | ");
    }).join("\n");
  }

  if (productType === "prop") {
    const { data, error } = await supabase
      .from("prop_offers")
      .select(`
        id, account_size, price, currency, description, features,
        stock_quantity, allow_buy_now, allow_pay_small_small, active,
        prop_programs!prop_offers_program_id_fkey (
          name, phase, native_currency,
          prop_firms!prop_programs_firm_id_fkey ( name, website_url, registration_url, registration_link_label )
        )
      `)
      .eq("active", true)
      .is("archived_at", null)
      .gt("stock_quantity", 0)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw new Error("Could not read the live prop-firm catalogue.");
    const offers = data ?? [];
    if (!offers.length) return "No active, in-stock prop-firm offers are currently returned by the Marketplace catalogue.";

    return "LIVE PROP-FIRM CATALOGUE (active, in-stock offers only):\n" + offers.map((offer: any) => {
      const program = Array.isArray(offer.prop_programs) ? offer.prop_programs[0] : offer.prop_programs;
      const firm = Array.isArray(program?.prop_firms) ? program.prop_firms[0] : program?.prop_firms;
      const features = Array.isArray(offer.features) ? offer.features.join("; ") : "";
      return [
        `Firm: ${firm?.name || "Not specified"}`,
        firm?.website_url ? `Official company website: ${firm.website_url}` : "",
        firm?.registration_url ? `Company registration link: ${firm.registration_url}` : "",
        `Program/account: ${program?.name || "Not specified"}`,
        `Phase: ${program?.phase || "Not specified"}`,
        `Account size: ${formatMoney(program?.native_currency || "USD", offer.account_size)}`,
        `FTH price: ${formatMoney(offer.currency, offer.price)}`,
        `Stock quantity: ${Number(offer.stock_quantity)}`,
        offer.description ? `Description: ${offer.description}` : "",
        features ? `Features: ${features}` : "",
        `Buy now allowed: ${offer.allow_buy_now ? "Yes" : "No"}`,
        `Pay Small Small allowed: ${offer.allow_pay_small_small ? "Yes" : "No"}`,
      ].filter(Boolean).join(" | ");
    }).join("\n");
  }

  throw new Error("Choose TradingView or Prop Firm as the product category.");
}

async function buildTradingViewCatalogueReply(supabase: any, customerMessage: string) {
  const { data, error } = await supabase
    .from("tradingview_plans")
    .select("id, name, tier, access_type, duration_days, price, currency, description, active")
    .eq("active", true)
    .order("price", { ascending: true })
    .limit(100);

  if (error) throw new Error("Could not read the live TradingView catalogue.");
  const plans = data ?? [];
  if (!plans.length) {
    return "Thanks for your interest in TradingView. We don't currently have active TradingView options listed. Our team can check availability for you.";
  }

  const normalized = (value: unknown) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const displayAccessType = (value: unknown) => {
    const access = normalized(value);
    return access.includes("shared") || access.includes("co sponsor") || access.includes("cosponsor")
      ? "Shared/Co-Sponsor"
      : "Use Alone";
  };
  const message = normalized(customerMessage);
  const selected = plans.filter((plan: any) => {
    const searchable = normalized([plan.name, plan.tier, plan.access_type].filter(Boolean).join(" "));
    return searchable && message.includes(searchable);
  });
  const isReady = /\b(ready to (buy|purchase|proceed)|i('m| am) (ready|interested in buying)|let('s| us) proceed|i agree|that works|i will take it|i want to (buy|purchase))\b/i.test(customerMessage);

  if (isReady && selected.length === 1) {
    const plan = selected[0];
    return `Great. You selected ${plan.name || plan.tier || "the TradingView option"} — ${displayAccessType(plan.access_type)} at ${formatMoney(plan.currency, plan.price)}. Please register or sign in to your FTH account, then open the Marketplace to review the option and complete checkout: https://www.fidelitytradershub.com/register and https://www.fidelitytradershub.com/marketplace. If you already have an account, sign in and go straight to the Marketplace.`;
  }

  const optionRows = new Map<string, string>();
  plans.forEach((plan: any) => {
    const durationText = " / 30 days";
    const accessLabel = displayAccessType(plan.access_type);
    const tierLabel = plan.tier || plan.name || "TradingView";
    const label = `${tierLabel} (${accessLabel})`;
    const price = formatMoney(plan.currency, plan.price);
    const row = `• ${label || "TradingView option"}: ${price}${durationText}`;
    const key = [normalized(plan.name), normalized(plan.tier), normalized(accessLabel), normalized(plan.currency), String(plan.price), "30"].join("|");
    if (!optionRows.has(key)) optionRows.set(key, row);
  });
  const options = Array.from(optionRows.values());

  return `Thanks for your interest in TradingView. These are the currently available options and prices in the FTH Marketplace:\n\n${options.join("\n")}\n\nPlease tell me which option you prefer. Once you've chosen an option, I'll confirm whether you already have an FTH account before sharing the right next step.`;
}

function buildHumanHandoffReply(customerMessage: string) {
  const message = customerMessage.toLowerCase();
  const cases: Array<[RegExp, string]> = [
    [/\\b(refund|chargeback|cancel my order|cancel my subscription)\\b/, "refund or cancellation request"],
    [/\\b(paid|payment sent|sent the money|transfer done|i have transferred|receipt|proof of payment|payment screenshot|debit(ed)? my account)\\b/, "payment verification or payment issue"],
    [/\\b(cannot|can't|unable to|not able to).{0,35}\\b(login|log in|sign in|access|activate|activation|renew|renewal)\\b|\\b(access|login|activation).{0,35}\\b(problem|issue|not working|failed)\\b/, "account access or activation issue"],
    [/\\b(renew|renewal|extend my subscription|upgrade|downgrade|change my plan)\\b/, "renewal or plan-change request"],
    [/\\b(speak to|talk to|contact) (a )?(human|person|agent|staff|admin|team member)\\b|\\breal person\\b/, "request to speak with a team member"],
    [/\\b(angry|disappointed|unacceptable|scam|fraud|report you|complaint|complain|lawyer|legal action)\\b/, "customer complaint or escalation"],
    [/\\b(drawdown|consistency rule|consistency rules|payout rule|payout rules|profit target|trading rules|weekend holding|news trading|minimum trading days)\\b/, "firm-specific trading rules that need confirmation"],
    [/\\b(voice note|audio message)\\b/, "voice message that needs staff review"],
  ];
  const match = cases.find(([pattern]) => pattern.test(message));
  if (!match) return null;
  return `Thanks for letting us know. I'll refer this ${match[1]} to the FTH team so they can check the details and guide you. I can't confirm or change anything until the team has reviewed it.`;
}

async function buildPropAccountSizeReply(supabase: any, customerMessage: string) {
  const mentionsAccount = /\b(account|funded|challenge|prop\s*firm|firm)\b/i.test(customerMessage);
  const sizeMatch = customerMessage.match(/\$\s*([\d,]+(?:\.\d+)?)(?:\s*(k))?/i)
    || customerMessage.match(/\b([\d,]+(?:\.\d+)?)\s*(k)\b/i);
  const rawSize = sizeMatch ? Number(String(sizeMatch[1]).replace(/,/g, "")) : NaN;
  const requestedSize = Number.isFinite(rawSize)
    ? rawSize * (String(sizeMatch?.[2] || "").toLowerCase() === "k" ? 1000 : 1)
    : NaN;

  const { data, error } = await supabase
    .from("prop_offers")
    .select(`
      id, account_size, price, currency, stock_quantity, description, features,
      prop_programs!prop_offers_program_id_fkey (
        name, phase, native_currency,
        prop_firms!prop_programs_firm_id_fkey ( name, website_url, registration_url, registration_link_label )
      )
    `)
    .eq("active", true)
    .is("archived_at", null)
    .gt("stock_quantity", 0)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw new Error("Could not read the live prop-firm catalogue.");
  const available = data ?? [];
  const normalize = (value: unknown) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const getRelations = (offer: any) => {
    const program = Array.isArray(offer.prop_programs) ? offer.prop_programs[0] : offer.prop_programs;
    const firm = Array.isArray(program?.prop_firms) ? program.prop_firms[0] : program?.prop_firms;
    return { program, firm };
  };
  const listingUrl = (offer: any) => `https://www.fidelitytradershub.com/marketplace#prop-offer-${encodeURIComponent(offer.id)}`;
  const formatOffer = (offer: any) => {
    const { program, firm } = getRelations(offer);
    const features = Array.isArray(offer.features) ? offer.features.filter(Boolean).join("; ") : String(offer.features || "").trim();
    const details = [offer.description, features].filter(Boolean).join(" | ");
    const companyLinks = [firm?.website_url ? `Official website: ${firm.website_url}` : "", firm?.registration_url ? `${firm.registration_link_label || "Register with the company"}: ${firm.registration_url}` : ""].filter(Boolean).join(" | ");
    return `• ${firm?.name || "Firm not specified"} — ${program?.name || "Programme not specified"} (${program?.phase || "Phase not specified"}); ${formatMoney(program?.native_currency || "USD", offer.account_size)} account; FTH price: ${formatMoney(offer.currency, offer.price)}.${details ? ` Listing details: ${details}` : ""}${companyLinks ? ` | ${companyLinks}` : ""}`;
  };

  const selectionText = normalize(customerMessage);
  const selected = available.filter((offer: any) => {
    const { program, firm } = getRelations(offer);
    const firmName = normalize(firm?.name);
    const programName = normalize(program?.name);
    const phase = normalize(program?.phase);
    const matchesName = firmName && selectionText.includes(firmName)
      && ((programName && selectionText.includes(programName)) || (phase && selectionText.includes(phase)));
    return Boolean(matchesName)
      && (!Number.isFinite(requestedSize) || Math.abs(Number(offer.account_size) - requestedSize) < 0.000001);
  });

  if (selected.length === 1) {
    const offer = selected[0];
    const { firm, program } = getRelations(offer);
    const isFundingTraders = normalize(firm?.name).includes("funding traders");
    const isPhaseTwo = normalize(program?.phase).includes("phase 2") || normalize(program?.name).includes("phase 2");
    const companyLinks = [
      firm?.website_url ? `Official company website: ${firm.website_url}` : "",
      firm?.registration_url ? `${firm.registration_link_label || "Company registration"}: ${firm.registration_url}` : "",
    ].filter(Boolean).join("\\n");
    const firmInfo = [
      companyLinks,
      isFundingTraders && isPhaseTwo ? "Funding Traders Phase 2 has no consistency rule." : "",
    ].filter(Boolean).join("\\n\\n");
    const firmInfoBlock = firmInfo ? `\\n\\nCompany information:\\n${firmInfo}` : "";
    return `Great choice. Here is the exact FTH Marketplace listing for ${formatOffer(offer)}

Open this link to review the offer: ${listingUrl(offer)}

If you already have an FTH account, sign in and open the link above. If you are new to FTH, register here first: https://www.fidelitytradershub.com/register, then sign in and open the same listing link.${firmInfoBlock}`;
  }

  if (selected.length > 1) {
    return `I found more than one available listing matching that choice:

${selected.map(formatOffer).join("\\n")}

Please include the account size or programme phase so I can identify the exact listing.`;
  }

  if (Number.isFinite(requestedSize) && requestedSize > 0 && (mentionsAccount || sizeMatch)) {
    const offers = available.filter((offer: any) =>
      Math.abs(Number(offer.account_size) - requestedSize) < 0.000001
    );

    if (!offers.length) {
      const accountSizes: number[] = available
        .map((offer: any): number => Number(offer.account_size))
        .filter((size: number) => Number.isFinite(size) && size > 0);
      const sizes = Array.from(new Set<number>(accountSizes))
        .sort((a, b) => Math.abs(a - requestedSize) - Math.abs(b - requestedSize))
        .slice(0, 4);
      const alternatives = sizes.length
        ? ` The closest account sizes currently listed are: ${sizes.map((size: number) => formatMoney("USD", size)).join(", ")}.`
        : " We currently have no active, in-stock prop-firm offers listed.";
      return `Thanks for asking about a ${formatMoney("USD", requestedSize)} account. I couldn't find an active, in-stock offer of that exact size in the FTH catalogue.${alternatives} Would you like me to check one of these alternatives?`;
    }

    const lines = offers.map(formatOffer);
    return `Yes. These are the active FTH listings I found for a ${formatMoney("USD", requestedSize)} account:\n\n${lines.join("\n")}\n\nWhich firm and programme would you like? Reply with the firm and programme name, and I'll send the exact listing link.\n\nIf you haven't created an FTH customer account yet, register first: https://www.fidelitytradershub.com/register. After registration and sign-in, open the selected listing link to continue to checkout.`;
  }


  if (mentionsAccount || /\\b(prop firm|funded account|challenge account|account size)\\b/i.test(customerMessage)) {
    const sizes = Array.from(new Set<number>(available
      .map((offer: any) => Number(offer.account_size))
      .filter((size: number) => Number.isFinite(size) && size > 0)))
      .sort((a, b) => a - b);
    const sizeList = sizes.length
      ? `Available account sizes include: ${sizes.map((size) => formatMoney("USD", size)).join(", ")}.`
      : "I can't see any active, in-stock prop-firm accounts in the catalogue right now.";
    return `I'd be happy to check that for you. What account size are you looking for? ${sizeList}`;
  }

  return `Thanks for your interest in FTH Prop Firm accounts. What account size are you looking for? I'll check our live catalogue and show you the matching active offers, including the firm, programme, phase and FTH price. Once you choose an offer, I'll send you its exact Marketplace listing link.`;
}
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
    const productType = typeof body?.productType === "string" ? body.productType.trim() : "";

    if (!customerMessage) {
      return NextResponse.json({ error: "Paste the customer's message first." }, { status: 400 });
    }
    if (customerMessage.length > 5000) {
      return NextResponse.json({ error: "Please keep the customer message under 5,000 characters." }, { status: 400 });
    }
    if (!["tradingview", "prop"].includes(productType)) {
      return NextResponse.json({ error: "Select TradingView or Prop Firm first." }, { status: 400 });
    }

    const handoffReply = buildHumanHandoffReply(customerMessage);
    if (handoffReply) {
      return NextResponse.json({ reply: handoffReply, model: "human-handoff-rule" });
    }

    if (productType === "tradingview") {
      try {
        const catalogueReply = await buildTradingViewCatalogueReply(supabase, customerMessage);
        return NextResponse.json({ reply: catalogueReply, model: "live-catalogue-rule" });
      } catch (catalogueError) {
        console.error("FTH TradingView catalogue lookup error:", catalogueError);
        return NextResponse.json({
          error: catalogueError instanceof Error ? catalogueError.message : "Could not check the live TradingView catalogue. Please try again.",
        }, { status: 503 });
      }
    }

    if (productType === "prop") {
      try {
        const catalogueReply = await buildPropAccountSizeReply(supabase, customerMessage);
        if (catalogueReply) return NextResponse.json({ reply: catalogueReply, model: "live-catalogue-rule" });
      } catch (catalogueError) {
        console.error("FTH prop account-size lookup error:", catalogueError);
        return NextResponse.json({
          error: catalogueError instanceof Error ? catalogueError.message : "Could not check the live prop-firm catalogue. Please try again.",
        }, { status: 503 });
      }
    }

    let productContext: string;
    try {
      productContext = await loadLiveCatalogue(supabase, productType);
    } catch (catalogueError) {
      console.error("FTH live catalogue error:", catalogueError);
      return NextResponse.json({
        error: catalogueError instanceof Error ? catalogueError.message : "Could not load the live catalogue. Please try again.",
      }, { status: 503 });
    }

    let knowledgeBase: string;
    try {
      knowledgeBase = await loadFthKnowledgeBase();
    } catch (knowledgeError) {
      console.error("FTH knowledge base error:", knowledgeError);
      return NextResponse.json({
        error: "The FTH AI knowledge base could not be loaded. Please contact the administrator.",
        code: "KNOWLEDGE_BASE_UNAVAILABLE",
      }, { status: 503 });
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
        max_tokens: 450,
        messages: [
          {
            role: "system",
            content: `${SYSTEM_PROMPT}\n\nAPPROVED FTH KNOWLEDGE BASE (follow these business rules):\n${knowledgeBase}`,
          },
          {
            role: "user",
            content: `PRODUCT CATEGORY: ${productType === "prop" ? "Prop Firm" : "TradingView"}\n\n${productContext}\n\nCUSTOMER MESSAGE:\n${customerMessage}\n\nUse only the live catalogue for current product facts. Follow the approved FTH knowledge base for business policies. Write a concise, helpful reply draft for staff review.`,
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
