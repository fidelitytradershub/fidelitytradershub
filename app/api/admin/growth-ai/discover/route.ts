import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type ProspectType = "individual_trader" | "forex_interested_person" | "creator_or_educator" | "trading_community";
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
  source_evidence_url?: string | null;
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
    score += 35;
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
  const errors: string[] = [];

  for (const handle of handles.slice(0, 3)) {
    try {
      const userUrl = new URL("https://api.x.com/2/users/by/username/" + encodeURIComponent(handle));
      userUrl.searchParams.set("user.fields", "description,location,public_metrics,verified");
      const userPayload = await xApiRequest(userUrl, bearerToken);
      const user = isRecord(userPayload.data) ? userPayload.data : null;
      if (!user || typeof user.id !== "string" || typeof user.username !== "string") {
        errors.push("Could not resolve @" + handle + " as a public X account.");
        continue;
      }
      accountsChecked += 1;

      // X documents the to: operator as replies to a user. Recent Search covers the last seven days.
      const replyUrl = new URL("https://api.x.com/2/tweets/search/recent");
      replyUrl.searchParams.set("query", "to:" + user.username + " -from:" + user.username + " -is:retweet");
      replyUrl.searchParams.set("max_results", "100");
      replyUrl.searchParams.set("tweet.fields", "author_id,conversation_id,created_at,in_reply_to_user_id,referenced_tweets,text");
      replyUrl.searchParams.set("expansions", "author_id");
      replyUrl.searchParams.set("user.fields", "username,name,description,location,public_metrics");
      const replyPayload = await xApiRequest(replyUrl, bearerToken);
      postsChecked += 1;

      const replies = Array.isArray(replyPayload.data) ? replyPayload.data.filter(isRecord) : [];
      const includedUsers = isRecord(replyPayload.includes) && Array.isArray(replyPayload.includes.users)
        ? replyPayload.includes.users.filter(isRecord)
        : [];
      const usersById = new Map<string, Record<string, unknown>>();
      for (const included of includedUsers) {
        if (typeof included.id === "string") usersById.set(included.id, included);
      }

      for (const reply of replies) {
        if (typeof reply.id !== "string" || typeof reply.author_id !== "string") continue;
        const references = Array.isArray(reply.referenced_tweets) ? reply.referenced_tweets.filter(isRecord) : [];
        const directlyRepliesToTarget = reply.in_reply_to_user_id === user.id;
        const hasReplyReference = references.some((item) => item.type === "replied_to");
        if (!directlyRepliesToTarget && !hasReplyReference) continue;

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
        const combined = replyText + " " + bio + " " + location;
        const productInterest = productInterestFromText(combined);
        const evidence = ["Public reply to the selected forex account @" + user.username];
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
        const replyExcerpt = replyText.replace(/\s+/g, " ").slice(0, 220);

        results.push({
          display_name: displayName,
          prospect_type: "forex_interested_person",
          platform: "x",
          source_url: "https://x.com/" + commenter.username,
          source_evidence_url: commentUrl,
          product_interest: productInterest,
          intent_signal: productInterest === "prop_firm" || productInterest === "both" ? "discussing_prop_firms" : productInterest === "tradingview" ? "interested_in_tradingview" : "community_or_partnership",
          audience_category: "influencer_audience",
          audience_score: Math.min(100, score),
          evidence_signals: evidence,
          relevance_reason: ("Publicly replied to @" + user.username + ". Reply: “" + replyExcerpt + "”. This is a forex-audience signal from the selected account's public conversation, not confirmation that the person trades or is ready to buy.").slice(0, 700),
          source_title: ("Public reply to @" + user.username + ": " + replyExcerpt).slice(0, 240),
        });
      }
    } catch (error) {
      errors.push("@" + handle + ": " + (error instanceof Error ? error.message.slice(0, 160) : "X search failed."));
    }
  }

  return { results, accountsChecked, postsChecked, repliesSeen, repliesSkipped, errors };
}



function extractYouTubeVideoId(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let id = "";
    if (host === "youtu.be") {
      id = url.pathname.replace(/^\/+/, "").split("/")[0] || "";
    } else if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      id = url.searchParams.get("v") || "";
      if (!id) {
        const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/);
        id = match?.[1] || "";
      }
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

type YouTubeSource = {
  videoId: string;
  url: string;
  title: string;
  description: string;
};

