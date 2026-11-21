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

Deno.serve(async (req: Request) => {
  // Webhooks from Bachs must be POST
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const webhookSecret = Deno.env.get("BACHS_WEBHOOK_SECRET");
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

    // 3. Check event type: we only care about collection.succeeded
    if (event.type !== "collection.succeeded") {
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

    if (data.reference && typeof data.reference === "string") {
      const { data: pByRef } = await supabase
        .from("payments")
        .select("id, lead_id, plan_id, amount_ngn, currency, status, access_token")
        .eq("id", data.reference)
        .maybeSingle();
      payment = pByRef;
    }

    if (!payment && data.checkout_id && typeof data.checkout_id === "string") {
      const { data: pByCheckout } = await supabase
        .from("payments")
        .select("id, lead_id, plan_id, amount_ngn, currency, status, access_token")
        .eq("bachs_checkout_id", data.checkout_id)
        .maybeSingle();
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
