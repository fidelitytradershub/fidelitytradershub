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

type AudienceCategory = "forex_profile" | "forex_conversation" | "influencer_audience" | "trading_community" | "trading_tools_interest";
type ProspectResult = {
  display_name: string;
  prospect_type: ProspectType | "forex_interested_person";
  platform: Platform;
  source_url: string;
  product_interest: ProductInterest;
  intent_signal: IntentSignal;
  audience_category: AudienceCategory;
  audience_score: number;
  evidence_signals: string[];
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

function publicPageKind(value: string, platform: Platform): "profile" | "post" | "community" | null {
  try {
    const path = new URL(value).pathname.toLowerCase();
    if (platform === "x") {
      if (/\/status\/\d+/.test(path)) return "post";
      const handle = path.replace(/^\/|\/$/g, "");
      const reserved = new Set(["home","explore","search","notifications","messages","settings","compose","login","signup","i","share","hashtag"]);
      if (/^[a-z0-9_]{1,15}$/.test(handle) && !reserved.has(handle)) return "profile";
      return null;
    }
    if (platform === "reddit") {
      if (/\/comments\//.test(path)) return "post";
      if (/^\/r\/[^/]+\/?$/.test(path)) return "community";
      if (/^\/user\/[^/]+/.test(path)) return "profile";
      return null;
    }
    if (platform === "youtube") {
      if (path === "/watch" || /\/shorts\/[^/]+/.test(path)) return "post";
      if (/^\/@[^/]+/.test(path) || /\/(channel|c)\/[^/]+/.test(path)) return "profile";
      return null;
    }
    if (platform === "instagram") {
      if (/\/(p|reel|tv)\//.test(path)) return "post";
      if (/^\/[a-z0-9._]+\/?$/.test(path)) return "profile";
      return null;
    }
    if (platform === "facebook") {
      if (/\/(posts|videos|permalink\.php|groups)\//.test(path) || /permalink\.php/.test(path)) return "post";
      if (/^\/[a-z0-9._-]+\/?$/.test(path)) return "profile";
      return null;
    }
    if (platform === "tiktok") {
      if (/\/video\/\d+/.test(path)) return "post";
      if (/^\/@[^/]+\/?$/.test(path)) return "profile";
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

const FOREX_TERMS = /\bforex\b|#forex\b|\bfx trader\b|\bfx trading\b|foreign exchange|currency pairs?|\bpips?\b|\bxauusd\b|\bxau\/usd\b|\beurusd\b|\bgbpusd\b|\busdjpy\b|\beurgbp\b|\bgbpjpy\b|\bus30\b|\bnas100\b|\bgold trading\b|gold chart|price action|market structure|liquidity grab|liquidity sweep|candlestick|chart analysis|trading setup|trade setup|technical analysis|trading psychology|risk management|scalping|swing trading|funded trader|prop firm/i;
const DIRECT_FOREX_IDENTITY = /\bforex trader\b|\bfx trader\b|\bforex scalper\b|\bforex analyst\b|\bforex mentor\b|\bforex educator\b/i;
const INSTRUMENT_TERMS = /\bxauusd\b|\bxau\/usd\b|\beurusd\b|\bgbpusd\b|\busdjpy\b|\beurgbp\b|\bgbpjpy\b|\bus30\b|\bnas100\b|\bgold trading\b/i;
const TECHNICAL_TERMS = /price action|market structure|liquidity|candlestick|chart analysis|trading setup|technical analysis|trading psychology|risk management|scalping|swing trading/i;
const NIGERIA_TERMS = /\bnigeria\b|\bnigerian\b|\bnaija\b|\bnaijafx\b|\bngn\b|\blagos\b|\babuja\b|\bkano\b|\bport harcourt\b/i;
const PROMOTIONAL_TERMS = /click (the )?link in (my|our|the) bio|link in bio|use (my|our) (code|referral)|discount code|promo code|we offer (prop|funded)|our prop firm|instant funded account got you covered|buy now|limited[- ]time offer|dm me for (an account|funding|discount)|message me for (an account|funding)/i;

function productInterestFromText(text: string): ProductInterest {
  const lower = text.toLowerCase();
  const prop = /prop[ -]?firms?|funded account|funded trader|funding challenge|challenge account/.test(lower);
  const tradingview = /tradingview/.test(lower);
  return prop && tradingview ? "both" : prop ? "prop_firm" : tradingview ? "tradingview" : "unknown";
}

function scoreForexAudience(text: string, pageKind: "profile" | "post" | "community", category: AudienceCategory) {
  const evidence: string[] = [];
  let score = 0;
  if (pageKind === "profile" && FOREX_TERMS.test(text)) {
    score += 45;
    evidence.push("Public profile or bio contains forex/trading language");
  }
  if (pageKind === "post" && FOREX_TERMS.test(text)) {
    score += 38;
    evidence.push("Public post contains a forex-related conversation signal");
  }
  if (pageKind === "community") {
    score += 30;
    evidence.push("Public page is a trading-related community");
  }
  if (DIRECT_FOREX_IDENTITY.test(text)) {
    score += 20;
    evidence.push("Uses a direct forex-trader identity");
  }
  if (INSTRUMENT_TERMS.test(text)) {
    score += 12;
    evidence.push("Mentions a forex pair, gold or commonly traded CFD instrument");
  }
  if (TECHNICAL_TERMS.test(text)) {
    score += 8;
    evidence.push("Mentions trading analysis, setups or trading practice");
  }
  if (NIGERIA_TERMS.test(text)) {
    score += 10;
    evidence.push("Contains a Nigeria-related public location or language signal");
  }
  if (productInterestFromText(text) !== "unknown") {
    score += 7;
    evidence.push("Shows interest in an FTH product category");
  }
  if (category === "influencer_audience") {
    score = Math.max(score, 60);
    evidence.push("Publicly replied within a selected forex educator's conversation");
  }
  return { score: Math.min(100, score), evidence };
}

function classifyPublicResult(url: string, platform: Platform, title: string, description: string): (ProspectResult & { source_title: string }) | null {
  const pageKind = publicPageKind(url, platform);
  if (!pageKind) return null;
  const text = (title + " " + description).trim();
  if (!text || PROMOTIONAL_TERMS.test(text) || !FOREX_TERMS.test(text)) return null;

  const category: AudienceCategory =
    pageKind === "community" ? "trading_community" :
    pageKind === "profile" ? "forex_profile" :
    productInterestFromText(text) !== "unknown" ? "trading_tools_interest" :
    "forex_conversation";
  const scored = scoreForexAudience(text, pageKind, category);
  if (scored.score < 35) return null;

  let prospectType: ProspectResult["prospect_type"] = "forex_interested_person";
  if (DIRECT_FOREX_IDENTITY.test(text)) prospectType = "individual_trader";
  if (pageKind === "community") prospectType = "trading_community";
  if (platform === "youtube" && pageKind === "profile") prospectType = "creator_or_educator";

  const productInterest = productInterestFromText(text);
  const intentSignal: IntentSignal =
    productInterest === "prop_firm" || productInterest === "both" ? "discussing_prop_firms" :
    productInterest === "tradingview" ? "interested_in_tradingview" :
    TECHNICAL_TERMS.test(text) ? "trading_tools" : "unclear";
  const evidence = scored.evidence.length ? scored.evidence : ["Public forex-related content matched the audience criteria"];

  return {
    display_name: title.trim().slice(0, 140) || new URL(url).pathname.replaceAll("/", "") || "Public forex-interested profile",
    prospect_type: prospectType,
    platform,
    source_url: url,
    product_interest: productInterest,
    intent_signal: intentSignal,
    audience_category: category,
    audience_score: scored.score,
    evidence_signals: evidence,
    relevance_reason: (evidence.join("; ") + ". This indicates forex interest, not confirmed trader status or buying intent.").slice(0, 700),
    source_title: title.slice(0, 240) || url,
  };
}

function cleanXHandle(value: string) {
  return value.trim().replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 15);
}

async function xApiRequest(url: URL, bearerToken: string) {
  const response = await fetch(url.toString(), {
    headers: { Authorization: "Bearer " + bearerToken },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = isRecord(payload) && typeof payload.detail === "string" ? payload.detail : "";
    throw new Error("X API returned " + response.status + (detail ? ": " + detail.slice(0, 160) : "."));
  }
  if (!isRecord(payload)) throw new Error("X API returned an unreadable response.");
  return payload;
}

async function discoverXReplies(handles: string[], bearerToken: string) {
  const results: Array<ProspectResult & { source_title: string }> = [];
  let accountsChecked = 0;
  let postsChecked = 0;
  let repliesSeen = 0;
  let repliesSkipped = 0;
  for (const handle of handles.slice(0, 3)) {
    try {
      const userUrl = new URL("https://api.x.com/2/users/by/username/" + encodeURIComponent(handle));
      userUrl.searchParams.set("user.fields", "description,location,public_metrics,verified");
      const userPayload = await xApiRequest(userUrl, bearerToken);
      const user = isRecord(userPayload.data) ? userPayload.data : null;
      if (!user || typeof user.id !== "string" || typeof user.username !== "string") continue;
      accountsChecked += 1;

      const timelineUrl = new URL("https://api.x.com/2/users/" + encodeURIComponent(user.id) + "/tweets");
      timelineUrl.searchParams.set("max_results", "5");
      timelineUrl.searchParams.set("exclude", "replies,retweets");
      timelineUrl.searchParams.set("tweet.fields", "created_at,conversation_id,public_metrics");
      const timelinePayload = await xApiRequest(timelineUrl, bearerToken);
      const posts = Array.isArray(timelinePayload.data) ? timelinePayload.data.filter(isRecord).slice(0, 2) : [];

      for (const parentPost of posts) {
        if (typeof parentPost.id !== "string") continue;
        postsChecked += 1;
        const replyUrl = new URL("https://api.x.com/2/tweets/search/recent");
        replyUrl.searchParams.set("query", "conversation_id:" + parentPost.id + " -from:" + user.username + " -is:retweet");
        replyUrl.searchParams.set("max_results", "100");
        replyUrl.searchParams.set("tweet.fields", "author_id,conversation_id,created_at,referenced_tweets");
        replyUrl.searchParams.set("expansions", "author_id");
        replyUrl.searchParams.set("user.fields", "username,name,description,location,public_metrics");
        const replyPayload = await xApiRequest(replyUrl, bearerToken);
        const replies = Array.isArray(replyPayload.data) ? replyPayload.data.filter(isRecord) : [];
        const includedUsers = isRecord(replyPayload.includes) && Array.isArray(replyPayload.includes.users)
          ? replyPayload.includes.users.filter(isRecord) : [];
        const usersById = new Map<string, Record<string, unknown>>();
        for (const included of includedUsers) if (typeof included.id === "string") usersById.set(included.id, included);

        for (const reply of replies) {
          if (typeof reply.id !== "string" || typeof reply.author_id !== "string" || reply.id === parentPost.id) continue;
          const refs = Array.isArray(reply.referenced_tweets) ? reply.referenced_tweets.filter(isRecord) : [];
          if (!refs.some((item) => item.type === "replied_to")) continue;
          const commenter = usersById.get(reply.author_id);
          if (!commenter || typeof commenter.username !== "string" || commenter.username.toLowerCase() === user.username.toLowerCase()) continue;
          repliesSeen += 1;
          const replyText = typeof reply.text === "string" ? reply.text : "";
          if (!replyText.trim() || PROMOTIONAL_TERMS.test(replyText)) {
            repliesSkipped += 1;
            continue;
          }

          const bio = typeof commenter.description === "string" ? commenter.description : "";
          const location = typeof commenter.location === "string" ? commenter.location : "";
          const parentText = typeof parentPost.text === "string" ? parentPost.text : "";
          const combined = replyText + " " + bio + " " + location + " " + parentText;
          const productInterest = productInterestFromText(combined);
          const evidence = [
            "Public reply to a post by @" + user.username,
            "Parent post is part of the selected forex educator conversation",
          ];
          if (FOREX_TERMS.test(bio)) evidence.push("Commenter's public bio contains forex/trading language");
          if (FOREX_TERMS.test(replyText)) evidence.push("Comment itself mentions forex or trading");
          if (NIGERIA_TERMS.test(bio + " " + location + " " + replyText)) evidence.push("Nigeria-related public profile or conversation signal");

          let score = 60;
          if (FOREX_TERMS.test(bio)) score += 20;
          if (FOREX_TERMS.test(replyText)) score += 10;
          if (NIGERIA_TERMS.test(bio + " " + location + " " + replyText)) score += 10;
          const commentUrl = "https://x.com/" + commenter.username + "/status/" + reply.id;
          const displayName = typeof commenter.name === "string" && commenter.name.trim()
            ? commenter.name.trim().slice(0, 120) + " (@" + commenter.username + ")"
            : "@" + commenter.username;
          const parentExcerpt = parentText.replace(/\s+/g, " ").slice(0, 160);
          const replyExcerpt = replyText.replace(/\s+/g, " ").slice(0, 220);

          results.push({
            display_name: displayName,
            prospect_type: "forex_interested_person",
            platform: "x",
            source_url: commentUrl,
            product_interest: productInterest,
            intent_signal: productInterest === "prop_firm" || productInterest === "both" ? "discussing_prop_firms" : productInterest === "tradingview" ? "interested_in_tradingview" : "community_or_partnership",
            audience_category: "influencer_audience",
            audience_score: Math.min(100, score),
            evidence_signals: evidence,
            relevance_reason: ("Commented publicly on @" + user.username + "'s forex discussion. Reply: “" + replyExcerpt + "” Parent post: “" + parentExcerpt + "”. This is a forex-audience signal, not confirmation that the person trades or is ready to buy.").slice(0, 700),
            source_title: ("Public reply under @" + user.username + ": " + parentExcerpt).slice(0, 240),
          });
        }
      }
    } catch {
      // A failing educator account must not stop the rest of discovery.
      continue;
    }
  }
  return { results, accountsChecked, postsChecked, repliesSeen, repliesSkipped };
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

    const envHandles = (process.env.FTH_X_INFLUENCER_HANDLES || "").split(",");
    const inputHandles = typeof body.influencerHandles === "string" ? body.influencerHandles.split(",") : [];
    const handles = [...new Set((inputHandles.length ? inputHandles : envHandles).map(cleanXHandle).filter(Boolean))].slice(0, 3);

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

    const webQuery = query + " Nigerian forex traders forex trading profiles public posts comments XAUUSD GBPUSD price action technical analysis trading setups public conversations";
    const firecrawlResponse = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: webQuery,
        sources: ["web"],
        includeDomains: ["x.com", "twitter.com", "reddit.com", "youtube.com", "instagram.com", "facebook.com", "tiktok.com"],
        location: "Nigeria",
        limit: 20,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(45000),
    });
    const firecrawlPayload = await firecrawlResponse.json().catch(() => null);
    if (!firecrawlResponse.ok) {
      if (firecrawlResponse.status === 429) return jsonError("The free public-search allowance is temporarily limited. Please wait before trying again.", 429);
      const providerMessage = isRecord(firecrawlPayload) && typeof firecrawlPayload.error === "string" ? firecrawlPayload.error : "";
      return jsonError(providerMessage ? "Public search error: " + providerMessage.slice(0, 180) : "Public search could not complete. Please try again later.", 502);
    }
    if (!isRecord(firecrawlPayload) || firecrawlPayload.success !== true || !isRecord(firecrawlPayload.data)) {
      return jsonError("The public-search provider returned an unreadable response.", 502);
    }

    const rawResults = Array.isArray(firecrawlPayload.data.web) ? firecrawlPayload.data.web : [];
    const valid: Array<ProspectResult & { source_title: string }> = [];
    const seen = new Set<string>();
    let supportedSocialUrls = 0;
    let publicProfilesOrPosts = 0;
    let forexRelevantResults = 0;
    let promotionalResultsSkipped = 0;

    for (const raw of rawResults) {
      if (!isRecord(raw) || typeof raw.url !== "string") continue;
      const sourceKey = normalizeUrl(raw.url);
      if (!sourceKey || seen.has(sourceKey)) continue;
      const platform = platformFromUrl(raw.url);
      if (!platform) continue;
      supportedSocialUrls += 1;
      if (!publicPageKind(raw.url, platform)) continue;
      publicProfilesOrPosts += 1;
      const title = typeof raw.title === "string" ? raw.title : "";
      const description = typeof raw.description === "string" ? raw.description : "";
      const combined = title + " " + description;
      if (PROMOTIONAL_TERMS.test(combined)) {
        promotionalResultsSkipped += 1;
        continue;
      }
      if (FOREX_TERMS.test(combined)) forexRelevantResults += 1;
      const prospect = classifyPublicResult(raw.url, platform, title, description);
      if (!prospect) continue;
      seen.add(sourceKey);
      valid.push(prospect);
    }

    const xBearerToken = process.env.X_API_BEARER_TOKEN;
    let xStats = { accountsChecked: 0, postsChecked: 0, repliesSeen: 0, repliesSkipped: 0, error: "" };
    if (xBearerToken && handles.length) {
      const xResult = await discoverXReplies(handles, xBearerToken);
      xStats = { ...xResult, error: "" };
      for (const prospect of xResult.results) {
        const sourceKey = normalizeUrl(prospect.source_url);
        if (!sourceKey || seen.has(sourceKey)) continue;
        seen.add(sourceKey);
        valid.push(prospect);
      }
    }

    const auditQuery = query + (handles.length ? " | X audience targets: " + handles.join(",") : "");
    const { data: run, error: runError } = await userClient
      .from("fth_growth_discovery_runs")
      .insert({
        search_query: auditQuery,
        status: "completed",
        candidate_count: valid.length,
        created_by: actorId,
      })
      .select("id")
      .single();
    if (runError || !run) return jsonError("The discovery database is not ready. Apply the FTH audience-discovery migration and try again.", 503);

    let savedCount = 0;
    if (valid.length) {
      const rows = valid.slice(0, 40).map((prospect) => ({
        run_id: run.id,
        display_name: prospect.display_name,
        prospect_type: prospect.prospect_type,
        platform: prospect.platform,
        source_url: prospect.source_url,
        source_title: prospect.source_title,
        product_interest: prospect.product_interest,
        intent_signal: prospect.intent_signal,
        audience_category: prospect.audience_category,
        audience_score: prospect.audience_score,
        evidence_signals: prospect.evidence_signals,
        relevance_reason: prospect.relevance_reason,
        created_by: actorId,
      }));
      const { data: saved, error: saveError } = await userClient
        .from("fth_growth_prospect_candidates")
        .upsert(rows, { onConflict: "source_url", ignoreDuplicates: true })
        .select("id");
      if (saveError) return jsonError("Prospects were found, but could not be saved. Apply the latest FTH audience-discovery migration.", 503);
      savedCount = saved?.length ?? 0;
    }

    const duplicatesSkipped = Math.max(0, valid.length - savedCount);
    const diagnostics = {
      webResultsReturned: rawResults.length,
      supportedSocialUrls,
      publicProfilesOrPosts,
      forexRelevantResults,
      promotionalResultsSkipped,
      qualifiedProspects: valid.length,
      newCandidatesSaved: savedCount,
      duplicatesSkipped,
      xApiConfigured: Boolean(xBearerToken),
      xTargetAccounts: handles.length,
      xAccountsChecked: xStats.accountsChecked,
      xPostsChecked: xStats.postsChecked,
      xRepliesSeen: xStats.repliesSeen,
      xRepliesSkipped: xStats.repliesSkipped,
      xApiError: xStats.error || null,
    };
    const message = savedCount
      ? "Discovery completed: " + rawResults.length + " web results checked; " + valid.length + " forex-audience prospects qualified; " + savedCount + " new candidates saved for review."
      : valid.length
        ? "Discovery found " + valid.length + " matching prospects, but they were already recorded. No duplicate records were added."
        : "Discovery checked " + rawResults.length + " web results and found no new candidates matching the broader forex-audience criteria. This does not mean there is no forex audience; public search indexing may be limited. Configure X API access and educator handles to inspect replies under selected X accounts.";
    return Response.json({
      runId: run.id,
      prospectsFound: valid.length,
      newCandidatesSaved: savedCount,
      duplicatesSkipped,
      diagnostics,
      message,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return jsonError("The web discovery search took too long. Narrow the search and try again.", 504);
    }
    return jsonError("Prospect discovery encountered an unexpected error. Please try again.", 500);
  }
}

const DEFAULT_DAILY_DISCOVERY_QUERY =
  "Find public profiles, posts and forex audience discussions from Nigerian forex-interested people. Include profiles mentioning forex or FX, conversations about currency pairs, XAUUSD, GBPUSD, price action, charts, technical analysis, trading psychology and learning forex. Do not require buying intent. Exclude vendors, paid promotions, referral posts and spam.";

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
    body: JSON.stringify({ query: DEFAULT_DAILY_DISCOVERY_QUERY, influencerHandles: process.env.FTH_X_INFLUENCER_HANDLES || "" }),
  });

  return POST(internalRequest);
}
