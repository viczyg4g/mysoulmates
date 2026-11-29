import { createClient } from "npm:@supabase/supabase-js@2";

function getSupabaseAdmin() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  let serviceKey = "";

  try {
    const rawKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (rawKeys) {
      const parsed = JSON.parse(rawKeys);
      if (parsed && typeof parsed.default === "string") {
        serviceKey = parsed.default;
      }
    }
  } catch {
    // Fall back to SUPABASE_SERVICE_ROLE_KEY
  }

  if (!serviceKey) {
    serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  }

  if (!supabaseUrl) {
    console.error("Missing secret: SUPABASE_URL");
    throw new Error("Server configuration error");
  }
  if (!serviceKey) {
    console.error("Missing secret: SUPABASE_SERVICE_ROLE_KEY");
    throw new Error("Server configuration error");
  }

  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
}

// Compute HMAC-SHA256 hex representation
async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message)
  );
  const hashArray = Array.from(new Uint8Array(signatureBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Constant-time string comparison to prevent timing attacks
function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Generate 32 cryptographically random bytes encoded as base64url
function generateAccessToken(): string {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  let binary = "";
  for (let i = 0; i < randomBytes.length; i++) {
    binary += String.fromCharCode(randomBytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// ---- Stage 9: alerts and safe notes ----------------------------------------

// Event types we handle besides collection.succeeded. They NEVER grant access.
const NON_SUCCESS_TYPES = ["collection.underpaid", "collection.failed", "checkout.expired"];

// Sends a short private message to the owner on Telegram. Never throws, never
// blocks payment processing, and never logs the bot token.
async function notifyTelegram(text: string): Promise<void> {
  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const chatId = Deno.env.get("TELEGRAM_CHAT_ID");
    if (!botToken || !chatId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 500),
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch (_e) {
    console.error("Telegram notification failed (ignored).");
  }
}

// Builds a short plain-text note from whichever simple fields Bachs sent.
// Only strings and numbers are copied, each cut short.
function shortNote(prefix: string, data: any): string {
  const keys = [
    "amount", "expected_amount", "received_amount", "underpaid_amount",
    "currency", "failure_reason", "failure_message", "reason", "message",
  ];
  const parts: string[] = [];
  for (const key of keys) {
    const v = data ? data[key] : undefined;
    if (typeof v === "string" || typeof v === "number") {
      parts.push(`${key}=${String(v).replace(/[\x00-\x1F\x7F]/g, " ").slice(0, 60)}`);
    }
  }
  return `${prefix}${parts.length ? " (" + parts.join(", ") + ")" : ""}`.slice(0, 400);
}

async function firstNameForLead(supabase: any, leadId: string | null): Promise<string> {
  if (!leadId) return "Member";
  try {
    const { data: lead } = await supabase.from("leads").select("full_name").eq("id", leadId).maybeSingle();
    const first = lead?.full_name ? String(lead.full_name).trim().split(/\s+/)[0] : "";
    return first || "Member";
  } catch (_e) {
    return "Member";
  }
}

function naira(value: unknown): string {
  const n = Number(value);
  return isNaN(n) ? "?" : "NGN " + n.toLocaleString("en-NG");
}

Deno.serve(async (req: Request) => {
  // Webhooks from Bachs must be POST
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    // trim() protects against a stray space or line break copied together with the secret
    const webhookSecret = (Deno.env.get("BACHS_WEBHOOK_SECRET") || "").trim();
    if (!webhookSecret) {
      console.error("Missing secret: BACHS_WEBHOOK_SECRET");
      return new Response(JSON.stringify({ error: "Server configuration error." }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Read the RAW request body BEFORE any JSON parsing
    const rawBody = await req.text();

    // 1. Signature Verification: Prefer V2, fall back to V1
    const sigV2Header = req.headers.get("X-Bachs-Signature-V2") || req.headers.get("x-bachs-signature-v2");
    const sigV1Header = req.headers.get("X-Bachs-Signature") || req.headers.get("x-bachs-signature");
    const timestampHeader = req.headers.get("X-Bachs-Timestamp") || req.headers.get("x-bachs-timestamp");

    let timestamp: string | null = null;
    const candidateSignatures: string[] = [];

    if (sigV2Header) {
      // V2 header format: "t=1700000000,v1=sig1,v1=sig2"
      const parts = sigV2Header.split(",").map((p) => p.trim());
      for (const part of parts) {
        if (part.startsWith("t=")) {
          timestamp = part.substring(2);
        } else if (part.startsWith("v1=")) {
          candidateSignatures.push(part.substring(3).toLowerCase());
        }
      }
    }

    // Fall back to V1 headers if V2 was missing or incomplete
    if (!timestamp && timestampHeader) {
      timestamp = timestampHeader.trim();
    }
    if (candidateSignatures.length === 0 && sigV1Header) {
      candidateSignatures.push(sigV1Header.trim().toLowerCase());
    }

    if (!timestamp || candidateSignatures.length === 0) {
      console.warn("Bachs webhook missing required timestamp or signature headers");
      return new Response(JSON.stringify({ error: "Missing signature headers." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Reject timestamps older than 300 seconds (or skewed into the future by >300s)
    const timestampNum = parseInt(timestamp, 10);
    if (isNaN(timestampNum)) {
      return new Response(JSON.stringify({ error: "Malformed timestamp header." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const currentEpochSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(currentEpochSeconds - timestampNum) > 300) {
      console.warn("Bachs webhook timestamp expired or skewed:", timestampNum, "current:", currentEpochSeconds);
      return new Response(JSON.stringify({ error: "Webhook timestamp expired." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Compute expected signature: HMAC-SHA256 hex of "{timestamp}.{raw_body}"
    const signedPayload = `${timestamp}.${rawBody}`;
    const expectedSignature = (await computeHmacSha256Hex(webhookSecret, signedPayload)).toLowerCase();

    // Constant-time check: accept if ANY signature candidate matches
    let signatureMatches = false;
    for (const cand of candidateSignatures) {
      if (constantTimeCompare(cand, expectedSignature)) {
        signatureMatches = true;
        break;
      }
    }

    if (!signatureMatches) {
      console.warn("Bachs webhook signature verification failed");
      return new Response(JSON.stringify({ error: "Invalid signature." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 2. Parse JSON leniently
    let event: any;
    try {
      event = JSON.parse(rawBody);
    } catch (parseErr) {
      console.error("Malformed JSON payload in webhook:", parseErr);
      return new Response(JSON.stringify({ error: "Invalid JSON." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!event || !event.id) {
      return new Response(JSON.stringify({ error: "Missing event identifier." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const supabase = getSupabaseAdmin();

    // Insert into webhook_events ignoring conflicts, check if already processed
    const { data: existingEvent, error: fetchEventErr } = await supabase
      .from("webhook_events")
      .select("event_id, processed")
      .eq("event_id", event.id)
      .maybeSingle();

    if (fetchEventErr) {
      console.error("Error querying webhook_events:", fetchEventErr);
      return new Response(JSON.stringify({ error: "Database error." }), { status: 500 });
    }

    if (existingEvent && existingEvent.processed) {
      // Duplicate event delivery already processed
      return new Response(JSON.stringify({ status: "already_processed" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!existingEvent) {
      const { error: insertEventErr } = await supabase.from("webhook_events").insert({
        event_id: event.id,
        event_type: event.type || "unknown",
        payload: event,
        processed: false,
      });

      if (insertEventErr) {
        // May have been inserted concurrently
        console.warn("Could not insert webhook event record (possible concurrency):", insertEventErr.message);
      }
    }

    // 3. Check event type: collection.succeeded grants access; the other handled
    //    types only record what happened. Anything else is ignored.
    if (event.type !== "collection.succeeded" && !NON_SUCCESS_TYPES.includes(event.type)) {
      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      return new Response(JSON.stringify({ status: "ignored_event_type" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 4. Find payment by data.reference (our payments.id), then fallback to data.checkout_id
    const data = event.data || {};
    let payment: any = null;

    // 4a. Boost purchases arrive through this same webhook with
    //     metadata.product_type = 'boost'. They are handled before the plan
    //     lookup so a boost reference is never reported as an unknown payment.
    const isBoost =
      data?.metadata?.product_type === "boost" ||
      (typeof data?.reference === "string" && data.reference.length > 0 && data?.metadata?.boost_purchase_id);

    if (isBoost) {
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      let purchase: any = null;

      const purchaseKey =
        typeof data.metadata?.boost_purchase_id === "string" && UUID.test(data.metadata.boost_purchase_id)
          ? data.metadata.boost_purchase_id
          : typeof data.reference === "string" && UUID.test(data.reference)
          ? data.reference
          : null;

      if (purchaseKey) {
        const { data: found, error: findErr } = await supabase
          .from("boost_purchases")
          .select("id, user_id, package_id, amount_naira, currency, status")
          .eq("id", purchaseKey)
          .maybeSingle();

        if (findErr) {
          console.error("Database error looking up boost purchase:", findErr);
          return new Response(JSON.stringify({ error: "Database error." }), { status: 500 });
        }
        purchase = found;
      }

      if (!purchase) {
        console.warn("Boost webhook for unknown purchase. Reference:", data.reference);
        await supabase
          .from("webhook_events")
          .update({ processed: true })
          .eq("event_id", event.id);
        return new Response(JSON.stringify({ status: "boost_not_found" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (event.type !== "collection.succeeded") {
        if (purchase.status === "pending") {
          await supabase
            .from("boost_purchases")
            .update({
              status: "failed",
              note: shortNote("Boost payment not completed", data),
            })
            .eq("id", purchase.id);
        }

        await supabase
          .from("webhook_events")
          .update({ processed: true })
          .eq("event_id", event.id);

        return new Response(JSON.stringify({ status: "boost_recorded_" + event.type }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (purchase.status === "paid") {
        await supabase
          .from("webhook_events")
          .update({ processed: true })
          .eq("event_id", event.id);
        return new Response(JSON.stringify({ status: "boost_already_paid" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      const boostCents = Math.round(parseFloat(String(data.amount || "0")) * 100);
      const boostExpected = Math.round(parseFloat(String(purchase.amount_naira || "0")) * 100);

      if (data.currency !== "NGN" || boostCents < boostExpected) {
        await supabase
          .from("boost_purchases")
          .update({
            status: "failed",
            note: `Review required. currency=${data.currency}, received=${data.amount}, expected=${purchase.amount_naira}`,
          })
          .eq("id", purchase.id);

        await supabase
          .from("webhook_events")
          .update({ processed: true })
          .eq("event_id", event.id);

        await notifyTelegram(
          `A boost payment needs review (amount or currency did not match).\nReceived ${naira(data.amount)}, expected ${naira(purchase.amount_naira)}.`
        );

        return new Response(JSON.stringify({ status: "boost_needs_review" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      const { error: boostPayErr } = await supabase
        .from("boost_purchases")
        .update({
          status: "paid",
          paid_at: new Date().toISOString(),
          bachs_checkout_id: data.checkout_id || null,
        })
        .eq("id", purchase.id)
        .in("status", ["pending", "failed"]);

      if (boostPayErr) {
        console.error("Database error marking boost purchase paid:", boostPayErr);
        return new Response(JSON.stringify({ error: "Failed to update the boost purchase." }), {
          status: 500,
        });
      }

      // One payment can only ever create one boost.
      const { data: granted, error: grantErr } = await supabase.rpc("grant_boost_from_purchase", {
        p_purchase_id: purchase.id,
      });

      if (grantErr) {
        console.error("Failed to grant the boost:", grantErr);
        return new Response(JSON.stringify({ error: "Failed to activate the boost." }), {
          status: 500,
        });
      }

      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      await notifyTelegram(
        `Boost payment received.\nAmount: ${naira(data.amount)}\nPurchase: ${purchase.id}`
      );

      return new Response(JSON.stringify({ status: "boost_success", granted }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (data.reference && typeof data.reference === "string" && UUID_REGEX.test(data.reference)) {
      const { data: pByRef, error: refLookupErr } = await supabase
        .from("payments")
        .select("id, lead_id, plan_id, plan_name, amount_ngn, currency, status, access_token")
        .eq("id", data.reference)
        .maybeSingle();
      if (refLookupErr) {
        // Database problem: do NOT treat as "unknown payment". Return 500 so Bachs retries.
        console.error("Database error looking up payment by reference:", refLookupErr);
        return new Response(JSON.stringify({ error: "Database error." }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      }
      payment = pByRef;
    }

    // Some event layouts carry the checkout id as data.id (used only as a lookup key)
    const checkoutKey =
      typeof data.checkout_id === "string" && data.checkout_id
        ? data.checkout_id
        : typeof data.id === "string" && data.id
        ? data.id
        : "";

    if (!payment && checkoutKey) {
      const { data: pByCheckout, error: checkoutLookupErr } = await supabase
        .from("payments")
        .select("id, lead_id, plan_id, plan_name, amount_ngn, currency, status, access_token")
        .eq("bachs_checkout_id", checkoutKey)
        .maybeSingle();
      if (checkoutLookupErr) {
        console.error("Database error looking up payment by checkout id:", checkoutLookupErr);
        return new Response(JSON.stringify({ error: "Database error." }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      }
      payment = pByCheckout;
    }

    if (!payment) {
      console.warn("Webhook received for unknown payment. Reference:", data.reference, "checkout_id:", data.checkout_id);
      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      return new Response(JSON.stringify({ status: "payment_not_found" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 4b. Underpaid / failed / expired: record what happened. These events can
    //     NEVER grant access, and they never change a payment that is already
    //     paid or refunded.
    if (event.type !== "collection.succeeded") {
      let newStatus: string | null = null;
      let newNote: string | null = null;
      let allowedFrom: string[] = [];

      if (payment.status === "paid" || payment.status === "refunded") {
        // final states: leave untouched
      } else if (event.type === "collection.underpaid") {
        newStatus = "needs_review";
        newNote = shortNote("Underpaid: the customer paid less than the plan price", data);
        allowedFrom = ["pending", "expired", "failed", "needs_review"];
      } else if (event.type === "collection.failed") {
        newStatus = "failed";
        newNote = shortNote("Payment attempt failed", data);
        allowedFrom = ["pending"];
      } else if (event.type === "checkout.expired") {
        newStatus = "expired";
        newNote = "Checkout expired without a completed payment.";
        allowedFrom = ["pending"];
      }

      if (newStatus && allowedFrom.includes(payment.status)) {
        const { error: nonSuccessErr } = await supabase
          .from("payments")
          .update({ status: newStatus, note: newNote })
          .eq("id", payment.id)
          .in("status", allowedFrom);

        if (nonSuccessErr) {
          console.error("Database error recording payment event:", nonSuccessErr);
          return new Response(JSON.stringify({ error: "Failed to update payment record." }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }

        if (event.type === "collection.underpaid") {
          const who = await firstNameForLead(supabase, payment.lead_id);
          await notifyTelegram(
            `Underpaid payment needs review.\nPlan: ${payment.plan_name || "?"}\nMember: ${who}\nOpen Admin > Payments (needs review) and check Bachs.`
          );
        }
      }

      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      return new Response(JSON.stringify({ status: "recorded_" + event.type }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 5. If already paid: mark event processed and return 200
    if (payment.status === "paid") {
      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      return new Response(JSON.stringify({ status: "already_paid" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 6. Currency and amount verification (compare as integer hundredths)
    const rawDataAmount = String(data.amount || "0");
    const rawExpectedAmount = String(payment.amount_ngn || "0");
    const receivedCents = Math.round(parseFloat(rawDataAmount) * 100);
    const expectedCents = Math.round(parseFloat(rawExpectedAmount) * 100);

    // Currency check
    if (data.currency !== "NGN") {
      console.warn("Payment currency mismatch:", data.currency, "expected NGN");
      await supabase
        .from("payments")
        .update({
          status: "needs_review",
          note: `Unexpected currency: ${data.currency}`,
        })
        .eq("id", payment.id);

      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      return new Response(JSON.stringify({ status: "currency_mismatch" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    let isPaid = false;
    let paymentNote: string | null = null;

    if (data.status === "SUCCEEDED" && receivedCents === expectedCents) {
      isPaid = true;
    } else if (data.status === "OVERPAID" && receivedCents >= expectedCents) {
      isPaid = true;
      const overpaidCents = receivedCents - expectedCents;
      const overpaidText = data.overpaid_amount || (overpaidCents / 100).toFixed(2);
      paymentNote = `OVERPAID: received ${data.amount}, expected ${rawExpectedAmount}, overpaid ${overpaidText}. Needs manual refund review.`;
    } else {
      // Anything else ('ACCEPTED', partial amount, mismatch): set needs_review and DO NOT grant access
      console.warn(`Payment needs review: status=${data.status}, received=${data.amount}, expected=${rawExpectedAmount}`);
      await supabase
        .from("payments")
        .update({
          status: "needs_review",
          note: `Review required. Gateway status: ${data.status}, received amount: ${data.amount}, expected: ${rawExpectedAmount}`,
        })
        .eq("id", payment.id);

      await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      {
        const who = await firstNameForLead(supabase, payment.lead_id);
        await notifyTelegram(
          `A payment needs review (amount or status did not match).\nPlan: ${payment.plan_name || "?"}\nMember: ${who}\nOpen Admin > Payments (needs review) and check Bachs.`
        );
      }

      return new Response(JSON.stringify({ status: "needs_review" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // 7. For PAID: generate secure access_token and update database
    if (isPaid) {
      const accessToken = generateAccessToken();
      const paidAmountNumber = parseFloat(rawDataAmount);

      // Update payment record idempotently where status in ('pending','needs_review','failed','expired')
      const { error: payUpdateErr } = await supabase
        .from("payments")
        .update({
          status: "paid",
          paid_at: new Date().toISOString(),
          paid_amount: paidAmountNumber,
          bachs_charge_id: data.charge_id || null,
          access_token: accessToken,
          note: paymentNote,
        })
        .eq("id", payment.id)
        .in("status", ["pending", "needs_review", "failed", "expired"]);

      if (payUpdateErr) {
        console.error("Database error updating payment status to paid:", payUpdateErr);
        // Return 5xx so Bachs retries
        return new Response(JSON.stringify({ error: "Failed to update payment record." }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      }

      // Update lead status to 'paid'
      if (payment.lead_id) {
        const { error: leadUpdateErr } = await supabase
          .from("leads")
          .update({ status: "paid" })
          .eq("id", payment.lead_id);

        if (leadUpdateErr) {
          console.error("Error setting lead status to paid:", leadUpdateErr);
          // Non-fatal for payment, but logged
        }
      }

      // 8. Mark event processed = true
      const { error: eventUpdateErr } = await supabase
        .from("webhook_events")
        .update({ processed: true })
        .eq("event_id", event.id);

      if (eventUpdateErr) {
        console.error("Failed to mark webhook_events processed:", eventUpdateErr);
      }

      {
        const who = await firstNameForLead(supabase, payment.lead_id);
        await notifyTelegram(
          `New payment received.\nPlan: ${payment.plan_name || "?"}\nAmount: ${naira(paidAmountNumber)}\nMember: ${who}${paymentNote ? "\nNote: overpaid, check Admin > Payments." : ""}`
        );
      }

      return new Response(JSON.stringify({ status: "success" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ status: "processed" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("Unexpected error in bachs-webhook handler:", err?.message || err);
    // Return 500 so Bachs retries
    return new Response(JSON.stringify({ error: "Internal processing error." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});