import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * FTH autonomous sourcing engine v2.
 * Finds public Nigerian forex prospects from official APIs only
 * (YouTube Data API v3 free quota; X recent search when credits exist),
 * qualifies + deduplicates them, inserts them into fth_leads with a
 * ready-to-approve human draft. It NEVER sends a message, never scrapes
 * phone numbers/emails, and never uses fake accounts or bypasses.
 * TikTok/Facebook have no free official public-conversation search API,
 * so they are reported as unavailable rather than scraped.
 */

const WHATSAPP_GROUP = "https://chat.whatsapp.com/F00u9rV9jx26kLTmyJtLtB";
const SITE = "https://fidelitytradershub.com";
const MAX_LEADS_PER_RUN = 25;
const MIN_SCORE = 55;

type Platform = "x" | "youtube" | "tiktok" | "facebook" | "instagram";
type Interest = "prop_firm" | "tradingview" | "both" | "unknown";

type Prospect = {
  displayName: string;
  handle: string;
  platform: Platform;
  profileUrl: string;
  evidenceUrl: string;
  evidenceText: string;
  score: number;
  signals: string[];
  interest: Interest;
};

const NIGERIA = /\bnigeria(n)?\b|\bnaija\b|\blagos\b|\babuja\b|\bkano\b|port harcourt|₦|\bngn\b/i;
const FOREX = /\bforex\b|\bfx trader\b|xauusd|eurusd|gbpusd|usdjpy|\bpips?\b|prop firm|funded (account|trader)|tradingview|price action|gold trading|scalping/i;
const INTENT = /how (do|can) i|where can i|need (a|an|help)|looking for|recommend|best prop|pass(ed)? (my|the) challenge|blown|drawdown|payout|withdraw|cheap|affordable|discount|join|register|sign ?up/i;
const PROMO = /link in bio|use my code|referral|discount code|dm me|message me for|buy now|our prop firm|we offer/i;

function interestOf(text: string): Interest {
  const prop = /prop[ -]?firm|funded|challenge account/i.test(text);
  const tv = /tradingview/i.test(text);
  return prop && tv ? "both" : prop ? "prop_firm" : tv ? "tradingview" : "unknown";
}

function scoreProspect(text: string, base: number): { score: number; signals: string[] } {
  const signals: string[] = [];
  let score = base;
  if (NIGERIA.test(text)) { score += 20; signals.push("Nigeria signal in public text/profile"); }
  if (FOREX.test(text)) { score += 15; signals.push("Forex/prop-firm/TradingView language"); }
  if (INTENT.test(text)) { score += 20; signals.push("Buying/help-seeking intent language"); }
  if (/xauusd|gold/i.test(text)) { score += 5; signals.push("Trades gold/XAUUSD"); }
  return { score: Math.min(100, score), signals };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}
function str(v: unknown): string { return typeof v === "string" ? v : ""; }

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(20000) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return isRecord(body) ? body : {};
}