async function discoverYouTubeCommenters(sources: YouTubeSource[], apiKey: string) {
  const results: Array<ProspectResult & { source_title: string }> = [];
  let videosScanned = 0;
  let commentsScanned = 0;
  let commentersQualified = 0;
  let commentsSkipped = 0;
  const errors: string[] = [];

  for (const source of sources.slice(0, 3)) {
    try {
      const url = new URL("https://youtube.googleapis.com/youtube/v3/commentThreads");
      url.searchParams.set("part", "snippet,replies");
      url.searchParams.set("videoId", source.videoId);
      url.searchParams.set("maxResults", "50");
      url.searchParams.set("order", "relevance");
      url.searchParams.set("textFormat", "plainText");
      url.searchParams.set("key", apiKey);

      const response = await fetch(url.toString(), {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : "YouTube Data API request failed.";
        errors.push(source.title.slice(0, 80) + ": " + detail.slice(0, 140));
        continue;
      }
      if (!isRecord(payload)) {
        errors.push(source.title.slice(0, 80) + ": unreadable API response.");
        continue;
      }
      videosScanned += 1;

      const threads = Array.isArray(payload.items) ? payload.items.filter(isRecord) : [];
      for (const thread of threads) {
        const threadSnippet = isRecord(thread.snippet) ? thread.snippet : null;
        if (!threadSnippet) continue;
        const topLevel = isRecord(threadSnippet.topLevelComment) ? threadSnippet.topLevelComment : null;
        const comments: Array<Record<string, unknown>> = [];
        if (topLevel) comments.push(topLevel);
        const replies = isRecord(thread.replies) && Array.isArray(thread.replies.comments)
          ? thread.replies.comments.filter(isRecord)
          : [];
        comments.push(...replies);

        for (const comment of comments) {
          const snippet = isRecord(comment.snippet) ? comment.snippet : null;
          if (!snippet) continue;
          commentsScanned += 1;

          const commentId = typeof comment.id === "string" ? comment.id : "";
          const authorName = typeof snippet.authorDisplayName === "string" ? snippet.authorDisplayName.trim() : "";
          const authorChannelUrl = typeof snippet.authorChannelUrl === "string" ? snippet.authorChannelUrl : "";
          const authorChannelId = isRecord(snippet.authorChannelId) && typeof snippet.authorChannelId.value === "string"
            ? snippet.authorChannelId.value
            : "";
          const profileUrl = authorChannelUrl.startsWith("https://")
            ? authorChannelUrl
            : authorChannelId
              ? "https://www.youtube.com/channel/" + encodeURIComponent(authorChannelId)
              : "";
          const commentText = typeof snippet.textOriginal === "string"
            ? snippet.textOriginal
            : typeof snippet.textDisplay === "string"
              ? snippet.textDisplay.replace(/<[^>]*>/g, " ")
              : "";

          if (!commentId || !profileUrl || !commentText.trim() || PROMOTIONAL_TERMS.test(commentText)) {
            commentsSkipped += 1;
            continue;
          }

          const combined = commentText + " " + source.title + " " + source.description;
          const productInterest = productInterestFromText(combined);
          const evidence = ["Public comment on a forex-related YouTube video: " + source.title.slice(0, 120)];
          if (FOREX_TERMS.test(commentText)) evidence.push("Comment text itself mentions forex or trading");
          if (NIGERIA_TERMS.test(commentText + " " + source.title + " " + source.description)) {
            evidence.push("Contains a Nigeria-related public location or conversation signal");
          }
          if (productInterest !== "unknown") evidence.push("Comment or source mentions an FTH product category");

          let score = 55;
          if (FOREX_TERMS.test(commentText)) score += 20;
          if (NIGERIA_TERMS.test(commentText + " " + source.title + " " + source.description)) score += 15;
          if (productInterest !== "unknown") score += 10;

          const commentUrl = source.url + (source.url.includes("?") ? "&" : "?") + "lc=" + encodeURIComponent(commentId);
          const excerpt = commentText.replace(/\s+/g, " ").slice(0, 260);
          const locationNote = NIGERIA_TERMS.test(commentText + " " + source.title + " " + source.description)
            ? " A Nigeria-related signal is present, but location is not independently verified."
            : " The commenter’s country is not established by this comment.";

          results.push({
            display_name: authorName || "YouTube commenter",
            prospect_type: "forex_interested_person",
            platform: "youtube",
            source_url: profileUrl,
            source_evidence_url: commentUrl,
            product_interest: productInterest,
            intent_signal: productInterest === "prop_firm" || productInterest === "both"
              ? "discussing_prop_firms"
              : productInterest === "tradingview"
                ? "interested_in_tradingview"
                : "community_or_partnership",
            audience_category: "influencer_audience",
            audience_score: Math.min(100, score),
            evidence_signals: evidence,
            relevance_reason: ("Public commenter on “" + source.title + "”. Comment: “" + excerpt + "”." + locationNote + " This indicates interest in the forex conversation, not confirmed trader status or buying intent.").slice(0, 700),
            source_title: ("Comment on: " + source.title + " — " + excerpt).slice(0, 240),
          });
          commentersQualified += 1;
        }
      }
    } catch (error) {
      errors.push(source.title.slice(0, 80) + ": " + (error instanceof Error ? error.message.slice(0, 140) : "YouTube comments could not be read."));
    }
  }

  return { results, videosScanned, commentsScanned, commentersQualified, commentsSkipped, errors };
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
    const auditQuery = query + (handles.length ? " | X audience targets: " + handles.join(",") : "");

    if (isCronRequest) {
      const utcDayStart = new Date();
      utcDayStart.setUTCHours(0, 0, 0, 0);
      const { data: previousRuns, error: previousRunsError } = await userClient
        .from("fth_growth_discovery_runs")
        .select("id")
        .eq("search_query", auditQuery)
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
    const youtubeSources: YouTubeSource[] = [];
    const seenVideoIds = new Set<string>();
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
      const pageKind = publicPageKind(raw.url, platform);
      if (!pageKind) continue;
      publicProfilesOrPosts += 1;
      const title = typeof raw.title === "string" ? raw.title : "";
      const description = typeof raw.description === "string" ? raw.description : "";
      const combined = title + " " + description;
      if (PROMOTIONAL_TERMS.test(combined)) {
        promotionalResultsSkipped += 1;
        continue;
      }
      if (FOREX_TERMS.test(combined)) forexRelevantResults += 1;

      // YouTube videos are source material; only their public commenters can become person candidates.
      if (platform === "youtube" && pageKind === "post" && FOREX_TERMS.test(combined)) {
        const videoId = extractYouTubeVideoId(raw.url);
        if (videoId && !seenVideoIds.has(videoId)) {
          seenVideoIds.add(videoId);
          youtubeSources.push({ videoId, url: raw.url, title: title || "Forex-related YouTube video", description });
        }
        continue;
      }

      // Do not put videos, articles, or community pages themselves into the people queue.
      const prospect = classifyPublicResult(raw.url, platform, title, description);
      if (!prospect) continue;
      seen.add(normalizeUrl(prospect.source_url));
      valid.push(prospect);
    }

    const youtubeApiKey = process.env.YOUTUBE_API_KEY;
    let youtubeStats = {
      videosScanned: 0, commentsScanned: 0, commentersQualified: 0, commentsSkipped: 0, error: ""
    };
    if (youtubeApiKey && youtubeSources.length) {
      const youtubeResult = await discoverYouTubeCommenters(youtubeSources, youtubeApiKey);
      youtubeStats = {
        videosScanned: youtubeResult.videosScanned,
        commentsScanned: youtubeResult.commentsScanned,
        commentersQualified: youtubeResult.commentersQualified,
        commentsSkipped: youtubeResult.commentsSkipped,
        error: youtubeResult.errors.join("; ").slice(0, 300),
      };
      for (const prospect of youtubeResult.results) {
        const sourceKey = normalizeUrl(prospect.source_url);
        if (!sourceKey || seen.has(sourceKey)) continue;
        seen.add(sourceKey);
        valid.push(prospect);
      }
    }

    const xBearerToken = process.env.X_API_BEARER_TOKEN;
    let xStats = { accountsChecked: 0, postsChecked: 0, repliesSeen: 0, repliesSkipped: 0, error: "" };
    if (xBearerToken && handles.length) {
      const xResult = await discoverXReplies(handles, xBearerToken);
      xStats = {
        accountsChecked: xResult.accountsChecked,
        postsChecked: xResult.postsChecked,
        repliesSeen: xResult.repliesSeen,
        repliesSkipped: xResult.repliesSkipped,
        error: xResult.errors.join("; ").slice(0, 220),
      };
      for (const prospect of xResult.results) {
        const sourceKey = normalizeUrl(prospect.source_url);
        if (!sourceKey || seen.has(sourceKey)) continue;
        seen.add(sourceKey);
        valid.push(prospect);
      }
    }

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
        source_evidence_url: prospect.source_evidence_url || null,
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
      youtubeApiConfigured: Boolean(youtubeApiKey),
      youtubeVideoSourcesFound: youtubeSources.length,
      youtubeVideosScanned: youtubeStats.videosScanned,
      youtubeCommentsScanned: youtubeStats.commentsScanned,
      youtubeCommentersQualified: youtubeStats.commentersQualified,
      youtubeCommentsSkipped: youtubeStats.commentsSkipped,
      youtubeApiError: youtubeStats.error || null,
    };
    const message = savedCount
      ? "Discovery completed: " + rawResults.length + " web results checked; " + valid.length + " forex-audience prospects qualified; " + savedCount + " new candidates saved for review."
      : valid.length
        ? "Discovery found " + valid.length + " matching prospects, but they were already recorded. No duplicate records were added."
        : "Discovery checked " + rawResults.length + " public web results. No new people were saved from the current indexed results. Configure YOUTUBE_API_KEY to inspect commenters on relevant YouTube videos and X_API_BEARER_TOKEN plus educator handles to inspect public X replies."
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
