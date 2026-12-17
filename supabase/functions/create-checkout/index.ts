import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Method not allowed. Use POST." }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    // Validate required environment secrets
    const bachsApiKey = Deno.env.get("BACHS_API_KEY");
    const bachsApiBase = Deno.env.get("BACHS_API_BASE");
    const siteUrl = Deno.env.get("SITE_URL");

    if (!bachsApiKey) {
      console.error("Missing secret: BACHS_API_KEY");
      return new Response(
        JSON.stringify({ error: "Payment gateway configuration error." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!bachsApiBase) {
      console.error("Missing secret: BACHS_API_BASE");
      return new Response(
        JSON.stringify({ error: "Payment gateway configuration error." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!siteUrl) {
      console.error("Missing secret: SITE_URL");
      return new Response(
        JSON.stringify({ error: "Payment gateway configuration error." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Malformed JSON body." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { lead_id, plan_id } = body || {};

    if (!lead_id || typeof lead_id !== "string" || !UUID_REGEX.test(lead_id)) {
      return new Response(
        JSON.stringify({ error: "Invalid or missing lead identifier." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!plan_id || typeof plan_id !== "string" || !UUID_REGEX.test(plan_id)) {
      return new Response(
        JSON.stringify({ error: "Invalid or missing plan identifier." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = getSupabaseAdmin();

    // 1. Load lead by ID
    const { data: lead, error: leadError } = await supabase
      .from("leads")
      .select("id, full_name, whatsapp, email, status")
      .eq("id", lead_id)
      .maybeSingle();

    if (leadError) {
      console.error("Error fetching lead:", leadError);
      return new Response(
        JSON.stringify({ error: "Unable to verify lead details." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!lead) {
      return new Response(
        JSON.stringify({ error: "Lead not found. Please complete the quiz first." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1b. Load active plan by ID - Price ALWAYS authoritative from database
    const { data: plan, error: planError } = await supabase
      .from("plans")
      .select("id, slug, name, price_ngn, is_active")
      .eq("id", plan_id)
      .eq("is_active", true)
      .maybeSingle();

    if (planError) {
      console.error("Error fetching plan:", planError);
      return new Response(
        JSON.stringify({ error: "Unable to verify plan details." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!plan) {
      return new Response(
        JSON.stringify({ error: "Selected plan is inactive or does not exist." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Reuse and rate limit
    // Rate limit: 5 or more payments created in the last hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: recentPaymentsCount, error: countErr } = await supabase
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", lead.id)
      .gte("created_at", oneHourAgo);

    if (countErr) {
      console.error("Error checking rate limit count:", countErr);
    } else if (recentPaymentsCount !== null && recentPaymentsCount >= 5) {
      return new Response(
        JSON.stringify({ error: "Too many payment requests. Please try again later." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Reuse: pending payment for same plan within last 50 minutes with checkout_url
    const fiftyMinutesAgo = new Date(Date.now() - 50 * 60 * 1000).toISOString();
    const { data: existingPayment } = await supabase
      .from("payments")
      .select("id, checkout_url")
      .eq("lead_id", lead.id)
      .eq("plan_id", plan.id)
      .eq("status", "pending")
      .not("checkout_url", "is", null)
      .gte("created_at", fiftyMinutesAgo)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingPayment && existingPayment.checkout_url) {
      return new Response(
        JSON.stringify({
          payment_id: existingPayment.id,
          checkout_url: existingPayment.checkout_url,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Insert a payments row
    const paymentId = crypto.randomUUID();
    const cleanAmountStr = Number(plan.price_ngn).toFixed(2);

    const { error: insertError } = await supabase.from("payments").insert({
      id: paymentId,
      lead_id: lead.id,
      plan_id: plan.id,
      plan_name: plan.name,
      amount_ngn: plan.price_ngn,
      currency: "NGN",
      status: "pending",
    });

    if (insertError) {
      console.error("Failed to insert payment record:", insertError);
      return new Response(
        JSON.stringify({ error: "Failed to initialize payment record." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3b. Eternal Bond is capped per calendar month: the slot is taken when
    //     the checkout starts, idempotently per payment, so a sold-out month
    //     cannot be oversold. Any other plan is unaffected.
    try {
      const { data: reservation } = await supabase.rpc("reserve_eternal_bond_slot", {
        p_payment_id: paymentId,
      });
      if (reservation && (reservation as any).ok === false) {
        await supabase
          .from("payments")
          .update({ status: "failed", note: "Eternal Bond is fully booked this month." })
          .eq("id", paymentId);
        return new Response(
          JSON.stringify({
            error: "Eternal Bond is fully booked this month. Please join the list next month.",
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    } catch (reservationErr) {
      console.error("Eternal Bond reservation check failed:", reservationErr);
    }

    // 4. Call Bachs create checkout session
    const cleanBaseUrl = bachsApiBase.replace(/\/+$/, "");
    const cleanSiteUrl = siteUrl.replace(/\/+$/, "");

    const bachsPayload: Record<string, unknown> = {
      pricing: {
        currency: "NGN",
        amount: cleanAmountStr,
      },
      reference: paymentId,
      metadata: {
        payment_id: paymentId,
        lead_id: lead.id,
        plan_id: plan.id,
        plan_slug: plan.slug,
      },
      success_url: `${cleanSiteUrl}/payment/success/${paymentId}`,
      cancel_url: `${cleanSiteUrl}/payment?cancelled=true`,
      expires_in_minutes: 60,
    };

    // Only include customer when the lead has an email; otherwise omit it
    if (lead.email && typeof lead.email === "string" && lead.email.trim().length > 0) {
      const cleanPhone = String(lead.whatsapp || "").replace(/[^0-9]/g, "");
      bachsPayload.customer = {
        email: lead.email.trim(),
        name: lead.full_name || undefined,
        phone_number: cleanPhone ? `+${cleanPhone}` : undefined,
      };
    }

    const bachsRes = await fetch(`${cleanBaseUrl}/v1/checkout-sessions`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${bachsApiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `checkout-${paymentId}`,
      },
      body: JSON.stringify(bachsPayload),
    });

    if (!bachsRes.ok) {
      const errText = await bachsRes.text();
      console.error("Bachs checkout creation error:", bachsRes.status, errText);

      // Mark payment failed with short note
      await supabase
        .from("payments")
        .update({
          status: "failed",
          note: `Bachs error: ${bachsRes.status}`,
        })
        .eq("id", paymentId);

      return new Response(
        JSON.stringify({ error: "Unable to start checkout with the payment gateway. Please try again." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const bachsData = await bachsRes.json();
    const checkoutId = bachsData.checkout_id;
    const checkoutUrl = bachsData.checkout_url;

    if (!checkoutUrl) {
      console.error("Bachs response missing checkout_url:", bachsData);
      return new Response(
        JSON.stringify({ error: "Invalid response from payment gateway." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. Save bachs_checkout_id and checkout_url on payment
    const { error: updateErr } = await supabase
      .from("payments")
      .update({
        bachs_checkout_id: checkoutId || null,
        checkout_url: checkoutUrl,
      })
      .eq("id", paymentId);

    if (updateErr) {
      console.error("Error updating payment with checkout details:", updateErr);
    }

    return new Response(
      JSON.stringify({
        payment_id: paymentId,
        checkout_url: checkoutUrl,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("Unexpected error in create-checkout function:", err?.message || err);
    return new Response(
      JSON.stringify({ error: "Internal server error." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
