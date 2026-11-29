/**
 * email-broadcast
 *
 * Admin-only email desk. Sends one message to the inbox of every registered
 * account — including people who signed up and never came back inside the app.
 *
 * This is deliberately separate from the in-app "general message"
 * (announcements): that one only shows on a member's dashboard, this one lands
 * in their email.
 *
 * Actions:
 *   audience — how many registered addresses would receive the message
 *   send     — { subject, body } fan out through Resend (batches of 100)
 *   history  — the last broadcasts, newest first
 *
 * Secrets: SUPABASE_URL, SUPABASE_SECRET_KEYS (or SUPABASE_SERVICE_ROLE_KEY),
 * RESEND_API_KEY, SITE_URL, BROADCAST_FROM_EMAIL (optional).
 */

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEST_EMAIL_SUFFIX = "@mysoulmates-test.invalid";
const MAX_RECIPIENTS = 5000;
const BATCH_SIZE = 100;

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

function cleanString(val: unknown): string {
  if (typeof val !== "string") return "";
  return val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
}

// Two-step sign-in (authenticator app), same rule as admin-api.
const REQUIRE_MFA = true;

function getJwtAssuranceLevel(jwt: string): string | null {
  try {
    const part = jwt.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return typeof payload.aal === "string" ? payload.aal : null;
  } catch {
    return null;
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function paragraphs(value: string) {
  return value
    .split(/\n{2,}/)
    .map(
      (block) =>
        `                <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#3E3336;">${escapeHtml(
          block
        ).replace(/\n/g, "<br />")}</p>`
    )
    .join("\n");
}

function broadcastHtml(subject: string, body: string, siteUrl: string) {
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
              <td style="padding:26px 28px 10px;">
                <h1 style="margin:0 0 18px;color:#221A1C;font-size:22px;line-height:1.3;">${escapeHtml(
                  subject
                )}</h1>
${paragraphs(body)}
                <p style="margin:0 0 22px;">
                  <a href="${siteUrl}/dashboard" style="display:inline-block;background:#7A1B33;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">
                    Open MySoulmates
                  </a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 26px;border-top:1px solid #F0E7E5;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#9A8D91;">
                  MySoulmates · Intentional Nigerian matchmaking · Private by default.<br />
                  You are receiving this because you have a MySoulmates account.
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

function broadcastText(subject: string, body: string, siteUrl: string) {
  return [
    subject,
    "",
    body,
    "",
    `Open MySoulmates: ${siteUrl}/dashboard`,
    "",
    "MySoulmates · Intentional Nigerian matchmaking · Private by default.",
  ].join("\n");
}

/**
 * Every registered account with a usable address. Test accounts used while
 * building are skipped so they never receive real mail.
 */
async function listRecipients(supabase: any) {
  const found: string[] = [];
  let skipped = 0;

  for (let page = 1; page <= 25; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;

    const users = data?.users || [];
    for (const candidate of users) {
      const email = (candidate.email || "").trim().toLowerCase();
      if (!email || !EMAIL_REGEX.test(email)) continue;
      if (email.endsWith(TEST_EMAIL_SUFFIX)) {
        skipped++;
        continue;
      }
      found.push(email);
    }

    if (users.length < 200) break;
  }

  return { recipients: [...new Set(found)], skipped };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const supabase = getSupabaseAdmin();

    // 1. Verify the bearer token.
    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization") || "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) return json({ error: "unauthorized" }, 401);

    const jwt = authHeader.substring(7).trim();
    if (!jwt) return json({ error: "unauthorized" }, 401);

    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) return json({ error: "unauthorized" }, 401);

    const user = userData.user;
    if (!user.email_confirmed_at) return json({ error: "unauthorized" }, 401);

    const userEmail = (user.email || "").trim().toLowerCase();
    if (!userEmail) return json({ error: "unauthorized" }, 401);

    // 2. Must be an active admin, signed in with two-step verification.
    const { data: adminRecord, error: adminQueryErr } = await supabase
      .from("admins")
      .select("email, display_name, is_active")
      .eq("email", userEmail)
      .eq("is_active", true)
      .maybeSingle();

    if (adminQueryErr) {
      console.error("Error looking up admin record:", adminQueryErr);
      return json({ error: "Internal server error." }, 500);
    }

    if (!adminRecord) return json({ error: "forbidden" }, 403);
    if (REQUIRE_MFA && getJwtAssuranceLevel(jwt) !== "aal2") {
      return json({ error: "mfa_required" }, 403);
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Malformed JSON body." }, 400);
    }

    const action = body?.action;

    // ------------------------------------------------------------------
    // audience
    // ------------------------------------------------------------------
    if (action === "audience") {
      const { recipients, skipped } = await listRecipients(supabase);
      return json({ ok: true, count: recipients.length, skipped_test: skipped });
    }

    // ------------------------------------------------------------------
    // history
    // ------------------------------------------------------------------
    if (action === "history") {
      const { data: rows, error: listErr } = await supabase
        .from("email_broadcasts")
        .select(
          "id, subject, body, audience, recipients, sent_count, failed_count, status, error, created_by, created_at, finished_at"
        )
        .order("created_at", { ascending: false })
        .limit(20);

      if (listErr) {
        console.error("Error listing email broadcasts:", listErr);
        return json({ error: "Failed to load sent emails." }, 500);
      }

      return json({ ok: true, rows: rows || [] });
    }

    // ------------------------------------------------------------------
    // send
    // ------------------------------------------------------------------
    if (action === "send") {
      const subject = cleanString(body.subject).slice(0, 160);
      const messageBody = cleanString(body.body).slice(0, 4000);

      if (subject.length < 3 || messageBody.length < 3) {
        return json({ error: "Add a subject and a message before sending." }, 400);
      }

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

      let recipients: string[] = [];
      let skipped = 0;
      try {
        const resolved = await listRecipients(supabase);
        recipients = resolved.recipients;
        skipped = resolved.skipped;
      } catch (err: any) {
        console.error("Could not list recipients:", err?.message || err);
        return json({ error: "Could not read the member list. Try again." }, 500);
      }

      if (recipients.length === 0) {
        return json({ error: "There are no registered email addresses yet." }, 400);
      }
      if (recipients.length > MAX_RECIPIENTS) {
        return json(
          { error: `Too many addresses for one send (${recipients.length}). Send in smaller groups.` },
          400
        );
      }

      const { data: broadcast, error: insertErr } = await supabase
        .from("email_broadcasts")
        .insert({
          subject,
          body: messageBody,
          audience: "all",
          recipients: recipients.length,
          created_by: userEmail,
        })
        .select("id")
        .single();

      if (insertErr || !broadcast) {
        console.error("Error creating broadcast record:", insertErr);
        return json({ error: "Failed to start the email send." }, 500);
      }

      const html = broadcastHtml(subject, messageBody, siteUrl);
      const text = broadcastText(subject, messageBody, siteUrl);

      let sent = 0;
      let failed = 0;
      let firstError: string | null = null;

      for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
        const chunk = recipients.slice(i, i + BATCH_SIZE);

        try {
          const resendRes = await fetch("https://api.resend.com/emails/batch", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(
              chunk.map((to) => ({ from, to: [to], subject, html, text }))
            ),
          });

          if (!resendRes.ok) {
            const detail = await resendRes.text().catch(() => "");
            console.error("Resend rejected a broadcast batch:", resendRes.status, detail.slice(0, 300));
            failed += chunk.length;
            if (!firstError) {
              firstError = `Resend rejected ${chunk.length} message(s) (${resendRes.status}).`;
            }
          } else {
            sent += chunk.length;
          }
        } catch (err: any) {
          console.error("Network error sending a broadcast batch:", err?.message || err);
          failed += chunk.length;
          if (!firstError) firstError = "Some messages could not be delivered (network error).";
        }

        // Resend allows ~2 requests a second.
        if (i + BATCH_SIZE < recipients.length) {
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }

      const status = failed === 0 ? (sent > 0 ? "sent" : "failed") : sent > 0 ? "partial" : "failed";

      await supabase
        .from("email_broadcasts")
        .update({
          sent_count: sent,
          failed_count: failed,
          status,
          error: firstError,
          finished_at: new Date().toISOString(),
        })
        .eq("id", broadcast.id);

      await supabase.from("admin_audit").insert({
        admin_email: userEmail,
        action: "send_email_broadcast",
        target_type: "email_broadcast",
        target_id: broadcast.id,
        details: { subject, recipients: recipients.length, sent, failed, skipped_test: skipped },
      });

      const { data: saved } = await supabase
        .from("email_broadcasts")
        .select(
          "id, subject, body, audience, recipients, sent_count, failed_count, status, error, created_by, created_at, finished_at"
        )
        .eq("id", broadcast.id)
        .maybeSingle();

      return json({
        ok: true,
        recipients: recipients.length,
        sent,
        failed,
        skipped_test: skipped,
        status,
        broadcast: saved,
      });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (err: any) {
    console.error("Unexpected error in email-broadcast:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
});
