import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type ProspectType = "individual_trader" | "creator_or_educator" | "trading_community";
type Platform = "x" | "reddit" | "youtube" | "instagram" | "facebook" | "tiktok" | "website" | "other";
type ProductInterest = "prop_firm" | "tradingview" | "both" | "unknown";
type IntentSignal =
  | "seeking_funding"
  | "discussing_prop_firms"
  | "interested_in_tradingview"
  | "trading_tools"
  | "community_or_partnership"
  | "unclear";

type ProspectResult = {
  display_name: string;
  prospect_type: ProspectType;
  platform: Platform;
  source_url: string;
  product_interest: ProductInterest;
  intent_signal: IntentSignal;
  relevance_reason: string;
};

type Citation = { url: string; title: string };

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

function extractOutputText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const response = payload as {
    output_text?: unknown;
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof response.output_text === "string") return response.output_text.trim();

  const parts: string[] = [];
  for (const item of response.output ?? []) {
    if (item.type !== "message") continue;
    for (const content of item.content ?? []) {
      if (content.type === "output_text" && typeof content.text === "string") parts.push(content.text);
    }
  }
  return parts.join("\n").trim();
}

function extractCitations(payload: unknown): Citation[] {
  if (!payload || typeof payload !== "object") return [];
  const response = payload as {
    output?: Array<{
      type?: string;
      content?: Array<{
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    }>;
  };
  const citations = new Map<string, Citation>();
  for (const item of response.output ?? []) {
    if (item.type !== "message") continue;
    for (const content of item.content ?? []) {
      for (const annotation of content.annotations ?? []) {
        if (annotation.type !== "url_citation" || typeof annotation.url !== "string") continue;
        try {
          const parsed = new URL(annotation.url);
          if (parsed.protocol !== "https:") continue;
          const key = parsed.toString().replace(/\/$/, "").toLowerCase();
          citations.set(key, { url: parsed.toString(), title: String(annotation.title ?? "").slice(0, 240) });
        } catch {
          // Ignore malformed or non-URL citations.
        }
      }
    }
  }
  return [...citations.values()];
}

function normalizeUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    url.hash = "";
    return url.toString().replace(/\/$/, "").toLowerCase();
  } catch {
    return "";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") ?? "";
    const cronSecret = process.env.CRON_SECRET;
    const isCronRequest =
      request.headers.get("x-fth-growth-cron") === "1" &&
      Boolean(cronSecret) &&
      authorization === `Bearer ${cronSecret}`;
    const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (!isCronRequest && !accessToken) {
      return jsonError("Please sign in again to use prospect discovery.", 401);
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonError("The Supabase server connection is not configured.", 503);
    }
    if (isCronRequest && !serviceRoleKey) {
      return jsonError("Scheduled discovery needs SUPABASE_SERVICE_ROLE_KEY configured server-side.", 503);
    }

    const userClient = isCronRequest
      ? createClient(supabaseUrl, serviceRoleKey!, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : createClient(supabaseUrl, supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${accessToken}` } },
        });

    let actorId: string | null = null;
    if (!isCronRequest) {
      const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
      if (userError || !userData.user) return jsonError("Your session is no longer valid. Please sign in again.", 401);

      const { data: isAdmin, error: roleError } = await userClient.rpc("fth_lead_centre_is_admin");
      if (roleError || isAdmin !== true) return jsonError("You do not have permission to run prospect discovery.", 403);
      actorId = userData.user.id;
    }

    const body = await request.json().catch(() => null);
    if (!isRecord(body) || typeof body.query !== "string") return jsonError("Enter a prospect search description.", 400);
    const query = body.query.trim().slice(0, 450);
    if (query.length < 12) return jsonError("Add more detail to the prospect search.", 400);

    if (isCronRequest) {
      const utcDayStart = new Date();
      utcDayStart.setUTCHours(0, 0, 0, 0);
      const { data: previousRuns, error: previousRunsError } = await userClient
        .from("fth_growth_discovery_runs")
        .select("id")
        .eq("search_query", query)
        .gte("created_at", utcDayStart.toISOString())
        .limit(1);
      if (previousRunsError) return jsonError("Could not verify today's scheduled discovery run.", 503);
      if (previousRuns?.length) {
        return Response.json({ alreadyRanToday: true, message: "The scheduled FTH prospect search has already run today." });
      }
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return jsonError("AI is not connected. Add OPENAI_API_KEY to the website's server environment.", 503);

    const model = process.env.FTH_GROWTH_AI_DISCOVERY_MODEL || process.env.FTH_GROWTH_AI_MODEL || "gpt-6-luna";
    const prompt = [
      "Find publicly visible prospects relevant to Fidelity Traders Hub (FTH), a Nigerian provider of prop-firm challenge accounts, TradingView subscriptions and trading journal products.",
      `Search brief: ${query}`,
      "Search the live web. Return up to 8 distinct, evidence-backed public prospect candidates.",
      "Prioritise individuals who publicly self-identify as forex traders and public posts or profiles showing relevant buying signals: seeking a funded/prop-firm account, discussing prop-firm challenges, asking about TradingView, or looking for trading tools. Public trading educators and public communities may be returned separately as partnership or audience opportunities, not as confirmed buyers.",
      "Use only information visibly supported by a source returned by web search. source_url MUST exactly match a URL that you cite in the response. Never invent a person, handle, post, profile, source URL, buying signal or interest.",
      "Do not return email addresses, phone numbers, private contact details, private profiles, membership-only groups, or people whose age is unknown but who may be minors. Do not infer sensitive personal traits. Do not claim that a person wants to buy unless the public source clearly supports that signal.",
      "The results are research candidates for human review only. Do not draft or send messages. Recommend public engagement only where the source is an open public post and platform rules permit it; otherwise suggest an opt-in route or partnership approach.",
      "If there are not enough credible matches, return fewer results rather than padding the list. Use product_interest 'unknown' and intent_signal 'unclear' when the source does not support a stronger classification.",
    ].join("\n");

    const aiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        store: false,
        max_output_tokens: 2400,
        max_tool_calls: 4,
        tool_choice: "required",
        tools: [{ type: "web_search" }],
        input: prompt,
        text: {
          format: {
            type: "json_schema",
            name: "fth_public_prospect_candidates",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                prospects: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      display_name: { type: "string" },
                      prospect_type: { type: "string", enum: ["individual_trader", "creator_or_educator", "trading_community"] },
                      platform: { type: "string", enum: ["x", "reddit", "youtube", "instagram", "facebook", "tiktok", "website", "other"] },
                      source_url: { type: "string" },
                      product_interest: { type: "string", enum: ["prop_firm", "tradingview", "both", "unknown"] },
                      intent_signal: { type: "string", enum: ["seeking_funding", "discussing_prop_firms", "interested_in_tradingview", "trading_tools", "community_or_partnership", "unclear"] },
                      relevance_reason: { type: "string" },
                    },
                    required: ["display_name", "prospect_type", "platform", "source_url", "product_interest", "intent_signal", "relevance_reason"],
                  },
                },
              },
              required: ["prospects"],
            },
          },
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });

    const aiPayload = await aiResponse.json().catch(() => null);
    if (!aiResponse.ok) {
      const providerMessage =
        isRecord(aiPayload) && isRecord(aiPayload.error) && typeof aiPayload.error.message === "string"
          ? aiPayload.error.message
          : "";
      return jsonError(
        providerMessage ? `Web discovery error: ${providerMessage.slice(0, 220)}` : "Prospect discovery could not complete. Please try again.",
        502
      );
    }

    const outputText = extractOutputText(aiPayload);
    if (!outputText) return jsonError("The discovery search returned no structured results.", 502);

    let parsed: { prospects?: unknown };
    try {
      parsed = JSON.parse(outputText) as { prospects?: unknown };
    } catch {
      return jsonError("The discovery results could not be read. Please run the search again.", 502);
    }

    const citations = extractCitations(aiPayload);
    const citationByUrl = new Map(citations.map((citation) => [normalizeUrl(citation.url), citation]));
    const rawProspects = Array.isArray(parsed.prospects) ? parsed.prospects : [];
    const valid: Array<ProspectResult & { source_title: string }> = [];
    const seen = new Set<string>();

    for (const raw of rawProspects) {
      if (!isRecord(raw)) continue;
      const prospect = raw as unknown as ProspectResult;
      const sourceKey = typeof prospect.source_url === "string" ? normalizeUrl(prospect.source_url) : "";
      const citation = citationByUrl.get(sourceKey);
      if (!citation || seen.has(sourceKey)) continue;
      if (typeof prospect.display_name !== "string" || !prospect.display_name.trim()) continue;
      if (typeof prospect.relevance_reason !== "string" || !prospect.relevance_reason.trim()) continue;
      seen.add(sourceKey);
      valid.push({
        ...prospect,
        display_name: prospect.display_name.trim().slice(0, 140),
        relevance_reason: prospect.relevance_reason.trim().slice(0, 700),
        source_url: citation.url,
        source_title: citation.title || prospect.display_name.trim().slice(0, 140),
      });
    }

    const { data: run, error: runError } = await userClient
      .from("fth_growth_discovery_runs")
      .insert({
        search_query: query,
        status: "completed",
        candidate_count: valid.length,
        created_by: actorId,
      })
      .select("id")
      .single();

    if (runError || !run) {
      return jsonError("The discovery database is not ready. Apply the FTH Growth AI discovery migration and try again.", 503);
    }

    let savedCount = 0;
    if (valid.length) {
      const rows = valid.map((prospect) => ({
        run_id: run.id,
        display_name: prospect.display_name,
        prospect_type: prospect.prospect_type,
        platform: prospect.platform,
        source_url: prospect.source_url,
        source_title: prospect.source_title,
        product_interest: prospect.product_interest,
        intent_signal: prospect.intent_signal,
        relevance_reason: prospect.relevance_reason,
        created_by: actorId,
      }));
      const { data: saved, error: saveError } = await userClient
        .from("fth_growth_prospect_candidates")
        .upsert(rows, { onConflict: "source_url", ignoreDuplicates: true })
        .select("id");
      if (saveError) return jsonError("The prospects were found, but could not be saved to the Lead Centre.", 503);
      savedCount = saved?.length ?? 0;
    }

    return Response.json({
      runId: run.id,
      prospectsFound: valid.length,
      newCandidatesSaved: savedCount,
      duplicatesSkipped: Math.max(0, valid.length - savedCount),
      message: savedCount
        ? `Discovery completed. ${savedCount} new public-source candidate(s) are ready for review.`
        : "Discovery completed, but no new candidates passed source verification or all results were already recorded.",
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return jsonError("The web discovery search took too long. Narrow the search and try again.", 504);
    }
    return jsonError("Prospect discovery encountered an unexpected error. Please try again.", 500);
  }
}

const DEFAULT_DAILY_DISCOVERY_QUERY =
  "Scheduled daily FTH prospect discovery: find publicly visible Nigerian forex traders discussing prop firm funding, funded accounts, TradingView subscriptions, or trading tools. Prioritise recent, first-hand public posts with clear evidence. Return individual traders before creators or communities.";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) {
    return jsonError("Unauthorized scheduled discovery request.", 401);
  }

  const internalRequest = new Request(request.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      "x-fth-growth-cron": "1",
    },
    body: JSON.stringify({ query: DEFAULT_DAILY_DISCOVERY_QUERY }),
  });

  return POST(internalRequest);
}
