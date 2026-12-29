import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

const WHATSAPP_GROUP = "https://chat.whatsapp.com/F00u9rV9jx26kLTmyJtLtB";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tracked WhatsApp-group join link used in approved drafts.
 * Records a whatsapp_click activity (click != confirmed join; admin
 * confirms actual membership before marking Joined), then redirects.
 */
export async function GET(request: Request) {
  const leadId = new URL(request.url).searchParams.get("lead") ?? "";
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (UUID.test(leadId) && supabaseUrl && serviceKey) {
    try {
      const db = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const since = new Date(Date.now() - 864e5).toISOString();
      const { data: recent } = await db
        .from("fth_lead_activities")
        .select("id")
        .eq("lead_id", leadId)
        .eq("activity_type", "whatsapp_click")
        .gte("created_at", since)
        .limit(1);
      if (!recent?.length) {
        await db.from("fth_lead_activities").insert({
          lead_id: leadId,
          activity_type: "whatsapp_click",
          channel: "whatsapp",
          details: "Clicked tracked WhatsApp group join link from an approved FTH message. Confirm actual group membership before marking Joined.",
        });
      }
    } catch {
      // Tracking must never block the join.
    }
  }
  return Response.redirect(WHATSAPP_GROUP, 302);
}
