/**
 * unlock-access-email
 *
 * After an admin unlocks waiting members, email each newly unlocked member
 * that their account now has free access. Reuses the existing Resend sender
 * and the branded email template.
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

function cleanFirstName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return "there";
  return name.split(/\s+/)[0];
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
                  After you log in you will land inside MySoulmates where you can connect.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 26px;border-top:1px solid #F0E7E5;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#9A8D91;">
                  MySoulmates · Intentional Nigerian matchmaking · Private by default.<br />
                  You are receiving this because your MySoulmates account was unlocked.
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
  return [opts.line, "", `Log in to start connecting: ${opts.href}`, "", "MySoulmates · Intentional Nigerian matchmaking · Private by default."].join(
    "\n"
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

    const { data: adminProfile } = await supabase
      .from("profiles")
      .select("id")
      .eq("user_id", user.id)
      .eq("is_admin", true)
      .maybeSingle();
    if (!adminProfile) return json({ error: "forbidden" }, 403);

    let body: any;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Malformed JSON body." }, 400);
    }

    const profileIds = Array.isArray(body?.profile_ids)
      ? body.profile_ids.filter((id: unknown) => typeof id === "string")
      : [];
    if (profileIds.length === 0) return json({ ok: true, sent: 0 });

    const { data: knobRow } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "unlock_email_alerts")
      .maybeSingle();
    const knobOn = (knobRow?.value ?? "true") === "true";
    if (!knobOn) return json({ ok: true, sent: 0, skipped: "knob_off" });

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

    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, user_id, full_name, account_status, access_granted_email_sent")
      .in("id", profileIds);

    let sent = 0;
    for (const profile of profiles ?? []) {
      if (profile.account_status !== "free") continue;
      if (profile.access_granted_email_sent) continue;

      const { data: authUser } = await supabase.auth.admin.getUserById(profile.user_id);
      const email = authUser?.user?.email;
      if (!email) continue;

      const firstName = cleanFirstName(profile.full_name);
      const line = `Hi ${firstName}, great news — your MySoulmates account has been unlocked with free access. You can log in now and start connecting with your matches using your free connections. Someone could be waiting for you — come and see.`;
      const href = `${siteUrl}/login?next=/discover`;

      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: "🎉 Good news — your MySoulmates account is now open",
          html: emailHtml({
            siteUrl,
            image: "art-interest.png",
            heading: "Your account is now open",
            line,
            button: "Log in and start connecting",
            href,
          }),
          text: emailText({ line, href }),
        }),
      });

      if (resendRes.ok) {
        sent += 1;
        await supabase
          .from("profiles")
          .update({ access_granted_email_sent: true })
          .eq("id", profile.id)
          .eq("access_granted_email_sent", false);
      } else {
        const errText = await resendRes.text().catch(() => "");
        console.error("unlock-access-email send failed", profile.id, resendRes.status, errText);
      }

      await sleep(150);
    }

    console.log("unlock-access-email sent", sent, "of", profileIds.length);
    return json({ ok: true, sent });
  } catch (err: any) {
    console.error("Unexpected error in unlock-access-email:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
});
