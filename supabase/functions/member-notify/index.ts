/**
 * member-notify
 *
 * Public (anon-callable) helper that sends the welcome email. It is safe to
 * call more than once from the client: the address must belong to a real
 * account, and `member_welcome_emails` records the address so a member is
 * welcomed exactly once, ever.
 *
 * Deployment secrets used: SUPABASE_URL, SUPABASE_SECRET_KEYS (or
 * SUPABASE_SERVICE_ROLE_KEY), RESEND_API_KEY, SITE_URL.
 */

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function welcomeHtml(siteUrl: string) {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#FAF7F5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#221A1C;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F5;padding:28px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #EADFDC;">
            <tr>
              <td style="background:#7A1B33;padding:26px 28px;">
                <p style="margin:0;color:#F3E0B8;font-size:12px;letter-spacing:0.18em;text-transform:uppercase;">MySoulmates</p>
                <h1 style="margin:8px 0 0;color:#FFFFFF;font-size:24px;line-height:1.25;">Welcome — your search just got intentional.</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 28px 8px;">
                <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#3E3336;">
                  Thank you for joining MySoulmates. Your account is ready, and your profile is
                  what serious, marriage-minded members will see when we match you.
                </p>
                <p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#3E3336;">
                  Here is how to get the most out of your first week:
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
                  <tr>
                    <td style="padding:10px 0;border-bottom:1px solid #F0E7E5;font-size:14px;line-height:1.6;color:#3E3336;">
                      <strong>1. Complete your profile.</strong> A clear photo and an honest bio are
                      what get you introduced.
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0;border-bottom:1px solid #F0E7E5;font-size:14px;line-height:1.6;color:#3E3336;">
                      <strong>2. Browse your matches.</strong> Free members see four compatible
                      profiles in full — photos, values and all.
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0;font-size:14px;line-height:1.6;color:#3E3336;">
                      <strong>3. Unlock more when you are ready.</strong> A plan opens the rest of
                      the profiles and their WhatsApp contact.
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 22px;">
                  <a href="${siteUrl}/dashboard" style="display:inline-block;background:#7A1B33;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">
                    Open my matches
                  </a>
                </p>
                <p style="margin:0 0 6px;font-size:13px;line-height:1.6;color:#7A6C70;">
                  You can also install MySoulmates on your phone from the site — it opens full
                  screen, like an app.
                </p>
                <p style="margin:0 0 22px;font-size:13px;line-height:1.6;color:#7A6C70;">
                  Need help? Reply to this email or reach us on
                  <a href="${siteUrl}" style="color:#7A1B33;">mysoulmates.com.ng</a>.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 26px;border-top:1px solid #F0E7E5;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#9A8D91;">
                  MySoulmates · Intentional Nigerian matchmaking · Private by default.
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

function welcomeText(siteUrl: string) {
  return [
    "Welcome to MySoulmates.",
    "",
    "Your account is ready. A few things that help in your first week:",
    "1. Complete your profile (a clear photo and an honest bio).",
    "2. Browse your matches — free members see four compatible profiles in full.",
    "3. Unlock more profiles and their WhatsApp contact whenever you choose a plan.",
    "",
    `Open your matches: ${siteUrl}/dashboard`,
    "",
    "You can also install MySoulmates on your phone from the site.",
    "Need help? Just reply to this email.",
    "",
    "MySoulmates · Intentional Nigerian matchmaking · Private by default.",
  ].join("\n");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Malformed JSON body." }, 400);
    }

    if (body?.action !== "welcome") {
      return json({ error: "unknown_action" }, 400);
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
      return json({ error: "invalid_email" }, 400);
    }

    const supabase = getSupabaseAdmin();

    // Only real accounts get mail: this endpoint cannot be used to email
    // strangers, and an unknown address answers the same way.
    let user: { id: string; email?: string | null } | null = null;
    for (let page = 1; page <= 10 && !user; page++) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      if (error) {
        console.error("listUsers failed:", error.message);
        return json({ error: "Server error." }, 500);
      }
      const found = (data?.users || []).find(
        (candidate: any) => (candidate.email || "").toLowerCase() === email
      );
      user = found ? { id: found.id, email: found.email } : null;
      if (!data?.users || data.users.length < 200) break;
    }

    if (!user) return json({ ok: true, sent: false, reason: "not_found" });

    const { data: alreadySent } = await supabase
      .from("member_welcome_emails")
      .select("email")
      .eq("email", email)
      .maybeSingle();

    if (alreadySent) return json({ ok: true, sent: false, reason: "already_sent" });

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const siteUrl = (Deno.env.get("SITE_URL") || "https://mysoulmates.com.ng").replace(/\/+$/, "");
    if (!resendKey) {
      console.error("Missing secret: RESEND_API_KEY");
      return json({ error: "Server configuration error" }, 500);
    }

    const from = Deno.env.get("WELCOME_FROM_EMAIL") || "MySoulmates <hello@mysoulmates.com.ng>";

    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "Welcome to MySoulmates — your account is ready",
        html: welcomeHtml(siteUrl),
        text: welcomeText(siteUrl),
      }),
    });

    if (!resendRes.ok) {
      const detail = await resendRes.text().catch(() => "");
      console.error("Resend rejected the welcome email:", resendRes.status, detail.slice(0, 300));
      return json({ error: "email_failed", status: resendRes.status }, 502);
    }

    await supabase.from("member_welcome_emails").insert({ email, user_id: user.id });

    return json({ ok: true, sent: true });
  } catch (err: any) {
    console.error("Unexpected error in member-notify:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
});
