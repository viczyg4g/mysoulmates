/**
 * send-push
 *
 * Called by a Supabase Database Webhook on `public.notifications` INSERT.
 * Sends a Web Push to every live subscription of the recipient and removes
 * subscriptions the push service reports as gone (404 / 410).
 *
 * Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, WEBHOOK_SECRET (optional but
 * recommended), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 *
 * Push payloads carry only a title, a short body and an in-app URL — never a
 * phone number or any private detail.
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

function serviceKey() {
  try {
    const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.default === "string") return parsed.default;
    }
  } catch {
    // fall through
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = serviceKey();
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  const webhookSecret = Deno.env.get("WEBHOOK_SECRET") || "";

  if (!url || !key || !publicKey || !privateKey) {
    console.error("send-push is missing its server configuration.");
    return json({ error: "Server configuration error." }, 500);
  }

  if (webhookSecret) {
    const provided =
      req.headers.get("x-webhook-secret") ||
      (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (provided !== webhookSecret && provided !== key) {
      return json({ error: "unauthorized" }, 401);
    }
  } else {
    const provided = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (provided !== key) return json({ error: "unauthorized" }, 401);
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Malformed JSON body." }, 400);
  }

  const record = payload?.record;
  if (!record || payload?.table !== "notifications" || !record.user_id) {
    return json({ ok: true, skipped: "not_a_notification_insert" });
  }

  // Never push to a member who turned push off.
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: profile } = await supabase
    .from("profiles")
    .select("notify_push")
    .eq("user_id", record.user_id)
    .maybeSingle();

  if (profile && profile.notify_push === false) {
    return json({ ok: true, skipped: "push_disabled" });
  }

  const { data: subscriptions, error } = await supabase
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("user_id", record.user_id);

  if (error) {
    console.error("Could not read push subscriptions:", error.message);
    return json({ error: "Could not read subscriptions." }, 500);
  }

  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT") || "mailto:hello@mysoulmates.com.ng",
    publicKey,
    privateKey
  );

  const targetUrl = record.url || "/interests";
  const threadMatch = targetUrl.match(/\/chat\/([0-9a-f-]+)/i);
  const tag = threadMatch
    ? `chat-thread-${threadMatch[1]}`
    : record.id
      ? `notification-${record.id}`
      : "mysoulmates-notification";

  const body = JSON.stringify({
    title: record.title || "MySoulmates",
    body: record.body || "Someone is interested in you 💌",
    url: targetUrl,
    tag,
    renotify: true,
  });

  let sent = 0;
  let removed = 0;

  for (const item of subscriptions || []) {
    try {
      await webpush.sendNotification(
        { endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } },
        body,
        { TTL: 60 * 60 * 24 }
      );
      sent += 1;
    } catch (err: any) {
      const status = Number(err?.statusCode || 0);
      if (status === 404 || status === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", item.id);
        removed += 1;
      } else {
        console.error("Push failed:", status || err?.message || err);
      }
    }
  }

  return json({ ok: true, sent, removed });
});
