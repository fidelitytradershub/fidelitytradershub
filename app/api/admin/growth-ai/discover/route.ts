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

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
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

function platformFromUrl(value: string): Platform | null {
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    if (host === "x.com" || host === "twitter.com") return "x";
    if (host === "reddit.com" || host.endsWith(".reddit.com")) return "reddit";
    if (host === "youtube.com" || host === "youtu.be" || host.endsWith(".youtube.com")) return "youtube";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.watch") return "facebook";
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
    return null;
  } catch {
    return null;
  }
}

function isPublicPostOrProfile(value: string, platform: Platform): boolean {
  try {
    const path = new URL(value).pathname.toLowerCase();
    if (platform === "x") return /\/status\/\d+/.test(path);
    if (platform === "reddit") return /\/comments\//.test(path) || /\/r\/[^/]+\/?$/.test(path) || /\/user\/[^/]+/.test(path);
    if (platform === "youtube") return path === "/watch" || /^\/@[^/]+/.test(path) || /\/(channel|c)\/[^/]+/.test(path);
    if (platform === "instagram") return /\/(p|reel|tv)\//.test(path) || /^\/[a-z0-9._]+\/$/.test(path);
    if (platform === "facebook") return /\/(posts|videos|permalink\.php|groups)\//.test(path) || /permalink\.php/.test(path);
    if (platform === "tiktok") return /\/video\/\d+/.test(path) || /^\/@[^/]+\/?$/.test(path);
    return false;
  } catch {
    return false;
  }
}

function classifyProspect(url: string, platform: Platform, title: string, description: string): ProspectResult | null {
  const text = (title + " " + description).toLowerCase();
  const hasPropSignal = /prop[ -]?firms?|funded account|funded trader|funding challenge|challenge account/.test(text);
  const hasTradingViewSignal = /tradingview/.test(text);
  const hasToolSignal = /forex trading tools?|trading journal|charting platform/.test(text);
  const hasForexSignal = /forex|fx trader|currency trader|foreign exchange/.test(text);
  const promotionalSignal =
    /(click|tap).{0,25}(link|bio)|link in bio|use (my|our) (code|referral)|discount code|promo code|sign up now|register now|join (my|our|the) (prop firm|challenge|team)|we offer|our prop firm|instant funded account|funded accounts? (available|starting|from)|limited[- ]time offer|buy now|dm me|message me|apply now|book a call/.test(text);
  const buyerIntentSignal =
    /looking for|seeking|need|recommend|which (prop|firm|account|platform)|anyone tried|where can i|how do i|can someone|does anyone|any suggestions|any recommendations|is there (a|any)|compare|alternatives|want to get funded|trying to get funded|trying to find|looking to subscribe/.test(text);

  if (promotionalSignal) return null;
  if (!buyerIntentSignal) return null;
  if (!hasPropSignal && !hasTradingViewSignal && !hasToolSignal) return null;
  if (!hasForexSignal && !hasPropSignal && !hasTradingViewSignal) return null;
  if (!isPublicPostOrProfile(url, platform)) return null;

  const productInterest: ProductInterest =
    hasPropSignal && hasTradingViewSignal ? "both" :
    hasPropSignal ? "prop_firm" :
    hasTradingViewSignal ? "tradingview" : "unknown";

  const seekingFunding = hasPropSignal && /looking for|seeking|need|recommend|which|anyone tried|where can i|how do i|get funded|want to/.test(text);
  const intentSignal: IntentSignal = seekingFunding ? "seeking_funding" :
    hasPropSignal ? "discussing_prop_firms" :
    hasTradingViewSignal ? "interested_in_tradingview" :
    hasToolSignal ? "trading_tools" : "unclear";

  let prospectType: ProspectType = "individual_trader";
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (platform === "reddit" && /^\/r\//.test(pathname)) prospectType = "trading_community";
    else if (platform === "youtube" && (/^\/@/.test(pathname) || /\/(channel|c)\//.test(pathname))) prospectType = "creator_or_educator";
  } catch {
    // Keep the conservative individual label only when the URL is valid.
  }

  return {
    display_name: title.trim().slice(0, 140) || "Public forex-trading post",
    prospect_type: prospectType,
    platform,
    source_url: url,
    product_interest: productInterest,
    intent_signal: intentSignal,
    relevance_reason: (description.trim() || title.trim() || "Public result matched the requested forex-trading signals.").slice(0, 700),
  };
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

    // Protect the keyless free search tier from rapid repeat clicks.
    if (!isCronRequest) {
      const cooldownSince = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: recentRuns, error: recentRunsError } = await userClient
        .from("fth_growth_discovery_runs")
        .select("created_at")
        .gte("created_at", cooldownSince)
        .order("created_at", { ascending: false })
        .limit(1);
      if (recentRunsError) return jsonError("Could not check the recent search history. Please try again later.", 503);
      if (recentRuns?.length) {
        return jsonError("To protect the free search allowance, wait 10 minutes between prospect searches.", 429);
      }
    }

    // Firecrawl supports keyless public web search with a free, IP-limited daily allowance.
    // No OpenAI tokens are used by this prospect-discovery request.
    const firecrawlResponse = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query + " Nigerian forex traders prop firm funded account TradingView public post",
        sources: ["web"],
        includeDomains: ["x.com", "twitter.com", "reddit.com", "youtube.com", "instagram.com", "facebook.com", "tiktok.com"],
        location: "Nigeria",
        limit: 5,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(45000),
    });

    const firecrawlPayload = await firecrawlResponse.json().catch(() => null);
    if (!firecrawlResponse.ok) {
      const providerMessage =
        isRecord(firecrawlPayload) && typeof firecrawlPayload.error === "string"
          ? firecrawlPayload.error
          : "";
      if (firecrawlResponse.status === 429) {
        return jsonError("The free public-search allowance is temporarily limited. Please wait before trying again.", 429);
      }
      return jsonError(
        providerMessage ? "Public search error: " + providerMessage.slice(0, 180) : "Public search could not complete. Please try again later.",
        502
      );
    }

    if (!isRecord(firecrawlPayload) || firecrawlPayload.success !== true || !isRecord(firecrawlPayload.data)) {
      return jsonError("The public-search provider returned an unreadable response.", 502);
    }

    const rawResults = Array.isArray(firecrawlPayload.data.web) ? firecrawlPayload.data.web : [];
    const valid: Array<ProspectResult & { source_title: string }> = [];
    const seen = new Set<string>();

    for (const raw of rawResults) {
      if (!isRecord(raw) || typeof raw.url !== "string") continue;
      const sourceKey = normalizeUrl(raw.url);
      if (!sourceKey || seen.has(sourceKey)) continue;
      const platform = platformFromUrl(raw.url);
      if (!platform) continue;
      const title = typeof raw.title === "string" ? raw.title : "";
      const description = typeof raw.description === "string" ? raw.description : "";
      const prospect = classifyProspect(raw.url, platform, title, description);
      if (!prospect) continue;

      seen.add(sourceKey);
      valid.push({
        ...prospect,
        source_url: raw.url,
        source_title: title.slice(0, 240) || raw.url,
      });
      if (valid.length >= 3) break;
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