/** YouTube: search Nigerian forex videos, then read public comments. */
async function sourceYouTube(apiKey: string): Promise<{ prospects: Prospect[]; note: string }> {
  const queries = [
    "forex trading Nigeria prop firm",
    "Nigerian forex trader XAUUSD",
    "prop firm challenge Nigeria TradingView",
  ];
  const publishedAfter = new Date(Date.now() - 45 * 864e5).toISOString();
  const prospects = new Map<string, Prospect>();
  let videos = 0;

  for (const q of queries) {
    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("type", "video");
    searchUrl.searchParams.set("q", q);
    searchUrl.searchParams.set("regionCode", "NG");
    searchUrl.searchParams.set("relevanceLanguage", "en");
    searchUrl.searchParams.set("publishedAfter", publishedAfter);
    searchUrl.searchParams.set("maxResults", "10");
    searchUrl.searchParams.set("key", apiKey);
    const search = await fetchJson(searchUrl.toString());
    const items = Array.isArray(search.items) ? search.items.filter(isRecord) : [];

    for (const item of items) {
      const id = isRecord(item.id) ? str(item.id.videoId) : "";
      const snippet = isRecord(item.snippet) ? item.snippet : {};
      if (!id) continue;
      videos += 1;
      const videoUrl = `https://www.youtube.com/watch?v=${id}`;
      const title = str(snippet.title);

      // Channel owner: creator prospect (partnership / audience).
      const channelId = str(snippet.channelId);
      const channelTitle = str(snippet.channelTitle);
      if (channelId && FOREX.test(title + " " + q)) {
        const text = `${channelTitle} ${title} ${q}`;
        const { score, signals } = scoreProspect(text, 35);
        const key = `youtube:${channelId}`;
        if (!prospects.has(key)) {
          prospects.set(key, {
            displayName: channelTitle || "YouTube creator",
            handle: channelId,
            platform: "youtube",
            profileUrl: `https://www.youtube.com/channel/${channelId}`,
            evidenceUrl: videoUrl,
            evidenceText: title.slice(0, 240),
            score, signals: ["Public Nigerian-forex video creator", ...signals],
            interest: interestOf(text),
          });
        }
      }

      // Public commenters: individual traders showing intent.
      try {
        const cUrl = new URL("https://www.googleapis.com/youtube/v3/commentThreads");
        cUrl.searchParams.set("part", "snippet");
        cUrl.searchParams.set("videoId", id);
        cUrl.searchParams.set("order", "relevance");
        cUrl.searchParams.set("maxResults", "20");
        cUrl.searchParams.set("key", apiKey);
        const comments = await fetchJson(cUrl.toString());
        const threads = Array.isArray(comments.items) ? comments.items.filter(isRecord) : [];
        for (const thread of threads) {
          const top = isRecord(thread.snippet) && isRecord(thread.snippet.topLevelComment)
            ? thread.snippet.topLevelComment : {};
          const cs = isRecord(top.snippet) ? top.snippet : {};
          const author = str(cs.authorDisplayName);
          const authorUrl = str(cs.authorChannelUrl);
          const text = str(cs.textOriginal);
          if (!author || !authorUrl || !text || PROMO.test(text)) continue;
          if (!FOREX.test(text) && !INTENT.test(text)) continue;
          const { score, signals } = scoreProspect(`${text} ${title} Nigeria`, 40);
          const key = `youtube:${authorUrl.toLowerCase()}`;
          const existing = prospects.get(key);
          if (!existing || score > existing.score) {
            prospects.set(key, {
              displayName: author,
              handle: author,
              platform: "youtube",
              profileUrl: authorUrl,
              evidenceUrl: videoUrl,
              evidenceText: text.replace(/\s+/g, " ").slice(0, 240),
              score, signals: ["Public comment on Nigerian forex video", ...signals],
              interest: interestOf(text + " " + title),
            });
          }
        }
      } catch { /* comments disabled on this video; continue */ }
    }
  }
  return { prospects: [...prospects.values()], note: `YouTube: scanned ${videos} videos + public comments` };
}

/** X recent search — only when a bearer token with credits exists. */
async function sourceX(bearer: string): Promise<{ prospects: Prospect[]; note: string }> {
  const url = new URL("https://api.x.com/2/tweets/search/recent");
  url.searchParams.set("query", '(Nigeria OR Nigerian OR Naija) (forex OR XAUUSD OR "prop firm" OR TradingView) -is:retweet');
  url.searchParams.set("max_results", "50");
  url.searchParams.set("tweet.fields", "author_id,text");
  url.searchParams.set("expansions", "author_id");
  url.searchParams.set("user.fields", "username,name,description,location");
  const payload = await fetchJson(url.toString(), { Authorization: `Bearer ${bearer}` });
  const users = new Map<string, Record<string, unknown>>();
  const included = isRecord(payload.includes) && Array.isArray(payload.includes.users)
    ? payload.includes.users.filter(isRecord) : [];
  for (const u of included) if (typeof u.id === "string") users.set(u.id, u);
  const posts = Array.isArray(payload.data) ? payload.data.filter(isRecord) : [];
  const prospects = new Map<string, Prospect>();
  for (const post of posts) {
    const user = users.get(str(post.author_id));
    const username = user ? str(user.username) : "";
    const text = str(post.text);
    if (!username || !text || PROMO.test(text)) continue;
    const bio = user ? `${str(user.description)} ${str(user.location)}` : "";
    const { score, signals } = scoreProspect(`${text} ${bio}`, 45);
    const key = `x:${username.toLowerCase()}`;
    if (!prospects.has(key)) {
      prospects.set(key, {
        displayName: `${user ? str(user.name) || username : username} (@${username})`,
        handle: `@${username}`,
        platform: "x",
        profileUrl: `https://x.com/${username}`,
        evidenceUrl: `https://x.com/${username}/status/${str(post.id)}`,
        evidenceText: text.replace(/\s+/g, " ").slice(0, 240),
        score, signals: ["Public X post in Nigerian forex conversation", ...signals],
        interest: interestOf(text + " " + bio),
      });
    }
  }
  return { prospects: [...prospects.values()], note: `X: scanned ${posts.length} recent posts` };
}

