import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type ProspectType = "individual_trader" | "forex_interested_person" | "creator_or_educator" | "trading_community";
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
  prospect_type: ProspectType;
  platform: "x";
  source_url: string;
  source_evidence_url: string;
  source_title: string;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

const FOREX_TERMS = /\bforex\b|#forex\b|\bfx trader\b|\bfx trading\b|foreign exchange|currency pairs?|\bpips?\b|\bxauusd\b|\bxau\/usd\b|\beurusd\b|\bgbpusd\b|\busdjpy\b|\beurgbp\b|\bgbpjpy\b|\bus30\b|\bnas100\b|\bgold trading\b|gold chart|price action|market structure|liquidity grab|liquidity sweep|candlestick|chart analysis|trading setup|trade setup|technical analysis|trading psychology|risk management|scalping|swing trading|funded trader|prop firm/i;
const DIRECT_FOREX_IDENTITY = /\bforex trader\b|\bfx trader\b|\bforex scalper\b|\bforex analyst\b|\bforex mentor\b|\bforex educator\b/i;
const INSTRUMENT_TERMS = /\bxauusd\b|\bxau\/usd\b|\beurusd\b|\bgbpusd\b|\busdjpy\b|\beurgbp\b|\bgbpjpy\b|\bus30\b|\bnas100\b|\bgold trading\b/i;
const TECHNICAL_TERMS = /price action|market structure|liquidity|candlestick|chart analysis|trading setup|technical analysis|trading psychology|risk management|scalping|swing trading/i;
const NIGERIA_TERMS = /\bnigeria\b|\bnigerian\b|\bnaija\b|\bnaijafx\b|\bngn\b|\blagos\b|\babuja\b|\bkano\b|\bport harcourt\b/i;
const PROMOTIONAL_TERMS = /click (the )?link in (my|our|the) bio|link in bio|use (my|our) (code|referral)|discount code|promo code|we offer (prop|funded)|our prop firm|instant funded account got you covered|buy now|limited[- ]time offer|dm me for (an account|funding|discount)|message me for (an account|funding)/i;

// One bounded recent-search request keeps each discovery run predictable in usage.
// Replies to selected educator accounts are queried separately below.
const BASE_X_SEARCH_QUERY =
  '(forex OR #forex OR "forex trader" OR "fx trader" OR XAUUSD OR XAGUSD OR EURUSD OR GBPUSD OR USDJPY OR "currency pairs" OR pips OR "gold trading" OR "forex education" OR "forex signals" OR "price action" OR "market structure" OR "trading setup" OR "technical analysis" OR "trading psychology" OR "risk management" OR scalping OR "swing trading" OR "funded trader" OR "prop firm" OR TradingView) -is:retweet';
const MAX_X_SEARCH_PAGES = 3; // Up to 300 recent posts/replies per run, subject to X API access and rate limits.

function productInterestFromText(text: string): ProductInterest {
  const lower = text.toLowerCase();
  const prop = /prop[ -]?firms?|funded account|funded trader|funding challenge|challenge account/.test(lower);
  const tradingview = /tradingview/.test(lower);
  return prop && tradingview ? "both" : prop ? "prop_firm" : tradingview ? "tradingview" : "unknown";
}

function cleanXHandle(value: string) {
  return value.trim().replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 15);
}

function xProfileUrl(username: string) {
  return "https://x.com/" + username;
}

function xPostUrl(username: string, postId: string) {
  return xProfileUrl(username) + "/status/" + postId;
}

function buildXSearchQuery() {
  // Search broadly across X. Nigeria-related profile/location signals improve the
  // score, but do not exclude people whose posts do not mention their country.
  return BASE_X_SEARCH_QUERY;
}

function classifyIntent(text: string): IntentSignal {
  const interest = productInterestFromText(text);
  if (interest === "prop_firm" || interest === "both") return "discussing_prop_firms";
  if (interest === "tradingview") return "interested_in_tradingview";
  if (TECHNICAL_TERMS.test(text)) return "trading_tools";
  return "unclear";
}

