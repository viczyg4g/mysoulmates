/**
 * contact-alert
 *
 * Event-triggered email re-engagement: the first time someone messages or
 * shows interest in a member, email that member a login link. Reuses the
 * existing Resend integration (same sender as Broadcast and the welcome email).
 *
 * The client calls this after a successful send; the function enforces the
 * first-time rule, the admin knob, and the dedup (interest vs. first message).
 *
 * Secrets: SUPABASE_URL, SUPABASE_SECRET_KEYS (or SUPABASE_SERVICE_ROLE_KEY),
 * RESEND_API_KEY, SITE_URL, BROADCAST_FROM_EMAIL (optional), WELCOME_FROM_EMAIL (optional).
 */

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMAIL_REGEX = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
const TEST_EMAIL_SUFFIX = "@mysoulmates-test.invalid";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getSupabaseAdmin() {
  const url = Deno.env.get("SUPABASE_URL");
  let key = "";
  try {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.default === "string") key = parsed.default;
    }
  } catch {
    // fall through
  }
  if (!key) key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) throw new Error("Server configuration error");
  return createClient(url, key, { auth: { persistSession: false } });
}

function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return "Someone";
  return name.split(/\\s+/)[0];
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function emailHtml(opts: {
  siteUrl: string;
  image: string;
  heading: string;
  line: string;
  button: string;
  href: string;
}) {
  const img = `${opts.siteUrl}/email/${opts.image}`;
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#FAF7F5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#221A1C;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F5;padding:28px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #EADFDC;">
            <tr>
              <td style="background:#7A1B33;padding:24px 28px;">
                <p style="margin:0;color:#F3E0B8;font-size:12px;letter-spacing:0.18em;text-transform:uppercase;">MySoulmates</p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 28px 8px;" align="center">
                <img src="${img}" alt="" width="300" style="display:block;max-width:100%;height:auto;margin:0 auto 16px;" />
                <h1 style="margin:0 0 12px;color:#221A1C;font-size:22px;line-height:1.3;">${escapeHtml(opts.heading)}</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#3E3336;">${escapeHtml(opts.line)}</p>
                <p style="margin:0 0 22px;">
                  <a href="${opts.href}" style="display:inline-block;background:#7A1B33;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">
                    ${escapeHtml(opts.button)}
                  </a>
                </p>
                <p style="margin:0 0 6px;font-size:13px;line-height:1.6;color:#7A6C70;">
                  After you log in you will land inside MySoulmates where you can reply.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 26px;border-top:1px solid #F0E7E5;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#9A8D91;">
                  MySoulmates · Intentional Nigerian matchmaking · Private by default.<br />
                  You are receiving this because someone reached out to you on MySoulmates.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function emailText(opts: { line: string; href: string }) {
  return [opts.line, "", `Log in to reply: ${opts.href}`, "", "MySoulmates · Intentional Nigerian matchmaking · Private by default."].join(
    "\n"
  );
}

async function cancelScheduled(resendKey: string, emailId: string) {
  try {
    await fetch(`https://api.resend.com/emails/${encodeURIComponent(emailId)}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}` },
    });
  } catch {
    // best effort
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const supabase = getSupabaseAdmin();

    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization") || "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) return json({ error: "unauthorized" }, 401);
    const jwt = authHeader.substring(7).trim();
    if (!jwt) return json({ error: "unauthorized" }, 401);

    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) return json({ error: "unauthorized" }, 401);
    const user = userData.user;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Malformed JSON body." }, 400);
    }

    const type = body?.type === "message" ? "message" : body?.type === "interest" ? "interest" : null;
    if (!type) return json({ error: "invalid_type" }, 400);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) {
      console.error("Missing secret: RESEND_API_KEY");
      return json({ error: "Email sending is not configured on the server." }, 500);
    }

    const siteUrl = (Deno.env.get("SITE_URL") || "https://mysoulmates.com.ng").replace(/\/+$/, "");
    const from =
      Deno.env.get("BROADCAST_FROM_EMAIL") ||
      Deno.env.get("WELCOME_FROM_EMAIL") ||
      "MySoulmates <hello@mysoulmates.com.ng>";

    // Knob check.
    const { data: knobRow } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "chat_email_alerts")
      .maybeSingle();
    const knobOn = (knobRow?.value ?? "true") === "true";
    if (!knobOn) return json({ ok: true, skipped: "knob_off" });

    // Resolve sender profile + recipient.
    let senderProfile: any = null;
    let recipientProfile: any = null;
    let threadId: string | null = null;
    let isFirst = false;

    if (type === "interest") {
      const receiverProfileId = typeof body?.receiver_profile_id === "string" ? body.receiver_profile_id : "";
      if (!receiverProfileId) return json({ error: "missing_receiver" }, 400);

      const { data: sp } = await supabase
        .from("profiles")
        .select("id,user_id,full_name")
        .eq("user_id", user.id)
        .maybeSingle();
      senderProfile = sp;
      const { data: rp } = await supabase
        .from("profiles")
        .select("id,user_id,full_name")
        .eq("id", receiverProfileId)
        .maybeSingle();
      recipientProfile = rp;

      if (!senderProfile || !recipientProfile) return json({ error: "profile_not_found" }, 404);
      if (recipientProfile.user_id === user.id) return json({ ok: true, skipped: "self" });

      // First interest only: count interest rows between this pair.
      const { count: interestCount } = await supabase
        .from("interests")
        .select("id", { count: "exact", head: true })
        .eq("sender_profile_id", senderProfile.id)
        .eq("receiver_profile_id", recipientProfile.id);
      if ((interestCount ?? 0) > 1) return json({ ok: true, skipped: "not_first_interest" });
    } else {
      threadId = typeof body?.thread_id === "string" ? body.thread_id : "";
      if (!threadId) return json({ error: "missing_thread" }, 400);

      const { data: thread } = await supabase
        .from("chat_threads")
        .select("id,user_a,user_b")
        .eq("id", threadId)
        .maybeSingle();
      if (!thread) return json({ error: "thread_not_found" }, 404);

      const { data: sp } = await supabase
        .from("profiles")
        .select("id,user_id,full_name")
        .eq("user_id", user.id)
        .maybeSingle();
      senderProfile = sp;
      if (!senderProfile) return json({ error: "profile_required" }, 404);

      const recipientUid = thread.user_a === user.id ? thread.user_b : thread.user_a;
      if (recipientUid === user.id) return json({ ok: true, skipped: "self" });

      const { data: rp } = await supabase
        .from("profiles")
        .select("id,user_id,full_name")
        .eq("user_id", recipientUid)
        .maybeSingle();
      recipientProfile = rp;
      if (!recipientProfile) return json({ error: "recipient_not_found" }, 404);

      // First message only: count messages in this thread.
      const { count: msgCount } = await supabase
        .from("chat_messages")
        .select("id", { count: "exact", head: true })
        .eq("thread_id", threadId);
      if ((msgCount ?? 0) > 1) return json({ ok: true, skipped: "not_first_message" });
      isFirst = true;
    }

    if (!recipientProfile?.user_id) return json({ ok: true, skipped: "no_recipient_account" });

    // Recipient email.
    const { data: recipientAuth } = await supabase.auth.admin.getUserById(recipientProfile.user_id);
    const recipientEmail = (recipientAuth?.user?.email || "").trim().toLowerCase();
    if (!recipientEmail || !EMAIL_REGEX.test(recipientEmail)) return json({ ok: true, skipped: "no_email" });
    if (recipientEmail.endsWith(TEST_EMAIL_SUFFIX)) return json({ ok: true, skipped: "test_account" });

    const senderFirst = cleanName(senderProfile.full_name);

    // Dedup / first-time checks against contact_alerts.
    const { data: existing } = await supabase
      .from("contact_alerts")
      .select("id,alert_type,status,created_at,resend_email_id")
      .eq("sender_profile_id", senderProfile.id)
      .eq("receiver_profile_id", recipientProfile.id)
      .eq("alert_type", type)
      .maybeSingle();

    if (existing) return json({ ok: true, skipped: "already_alerted" });

    if (type === "interest") {
      // If a first message alert happened very recently, prefer the message.
      const { data: recentMsg } = await supabase
        .from("contact_alerts")
        .select("id,created_at")
        .eq("sender_profile_id", senderProfile.id)
        .eq("receiver_profile_id", recipientProfile.id)
        .eq("alert_type", "message")
        .gte("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString())
        .maybeSingle();
      if (recentMsg) return json({ ok: true, skipped: "message_preferred" });
    } else {
      // If an interest alert is still scheduled, cancel it (prefer message).
      const { data: recentInterest } = await supabase
        .from("contact_alerts")
        .select("id,status,resend_email_id,created_at")
        .eq("sender_profile_id", senderProfile.id)
        .eq("receiver_profile_id", recipientProfile.id)
        .eq("alert_type", "interest")
        .maybeSingle();

      if (recentInterest) {
        const createdAt = new Date(recentInterest.created_at).getTime();
        const recent = Date.now() - createdAt < 5 * 60 * 1000;
        if (recentInterest.status === "scheduled" && recentInterest.resend_email_id) {
          await cancelScheduled(resendKey, recentInterest.resend_email_id);
          await supabase
            .from("contact_alerts")
            .update({ status: "cancelled" })
            .eq("id", recentInterest.id);
        } else if (recent) {
          // Interest email already sent very recently; skip the message to avoid a double.
          return json({ ok: true, skipped: "interest_already_sent" });
        }
      }
    }

    // Build email.
    const isInterest = type === "interest";
    const subject = isInterest
      ? "💕 Someone is interested in you on MySoulmates"
      : "💬 You have a new message on MySoulmates";
    const line = isInterest
      ? `${senderFirst} showed interest in you on MySoulmates.`
      : `${senderFirst} sent you a message on MySoulmates.`;
    const button = isInterest ? "Log in to see who's interested in you" : "Log in to see who messaged you";
    const nextPath = isInterest ? "/interests" : `/chat/${threadId}`;
    const href = `${siteUrl}/login?next=${encodeURIComponent(nextPath)}`;
    const image = isInterest ? "art-interest.png" : "art-message.png";

    const html = emailHtml({ siteUrl, image, heading: subject, line, button, href });
    const text = emailText({ line, href });

    // Send or schedule.
    let resendEmailId: string | null = null;
    if (isInterest) {
      const scheduledAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [recipientEmail],
          subject,
          html,
          text,
          scheduled_at: scheduledAt,
        }),
      });
      if (!resendRes.ok) {
        const detail = await resendRes.text().catch(() => "");
        console.error("Resend rejected contact alert:", resendRes.status, detail.slice(0, 300));
        return json({ error: "email_failed", status: resendRes.status }, 502);
      }
      const data = await resendRes.json().catch(() => ({}));
      resendEmailId = typeof data?.id === "string" ? data.id : null;

      const { error: insertErr } = await supabase.from("contact_alerts").insert({
        sender_profile_id: senderProfile.id,
        receiver_profile_id: recipientProfile.id,
        alert_type: "interest",
        status: "scheduled",
        resend_email_id: resendEmailId,
        scheduled_at: scheduledAt,
      });
      if (insertErr) {
        // Race: another call won; cancel the email we just scheduled.
        if (resendEmailId) await cancelScheduled(resendKey, resendEmailId);
        return json({ ok: true, skipped: "race_lost" });
      }
    } else {
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [recipientEmail],
          subject,
          html,
          text,
        }),
      });
      if (!resendRes.ok) {
        const detail = await resendRes.text().catch(() => "");
        console.error("Resend rejected contact alert:", resendRes.status, detail.slice(0, 300));
        return json({ error: "email_failed", status: resendRes.status }, 502);
      }
      const data = await resendRes.json().catch(() => ({}));
      resendEmailId = typeof data?.id === "string" ? data.id : null;

      const { error: insertErr } = await supabase.from("contact_alerts").insert({
        sender_profile_id: senderProfile.id,
        receiver_profile_id: recipientProfile.id,
        alert_type: "message",
        status: "sent",
        resend_email_id: resendEmailId,
        sent_at: new Date().toISOString(),
      });
      if (insertErr) {
        return json({ ok: true, skipped: "race_lost" });
      }
    }

    return json({ ok: true, sent: true, type });
  } catch (err: any) {
    console.error("Unexpected error in contact-alert:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
}
);