function draftFor(p: Prospect, leadId: string): string {
  const register = `${SITE}/register?utm_source=${p.platform}&utm_medium=social&utm_campaign=sourcing-v2&utm_content=${leadId}&lead=${leadId}`;
  const join = `${SITE}/api/funnel/whatsapp?lead=${leadId}`;
  const product = p.interest === "tradingview" ? "TradingView plans"
    : p.interest === "both" ? "prop firm accounts and TradingView plans"
    : "prop firm accounts (with Pay Small Small if you want to spread the cost)";
  const first = p.displayName.replace(/\(.*\)/, "").trim().split(/\s+/)[0] || "there";
  return `Hello ${first}, I saw your public post about forex trading. We help Nigerian traders access ${product}, plus a free 30-day trade journal when you register. You can register free here: ${register} and join our WhatsApp community here: ${join} (${WHATSAPP_GROUP}). No pressure at all — happy to answer questions first.`;
}

async function saveProspects(
  db: SupabaseClient,
  prospects: Prospect[],
  actorId: string | null,
): Promise<{ inserted: number; duplicates: number; drafts: number }> {
  let inserted = 0, duplicates = 0, drafts = 0;
  const ranked = prospects
    .filter((p) => p.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_LEADS_PER_RUN);

  for (const p of ranked) {
    const { data: existing } = await db
      .from("fth_leads")
      .select("id")
      .or(`source_url.eq.${p.profileUrl},and(source.eq.${p.platform},social_handle.ilike.${p.handle})`)
      .limit(1);
    if (existing?.length) { duplicates += 1; continue; }

    const { data: lead, error } = await db.from("fth_leads").insert({
      full_name: p.displayName.slice(0, 160),
      social_handle: p.handle.slice(0, 160),
      source: p.platform,
      source_url: p.profileUrl,
      product_interest: p.interest,
      status: p.score >= 70 ? "qualified" : "new",
      whatsapp_opt_in: false,
      email_opt_in: false,
      notes: [
        `Auto-sourced ${new Date().toISOString().slice(0, 10)} by FTH sourcing engine v2 (${p.platform}).`,
        `Score: ${p.score}/100. Signals: ${p.signals.join("; ")}.`,
        `Evidence: "${p.evidenceText}"`,
        `Evidence URL: ${p.evidenceUrl}`,
        "No contact permission recorded. Public reply only, or obtain opt-in before WhatsApp/email.",
      ].join("\n"),
      created_by: actorId,
    }).select("id").single();
    if (error || !lead) { duplicates += 1; continue; }
    inserted += 1;

    await db.from("fth_lead_activities").insert({
      lead_id: lead.id,
      activity_type: "discovered",
      channel: p.platform,
      details: `Auto-sourced from public ${p.platform} conversation. Score ${p.score}/100. Evidence: ${p.evidenceUrl}`,
      created_by: actorId,
    });

    const { error: draftError } = await db.from("fth_lead_message_drafts").insert({
      lead_id: lead.id,
      channel: "public_social",
      purpose: "first_touch",
      product_recommendation: p.interest,
      qualification_score: p.score,
      qualification_reason: p.signals.join("; "),
      draft_text: draftFor(p, lead.id),
      status: "draft",
      created_by: actorId,
    });
    if (!draftError) drafts += 1;
  }
  return { inserted, duplicates, drafts };
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const cronSecret = process.env.CRON_SECRET;
  if (!supabaseUrl || !anonKey) return jsonError("Supabase server connection is not configured.", 503);

  const auth = request.headers.get("authorization") ?? "";
  const isCron = Boolean(cronSecret) && auth === `Bearer ${cronSecret}` &&
    request.headers.get("x-fth-sourcing-cron") === "1";
  const accessToken = auth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();

  let db: SupabaseClient;
  let actorId: string | null = null;
  if (isCron) {
    if (!serviceKey) return jsonError("Scheduled sourcing needs SUPABASE_SERVICE_ROLE_KEY in Vercel Production.", 503);
    db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  } else {
    if (!accessToken) return jsonError("Please sign in again to run sourcing.", 401);
    db = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data: userData, error: userError } = await db.auth.getUser(accessToken);
    if (userError || !userData.user) return jsonError("Your session is no longer valid. Please sign in again.", 401);
    const { data: isAdmin, error: roleError } = await db.rpc("fth_lead_centre_is_admin");
    if (roleError || isAdmin !== true) return jsonError("You do not have permission to run sourcing.", 403);
    actorId = userData.user.id;
  }

  const body = await request.json().catch(() => null);
  const notes: string[] = [];
  const blockers: string[] = [];
  let prospects: Prospect[] = [];

  // Optional seed ingest: prospects found by the scheduled Muse agent via
  // public social/web search, submitted by an admin for qualification+save.
  if (isRecord(body) && Array.isArray(body.seedProspects)) {
    for (const raw of body.seedProspects.slice(0, 50).filter(isRecord)) {
      const platform = str(raw.platform) as Platform;
      const profileUrl = str(raw.profileUrl);
      const evidenceText = str(raw.evidenceText).slice(0, 500);
      if (!["x", "youtube", "tiktok", "facebook", "instagram"].includes(platform)) continue;
      if (!/^https:\/\//.test(profileUrl)) continue;
      const { score, signals } = scoreProspect(evidenceText, 45);
      prospects.push({
        displayName: str(raw.displayName).slice(0, 160) || "Forex prospect",
        handle: str(raw.handle).slice(0, 160),
        platform,
        profileUrl,
        evidenceUrl: /^https:\/\//.test(str(raw.evidenceUrl)) ? str(raw.evidenceUrl) : profileUrl,
        evidenceText: evidenceText.slice(0, 240),
        score: typeof raw.score === "number" ? Math.max(0, Math.min(100, raw.score)) : score,
        signals: ["Public conversation found by scheduled research agent", ...signals],
        interest: interestOf(evidenceText),
      });
    }
    notes.push(`Seed ingest: ${prospects.length} prospects submitted for qualification`);
  }

  const youtubeKey = process.env.YOUTUBE_API_KEY;
  if (youtubeKey) {
    try {
      const r = await sourceYouTube(youtubeKey);
      prospects.push(...r.prospects);
      notes.push(r.note);
    } catch (e) {
      blockers.push(`YouTube sourcing failed (${e instanceof Error ? e.message : "error"}). Check YOUTUBE_API_KEY quota.`);
    }
  } else {
    blockers.push("YOUTUBE_API_KEY not set in Vercel — free YouTube Data API v3 key needed for automatic YouTube sourcing.");
  }

  const xBearer = process.env.X_API_BEARER_TOKEN;
  if (xBearer) {
    try {
      const r = await sourceX(xBearer);
      prospects.push(...r.prospects);
      notes.push(r.note);
    } catch (e) {
      blockers.push(`X sourcing unavailable (${e instanceof Error ? e.message : "error"}) — likely depleted credits; not buying more.`);
    }
  } else {
    blockers.push("X_API_BEARER_TOKEN not set / X credits depleted — X sourcing paused, no purchase made.");
  }

  blockers.push("TikTok/Facebook: no free official public-conversation search API; use seed ingest from scheduled research, never scraping.");

  const deduped = [...new Map(prospects.map((p) => [`${p.platform}:${p.profileUrl.toLowerCase()}`, p])).values()];
  const saved = await saveProspects(db, deduped, actorId);

  await db.from("fth_growth_discovery_runs").insert({
    search_query: `sourcing-v2 | ${notes.join(" | ")}`.slice(0, 900),
    status: "completed",
    candidate_count: saved.inserted,
    created_by: actorId,
  });

  return Response.json({
    message: saved.inserted
      ? `Sourcing done: ${saved.inserted} new Nigerian forex prospects saved as leads with ${saved.drafts} message drafts ready for your approval. Nothing was sent.`
      : "Sourcing ran but no new prospects passed qualification/deduplication. Nothing was sent.",
    found: deduped.length,
    ...saved,
    notes,
    blockers,
  });
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return jsonError("Unauthorized scheduled sourcing request.", 401);
  }
  return POST(new Request(request.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      "x-fth-sourcing-cron": "1",
    },
    body: "{}",
  }));
}
