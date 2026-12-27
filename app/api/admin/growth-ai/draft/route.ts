import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type LeadChannel = "public_social" | "whatsapp" | "email";
type LeadPurpose = "first_touch" | "reply" | "follow_up";
type ProductInterest = "prop_firm" | "tradingview" | "both" | "unknown";
type DraftResult = {
  qualification_score: number;
  qualification_reason: string;
  product_recommendation: ProductInterest;
  draft_text: string;
};

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

async function getAdminSupabase(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";

  if (!supabaseUrl || !supabaseAnonKey || !token) return null;

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData.user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", authData.user.id)
    .single();

  if (profileError || !["admin", "super_admin", "finance"].includes(profile?.role || "")) {
    return null;
  }
  return { supabase, user: authData.user };
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validChannel(value: unknown): value is LeadChannel {
  return value === "public_social" || value === "whatsapp" || value === "email";
}

function validPurpose(value: unknown): value is LeadPurpose {
  return value === "first_touch" || value === "reply" || value === "follow_up";
}

export async function POST(request: Request) {
  try {
    const auth = await getAdminSupabase(request);
    if (!auth) return jsonError("Admin access required.", 403);

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return jsonError("AI drafting is not configured yet. Add OPENAI_API_KEY to the Vercel server environment, then redeploy.", 503);
    }

    const body = await request.json().catch(() => null) as
      | { leadId?: unknown; channel?: unknown; purpose?: unknown; postContext?: unknown }
      | null;
    if (!body || !isUuid(body.leadId) || !validChannel(body.channel) || !validPurpose(body.purpose)) {
      return jsonError("Choose a valid prospect, channel and message purpose.", 400);
    }

    const postContext = cleanText(body.postContext, 3000);
    const { data: lead, error: leadError } = await auth.supabase
      .from("fth_leads")
      .select("id, full_name, social_handle, source, source_url, product_interest, status, whatsapp_opt_in, email_opt_in, phone, email")
      .eq("id", body.leadId)
      .single();

    if (leadError || !lead) return jsonError("Prospect not found or you do not have permission to view it.", 404);

    if (body.channel === "public_social") {
      if (!lead.source_url || !["x", "tiktok", "instagram", "facebook", "youtube"].includes(lead.source)) {
        return jsonError("A public social profile or post URL is required for public-social drafts.", 400);
      }
    } else if (body.channel === "whatsapp") {
      if (!lead.phone || !lead.whatsapp_opt_in) {
        return jsonError("A WhatsApp number and recorded WhatsApp opt-in are required before drafting this channel.", 403);
      }
    } else if (!lead.email || !lead.email_opt_in) {
      return jsonError("An email address and recorded email opt-in are required before drafting this channel.", 403);
    }

    if ((body.purpose === "reply" || body.purpose === "follow_up") && !postContext) {
      return jsonError("Add the public post, reply or conversation context so the draft is relevant.", 400);
    }

    const systemPrompt = [
      "You are the FTH Growth AI sales assistant for Fidelity Traders Hub, a Nigerian trading-tools and prop-firm vendor.",
      "Your task is to assess a prospect cautiously and write ONE short, respectful, natural message draft for a human to review.",
      "Return JSON only with qualification_score (integer 0-100), qualification_reason (short string), product_recommendation (prop_firm, tradingview, both, unknown), and draft_text (string).",
      "Do not claim guaranteed profits, guaranteed funding, trading success, risk-free results, or special approval. Never invent prices, discounts, account availability, product features, or customer history.",
      "Do not imply FTH has already spoken with the person. Do not pressure, deceive, shame, or use manipulative urgency.",
      "For a public-social channel, write a useful public reply to the supplied public post, not a cold private DM. Do not ask for personal contact details in public.",
      "For WhatsApp/email, assume the person has explicitly opted in; keep the message relevant to that permission and include an easy, polite opt-out sentence.",
      "Lead with helping the trader. Ask at most one clear question. Keep the draft concise (normally under 90 words).",
      "Qualification score must reflect evidence in the supplied public context and declared product interest, not assumptions about wealth, age, location or identity. If evidence is weak, keep the score low and recommendation unknown.",
      "Do not include phone numbers, email addresses, or other private contact data in the model output.",
    ].join(" ");

    const userPayload = {
      prospect_name_or_public_handle: cleanText(lead.social_handle || lead.full_name, 120),
      source: lead.source,
      public_source_url: lead.source_url,
      declared_product_interest: lead.product_interest,
      current_pipeline_status: lead.status,
      requested_channel: body.channel,
      message_purpose: body.purpose,
      public_post_or_conversation_context: postContext,
      fth_offer_priority: "Prop Firm accounts first; TradingView subscriptions second.",
      business: "Fidelity Traders Hub (FTH)",
      language: "Natural, clear English suitable for a Nigerian audience.",
    };

    const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
    const aiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_completion_tokens: 500,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "fth_lead_assessment",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                qualification_score: { type: "integer", minimum: 0, maximum: 100 },
                qualification_reason: { type: "string" },
                product_recommendation: { type: "string", enum: ["prop_firm", "tradingview", "both", "unknown"] },
                draft_text: { type: "string" },
              },
              required: ["qualification_score", "qualification_reason", "product_recommendation", "draft_text"],
            },
          },
        },
        messages: [
          { role: "system", content: systemPrompt + " Output valid JSON matching the requested schema." },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
      }),
      cache: "no-store",
    });

    if (!aiResponse.ok) {
      const details = await aiResponse.json().catch(() => null) as { error?: { message?: string } } | null;
      const message = details?.error?.message || "The AI provider could not generate a draft.";
      return jsonError(message, aiResponse.status === 429 ? 429 : 502);
    }

    const completion = await aiResponse.json() as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const raw = completion.choices?.[0]?.message?.content;
    if (!raw) return jsonError("The AI provider returned an empty draft. Please try again.", 502);

    let result: DraftResult;
    try {
      result = JSON.parse(raw) as DraftResult;
    } catch {
      return jsonError("The AI provider returned an unreadable result. Please try again.", 502);
    }

    const score = Math.max(0, Math.min(100, Math.round(Number(result.qualification_score) || 0)));
    const recommendation: ProductInterest = ["prop_firm", "tradingview", "both", "unknown"].includes(result.product_recommendation)
      ? result.product_recommendation
      : "unknown";
    const draftText = cleanText(result.draft_text, 1200);
    const reason = cleanText(result.qualification_reason, 500);
    if (!draftText) return jsonError("The AI provider returned an empty message. Please try again.", 502);

    const { data: savedDraft, error: saveError } = await auth.supabase
      .from("fth_lead_message_drafts")
      .insert({
        lead_id: lead.id,
        channel: body.channel,
        purpose: body.purpose,
        product_recommendation: recommendation,
        qualification_score: score,
        qualification_reason: reason,
        draft_text: draftText,
        status: "draft",
        created_by: auth.user.id,
      })
      .select("*")
      .single();

    if (saveError || !savedDraft) {
      return jsonError(saveError?.message || "Could not save the message draft.", 500);
    }

    return Response.json({ draft: savedDraft, model });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "AI draft generation failed.", 500);
  }
}