function candidateScore(
  postText: string,
  bio: string,
  location: string,
  category: "forex_conversation" | "influencer_audience",
) {
  const evidence: string[] = category === "influencer_audience"
    ? ["Publicly replied to a selected forex educator or large forex account."]
    : ["Authored a public X post about forex or trading."];
  let score = category === "influencer_audience" ? 45 : 52;

  if (FOREX_TERMS.test(bio)) {
    score += 18;
    evidence.push("Public X bio contains forex or trading language.");
  }
  if (DIRECT_FOREX_IDENTITY.test(postText + " " + bio)) {
    score += 12;
    evidence.push("Uses a direct forex-trader or forex-educator identity.");
  }
  if (INSTRUMENT_TERMS.test(postText)) {
    score += 8;
    evidence.push("Mentions a currency pair, gold or commonly traded instrument.");
  }
  if (TECHNICAL_TERMS.test(postText)) {
    score += 7;
    evidence.push("Discusses chart analysis, trading setups or trading practice.");
  }
  if (NIGERIA_TERMS.test(postText + " " + bio + " " + location)) {
    score += 10;
    evidence.push("Contains a Nigeria-related public profile or conversation signal.");
  }

  return { score: Math.min(100, score), evidence };
}

async function xApiRequest(url: URL, bearerToken: string) {
  const response = await fetch(url.toString(), {
    headers: { Authorization: "Bearer " + bearerToken },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    let detail = "";
    if (isRecord(payload)) {
      if (typeof payload.detail === "string") detail = payload.detail;
      else if (typeof payload.title === "string") detail = payload.title;
      else if (typeof payload.message === "string") detail = payload.message;
    }
    throw new Error("X API returned " + response.status + (detail ? ": " + detail.slice(0, 180) : "."));
  }
  if (!isRecord(payload)) throw new Error("X API returned an unreadable response.");
  return payload;
}

function getExpandedUsers(payload: Record<string, unknown>) {
  const included = isRecord(payload.includes) && Array.isArray(payload.includes.users)
    ? payload.includes.users.filter(isRecord)
    : [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const user of included) {
    if (typeof user.id === "string") byId.set(user.id, user);
  }
  return byId;
}

function asCandidate(
  username: string,
  displayName: string,
  bio: string,
  location: string,
  postId: string,
  postText: string,
  category: "forex_conversation" | "influencer_audience",
  educatorHandle?: string,
  isReply = false,
): ProspectResult {
  const combined = postText + " " + bio + " " + location;
  const productInterest = productInterestFromText(combined);
  const scored = candidateScore(postText, bio, location, category);
  const evidence = [...scored.evidence];

  if (category === "influencer_audience" && educatorHandle) {
    evidence[0] = "Publicly replied to selected forex account @" + educatorHandle + ".";
  } else if (isReply) {
    evidence.unshift("Public reply in an X conversation matching forex or trading search terms.");
  }
  if (!NIGERIA_TERMS.test(postText + " " + bio + " " + location)) {
    evidence.push("Nigeria location is not established by this public post or profile.");
  }

  const excerpt = postText.replace(/\s+/g, " ").trim().slice(0, 240);
  const sourceTitle = category === "influencer_audience" && educatorHandle
    ? ("Reply to @" + educatorHandle + ": " + excerpt).slice(0, 240)
    : excerpt.slice(0, 240);

  return {
    display_name: (displayName.trim() || username) + " (@" + username + ")",
    prospect_type: DIRECT_FOREX_IDENTITY.test(bio + " " + postText)
      ? "individual_trader"
      : "forex_interested_person",
    platform: "x",
    source_url: xProfileUrl(username),
    source_evidence_url: xPostUrl(username, postId),
    source_title: sourceTitle || "Public X forex conversation",
    product_interest: productInterest,
    intent_signal: classifyIntent(combined),
    audience_category: category,
    audience_score: scored.score,
    evidence_signals: evidence,
    relevance_reason:
      (category === "influencer_audience" && educatorHandle
        ? "Public reply to @" + educatorHandle + ". "
        : isReply
          ? "Public reply in a forex-related X conversation. "
          : "Public X post. ") +
      "Evidence: “" + excerpt + "”. This indicates forex-audience relevance, not confirmed trader status or buying intent." +
      (!NIGERIA_TERMS.test(postText + " " + bio + " " + location) ? " Nigerian location is unverified." : ""),
  };
}

async function discoverXPublicPosts(
  bearerToken: string,
): Promise<{
  results: ProspectResult[];
  stats: {
    postsReturned: number;
    profilesIdentified: number;
    forexPostsMatched: number;
    repliesIncluded: number;
    promotionalPostsSkipped: number;
    pagesScanned: number;
  };
}> {
  const candidateByProfile = new Map<string, ProspectResult>();
  const userIds = new Set<string>();
  const seenPostIds = new Set<string>();
  let postsReturned = 0;
  let forexPostsMatched = 0;
  let repliesIncluded = 0;
  let promotionalPostsSkipped = 0;
  let pagesScanned = 0;
  let nextToken = "";

  for (let page = 0; page < MAX_X_SEARCH_PAGES; page += 1) {
    const url = new URL("https://api.x.com/2/tweets/search/recent");
    url.searchParams.set("query", buildXSearchQuery());
    url.searchParams.set("max_results", "100");
    url.searchParams.set("sort_order", "relevancy");
    url.searchParams.set("post.fields", "author_id,created_at,conversation_id,text");
    url.searchParams.set("expansions", "author_id,in_reply_to_user_id,referenced_posts");
    url.searchParams.set("user.fields", "username,name,description,location");
    if (nextToken) url.searchParams.set("next_token", nextToken);

    const payload = await xApiRequest(url, bearerToken);
    pagesScanned += 1;
    const posts = Array.isArray(payload.data) ? payload.data.filter(isRecord) : [];
    postsReturned += posts.length;
    const usersById = getExpandedUsers(payload);

    for (const post of posts) {
      if (typeof post.id !== "string" || typeof post.author_id !== "string" || seenPostIds.has(post.id)) continue;
      seenPostIds.add(post.id);
      const user = usersById.get(post.author_id);
      if (!user || typeof user.username !== "string") continue;
      userIds.add(post.author_id);

      const username = user.username;
      const postText = typeof post.text === "string" ? post.text : "";
      const bio = typeof user.description === "string" ? user.description : "";
      const location = typeof user.location === "string" ? user.location : "";
      if (!postText.trim() || !FOREX_TERMS.test(postText + " " + bio)) continue;
      if (PROMOTIONAL_TERMS.test(postText)) {
        promotionalPostsSkipped += 1;
        continue;
      }

      forexPostsMatched += 1;
      const isReply = typeof post.in_reply_to_user_id === "string";
      if (isReply) repliesIncluded += 1;

      const candidate = asCandidate(
        username,
        typeof user.name === "string" ? user.name : username,
        bio,
        location,
        post.id,
        postText,
        "forex_conversation",
        undefined,
        isReply,
      );
      const profileKey = username.toLowerCase();
      const previous = candidateByProfile.get(profileKey);
      if (!previous) {
        candidateByProfile.set(profileKey, candidate);
      } else {
        const mergedEvidence = [...new Set([...previous.evidence_signals, ...candidate.evidence_signals])];
        const best = candidate.audience_score > previous.audience_score ? candidate : previous;
        candidateByProfile.set(profileKey, {
          ...best,
          evidence_signals: mergedEvidence,
          relevance_reason: best.relevance_reason.slice(0, 560) +
            " Additional matching X posts were also found for this profile.",
        });
      }
    }

    const meta = isRecord(payload.meta) ? payload.meta : null;
    nextToken = meta && typeof meta.next_token === "string" ? meta.next_token : "";
    if (!nextToken || posts.length === 0) break;
  }

  return {
    results: Array.from(candidateByProfile.values()),
    stats: {
      postsReturned,
      profilesIdentified: userIds.size,
      forexPostsMatched,
      repliesIncluded,
      promotionalPostsSkipped,
      pagesScanned,
    },
  };
}

async function discoverXReplies(handles: string[], bearerToken: string) {
  const results: ProspectResult[] = [];
  let accountsChecked = 0;
  let repliesScanned = 0;
  let repliesSkipped = 0;
  const errors: string[] = [];

  for (const handle of handles.slice(0, 3)) {
    try {
      const userUrl = new URL("https://api.x.com/2/users/by/username/" + encodeURIComponent(handle));
      userUrl.searchParams.set("user.fields", "description,location");
      const userPayload = await xApiRequest(userUrl, bearerToken);
      const target = isRecord(userPayload.data) ? userPayload.data : null;
      if (!target || typeof target.id !== "string" || typeof target.username !== "string") {
        errors.push("Could not resolve @" + handle + " as a public X account.");
        continue;
      }
      accountsChecked += 1;

      const replyUrl = new URL("https://api.x.com/2/tweets/search/recent");
      replyUrl.searchParams.set("query", "to:" + target.username + " -from:" + target.username + " -is:retweet");
      replyUrl.searchParams.set("max_results", "100");
      replyUrl.searchParams.set("sort_order", "relevancy");
      replyUrl.searchParams.set("post.fields", "author_id,created_at,conversation_id,text");
      replyUrl.searchParams.set("expansions", "author_id,in_reply_to_user_id,referenced_posts");
      replyUrl.searchParams.set("user.fields", "username,name,description,location");
      const replyPayload = await xApiRequest(replyUrl, bearerToken);
      const replies = Array.isArray(replyPayload.data) ? replyPayload.data.filter(isRecord) : [];
      const usersById = getExpandedUsers(replyPayload);

      for (const reply of replies) {
        if (typeof reply.id !== "string" || typeof reply.author_id !== "string") continue;
        const references = Array.isArray(reply.referenced_posts) ? reply.referenced_posts.filter(isRecord) : [];
        const directlyRepliesToTarget = reply.in_reply_to_user_id === target.id;
        const hasReplyReference = references.some((item) => item.type === "replied_to");
        if (!directlyRepliesToTarget && !hasReplyReference) continue;

        const commenter = usersById.get(reply.author_id);
        if (!commenter || typeof commenter.username !== "string" ||
            commenter.username.toLowerCase() === target.username.toLowerCase()) continue;

        repliesScanned += 1;
        const postText = typeof reply.text === "string" ? reply.text : "";
        if (!postText.trim() || PROMOTIONAL_TERMS.test(postText)) {
          repliesSkipped += 1;
          continue;
        }

        const bio = typeof commenter.description === "string" ? commenter.description : "";
        const location = typeof commenter.location === "string" ? commenter.location : "";
        const combined = postText + " " + bio + " " + location;

        // Any resolved public reply to a selected forex account can enter the
        // broad audience queue. The seed account is the relevance signal; the
        // dashboard does not label the commenter as a verified trader or buyer.

        results.push(asCandidate(
          commenter.username,
          typeof commenter.name === "string" ? commenter.name : commenter.username,
          bio,
          location,
          reply.id,
          postText,
          "influencer_audience",
          target.username,
        ));
      }
    } catch (error) {
      errors.push("@" + handle + ": " + (error instanceof Error ? error.message.slice(0, 180) : "X reply search failed."));
    }
  }

  return { results, accountsChecked, repliesScanned, repliesSkipped, errors };
}

function mergeCandidate(target: Map<string, ProspectResult>, candidate: ProspectResult) {
  const key = candidate.source_url.toLowerCase();
  const previous = target.get(key);
  if (!previous) {
    target.set(key, candidate);
    return;
  }
  const evidence = [...new Set([...previous.evidence_signals, ...candidate.evidence_signals])];
  if (candidate.audience_score > previous.audience_score) {
    target.set(key, { ...candidate, evidence_signals: evidence });
  } else {
    target.set(key, { ...previous, evidence_signals: evidence });
  }
}

const DEFAULT_DAILY_DISCOVERY_QUERY =
  "Find Nigerian forex-interested people on X: public profiles, original posts and replies about forex, currency pairs, XAUUSD, GBPUSD, price action, charts, technical analysis, trading psychology and learning forex. Do not require buying intent. Skip vendor promotions, referral spam and obvious advertisements.";

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") ?? "";
    const cronSecret = process.env.CRON_SECRET;
    const isCronRequest =
      request.headers.get("x-fth-growth-cron") === "1" &&
      Boolean(cronSecret) &&
      authorization === "Bearer " + cronSecret;
    const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();

    if (!isCronRequest && !accessToken) {
      return jsonError("Please sign in again to use X audience discovery.", 401);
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
          global: { headers: { Authorization: "Bearer " + accessToken } },
        });

    let actorId: string | null = null;
    if (!isCronRequest) {
      const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
      if (userError || !userData.user) return jsonError("Your session is no longer valid. Please sign in again.", 401);

      const { data: isAdmin, error: roleError } = await userClient.rpc("fth_lead_centre_is_admin");
      if (roleError || isAdmin !== true) return jsonError("You do not have permission to run X audience discovery.", 403);
      actorId = userData.user.id;
    }

    const body = await request.json().catch(() => null);
    if (!isRecord(body) || typeof body.query !== "string") return jsonError("Enter an X audience search description.", 400);
    const query = body.query.trim().slice(0, 450);
    if (query.length < 12) return jsonError("Add more detail to the X audience search.", 400);

    const bearerToken = process.env.X_API_BEARER_TOKEN;
    if (!bearerToken) {
      return jsonError("X discovery is not connected yet. Add X_API_BEARER_TOKEN to the Vercel server environment, then redeploy.", 503);
    }

    const envHandles = (process.env.FTH_X_INFLUENCER_HANDLES || "").split(",");
    const inputHandles = typeof body.influencerHandles === "string" ? body.influencerHandles.split(",") : [];
    const handles = [...new Set((inputHandles.length ? inputHandles : envHandles).map(cleanXHandle).filter(Boolean))].slice(0, 3);
    const auditQuery = "X-only | " + query + (handles.length ? " | monitored accounts: " + handles.join(",") : "");

    if (isCronRequest) {
      const utcDayStart = new Date();
      utcDayStart.setUTCHours(0, 0, 0, 0);
      const { data: previousRuns, error: previousRunsError } = await userClient
        .from("fth_growth_discovery_runs")
        .select("id")
        .eq("search_query", auditQuery)
        .gte("created_at", utcDayStart.toISOString())
        .limit(1);
      if (previousRunsError) return jsonError("Could not verify today's scheduled X discovery run.", 503);
      if (previousRuns?.length) {
        return Response.json({ alreadyRanToday: true, message: "Today's scheduled X audience search has already run." });
      }
    }

    if (!isCronRequest) {
      const cooldownSince = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: recentRuns, error: recentRunsError } = await userClient
        .from("fth_growth_discovery_runs")
        .select("created_at")
        .gte("created_at", cooldownSince)
        .order("created_at", { ascending: false })
        .limit(1);
      if (recentRunsError) return jsonError("Could not check recent discovery history. Please try again later.", 503);
      if (recentRuns?.length) {
        return jsonError("To protect the X API usage allowance, wait 10 minutes between manual discovery runs.", 429);
      }
    }

    let publicPostResult: Awaited<ReturnType<typeof discoverXPublicPosts>>;
    try {
      publicPostResult = await discoverXPublicPosts(bearerToken);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "X recent search failed.";
      return jsonError("X public-post search failed. " + detail, 502);
    }

    const replyResult = handles.length
      ? await discoverXReplies(handles, bearerToken)
      : { results: [] as ProspectResult[], accountsChecked: 0, repliesScanned: 0, repliesSkipped: 0, errors: [] as string[] };

    const candidates = new Map<string, ProspectResult>();
    for (const candidate of publicPostResult.results) mergeCandidate(candidates, candidate);
    for (const candidate of replyResult.results) mergeCandidate(candidates, candidate);
    const valid = Array.from(candidates.values()).slice(0, 40);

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
    if (runError || !run) {
      return jsonError("The discovery database is not ready. Apply the FTH audience-discovery migrations and try again.", 503);
    }

    let savedCount = 0;
    if (valid.length) {
      const rows = valid.map((prospect) => ({
        run_id: run.id,
        display_name: prospect.display_name,
        prospect_type: prospect.prospect_type,
        platform: prospect.platform,
        source_url: prospect.source_url,
        source_evidence_url: prospect.source_evidence_url,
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
      if (saveError) {
        return jsonError("X prospects were found, but could not be saved. Check that the evidence-link migration has been applied.", 503);
      }
      savedCount = saved?.length ?? 0;
    }

    const diagnostics = {
      xPostsReturned: publicPostResult.stats.postsReturned,
      xProfilesIdentified: publicPostResult.stats.profilesIdentified,
      xForexPostsMatched: publicPostResult.stats.forexPostsMatched,
      xRepliesIncluded: publicPostResult.stats.repliesIncluded,
      xPagesScanned: publicPostResult.stats.pagesScanned,
      xPromotionalPostsSkipped: publicPostResult.stats.promotionalPostsSkipped,
      xAccountsChecked: replyResult.accountsChecked,
      xRepliesScanned: replyResult.repliesScanned,
      xRepliesSkipped: replyResult.repliesSkipped,
      xProspectsQualified: valid.length,
      newCandidatesSaved: savedCount,
      duplicatesSkipped: Math.max(0, valid.length - savedCount),
      monitoredAccounts: handles,
      xApiErrors: replyResult.errors,
    };

    const message = savedCount
      ? "X discovery scanned " + publicPostResult.stats.postsReturned + " recent posts and replies across " +
        publicPostResult.stats.pagesScanned + " search page(s); " + valid.length + " people qualified and " +
        savedCount + " new X candidates saved for review."
      : valid.length
        ? "X discovery found " + valid.length + " relevant people, but they were already recorded. No duplicate candidates were added."
        : "X discovery scanned " + publicPostResult.stats.postsReturned +
          " recent posts and replies. No new candidates met the current evidence rules.";

    return Response.json({
      runId: run.id,
      prospectsFound: valid.length,
      newCandidatesSaved: savedCount,
      duplicatesSkipped: Math.max(0, valid.length - savedCount),
      diagnostics,
      message,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return jsonError("The X audience search took too long. Try again after checking your API access.", 504);
    }
    return jsonError("X audience discovery encountered an unexpected error. Please try again.", 500);
  }
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== "Bearer " + secret) {
    return jsonError("Unauthorized scheduled discovery request.", 401);
  }

  const internalRequest = new Request(request.url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + secret,
      "Content-Type": "application/json",
      "x-fth-growth-cron": "1",
    },
    body: JSON.stringify({
      query: DEFAULT_DAILY_DISCOVERY_QUERY,
      influencerHandles: process.env.FTH_X_INFLUENCER_HANDLES || "",
    }),
  });

  return POST(internalRequest);
}
