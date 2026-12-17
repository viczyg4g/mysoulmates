import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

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

  if (!supabaseUrl || !serviceKey) {
    throw new Error("Server configuration error");
  }

  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
}

/**
 * Starts a membership payment for the signed-in member.
 *
 * This is the wall's checkout: unlike `create-checkout` (which is reached from
 * a quiz link and identified by a lead id), the payer here is the account
 * itself, so the member is identified only by their own session. The price is
 * always read from `plans`, never from the browser, and the payment row is
 * written before the gateway call so the webhook has something to find.
 */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405);

  try {
    const bachsApiKey = Deno.env.get("BACHS_API_KEY");
    const bachsApiBase = Deno.env.get("BACHS_API_BASE");
    const siteUrl = Deno.env.get("SITE_URL");

    if (!bachsApiKey || !bachsApiBase || !siteUrl) {
      console.error("create-member-checkout is missing its server configuration.");
      return json({ error: "Payment gateway configuration error." }, 500);
    }

    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
    const token = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!token) return json({ error: "Please sign in again." }, 401);

    let body: any;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Malformed JSON body." }, 400);
    }

    const planId = body?.plan_id;
    if (!planId || typeof planId !== "string" || !UUID_REGEX.test(planId)) {
      return json({ error: "Invalid or missing plan." }, 400);
    }

    const supabase = getSupabaseAdmin();

    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    const user = userData?.user;
    if (userError || !user) return json({ error: "Please sign in again." }, 401);

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, user_id, lead_id, full_name, whatsapp, gender")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Error loading profile for member checkout:", profileError);
      return json({ error: "Unable to verify your account." }, 500);
    }
    if (!profile) return json({ error: "Complete your profile before paying." }, 400);
    if (!String(profile.full_name || "").trim() || !String(profile.whatsapp || "").trim()) {
      return json({ error: "Finish your profile (name and WhatsApp) before paying." }, 400);
    }

    const { data: plan, error: planError } = await supabase
      .from("plans")
      .select("id, slug, name, price_ngn, is_active")
      .eq("id", planId)
      .eq("is_active", true)
      .maybeSingle();

    if (planError) {
      console.error("Error loading plan for member checkout:", planError);
      return json({ error: "Unable to verify the plan." }, 500);
    }
    if (!plan) return json({ error: "That plan is no longer available." }, 404);

    // 1. Resolve the registration the payment belongs to. A member who came
    //    through the quiz already has one; an online sign-up gets one created
    //    here from their profile, once, so the webhook can always find them.
    let leadId: string | null = profile.lead_id ?? null;

    if (!leadId) {
      if (user.email) {
        const { data: byEmail } = await supabase
          .from("leads")
          .select("id")
          .ilike("email", user.email)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        leadId = byEmail?.id ?? null;
      }
    }

    if (!leadId) {
      const newLeadId = crypto.randomUUID();
      const { error: leadInsertError } = await supabase.from("leads").insert({
        id: newLeadId,
        full_name: profile.full_name,
        whatsapp: String(profile.whatsapp).replace(/[^0-9]/g, ""),
        email: user.email ?? null,
        consent: true,
        consented_at: new Date().toISOString(),
        status: "pending",
      });

      if (leadInsertError) {
        console.error("Failed to create a registration for member checkout:", leadInsertError);
        return json({ error: "Unable to prepare your checkout." }, 500);
      }

      leadId = newLeadId;

      const { error: linkError } = await supabase
        .from("profiles")
        .update({ lead_id: leadId })
        .eq("id", profile.id);
      if (linkError) {
        console.warn("Could not link the registration to the profile:", linkError.message);
      }
    }

    // 2. Rate limit and reuse, the same rules as create-checkout.
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: recentCount } = await supabase
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", leadId)
      .gte("created_at", oneHourAgo);

    if (recentCount !== null && recentCount >= 5) {
      return json({ error: "Too many payment requests. Please try again later." }, 429);
    }

    const fiftyMinutesAgo = new Date(Date.now() - 50 * 60 * 1000).toISOString();
    const { data: existing } = await supabase
      .from("payments")
      .select("id, checkout_url")
      .eq("lead_id", leadId)
      .eq("plan_id", plan.id)
      .eq("status", "pending")
      .not("checkout_url", "is", null)
      .gte("created_at", fiftyMinutesAgo)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.checkout_url) {
      return json({ payment_id: existing.id, checkout_url: existing.checkout_url });
    }

    // 3. The payment row is written first; Bachs is called after it exists.
    const paymentId = crypto.randomUUID();
    const amount = Number(plan.price_ngn).toFixed(2);

    const { error: insertError } = await supabase.from("payments").insert({
      id: paymentId,
      lead_id: leadId,
      plan_id: plan.id,
      plan_name: plan.name,
      amount_ngn: plan.price_ngn,
      currency: "NGN",
      status: "pending",
    });

    if (insertError) {
      console.error("Failed to insert member payment:", insertError);
      return json({ error: "Failed to initialize the payment." }, 500);
    }

    // 4. Eternal Bond is capped per calendar month; the slot is taken now, not
    //    after payment, so a sold-out month cannot be oversold. Idempotent per
    //    payment, so a retry never takes a second slot.
    const { data: reservation, error: reserveError } = await supabase.rpc(
      "reserve_eternal_bond_slot",
      { p_payment_id: paymentId }
    );

    if (reserveError) {
      console.error("Eternal Bond reservation failed:", reserveError);
    } else if (reservation && (reservation as any).ok === false) {
      await supabase
        .from("payments")
        .update({ status: "failed", note: "Eternal Bond is fully booked this month." })
        .eq("id", paymentId);
      return json(
        { error: "Eternal Bond is fully booked this month. Please join the list next month." },
        409
      );
    }

    const cleanBaseUrl = bachsApiBase.replace(/\/+$/, "");
    const cleanSiteUrl = siteUrl.replace(/\/+$/, "");

    const bachsPayload: Record<string, unknown> = {
      pricing: { currency: "NGN", amount },
      reference: paymentId,
      metadata: {
        payment_id: paymentId,
        lead_id: leadId,
        plan_id: plan.id,
        plan_slug: plan.slug,
        account_checkout: true,
      },
      success_url: `${cleanSiteUrl}/payment/success/${paymentId}`,
      cancel_url: `${cleanSiteUrl}/plans?cancelled=true`,
      expires_in_minutes: 60,
    };

    if (user.email) {
      const cleanPhone = String(profile.whatsapp || "").replace(/[^0-9]/g, "");
      bachsPayload.customer = {
        email: user.email,
        name: profile.full_name || undefined,
        phone_number: cleanPhone ? `+${cleanPhone}` : undefined,
      };
    }

    const bachsRes = await fetch(`${cleanBaseUrl}/v1/checkout-sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bachsApiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `member-checkout-${paymentId}`,
      },
      body: JSON.stringify(bachsPayload),
    });

    if (!bachsRes.ok) {
      const errText = await bachsRes.text();
      console.error("Bachs member checkout error:", bachsRes.status, errText);
      await supabase
        .from("payments")
        .update({ status: "failed", note: `Bachs error: ${bachsRes.status}` })
        .eq("id", paymentId);
      return json({ error: "Unable to start the payment. Please try again." }, 502);
    }

    const bachsData = await bachsRes.json();
    if (!bachsData?.checkout_url) {
      console.error("Bachs member checkout response missing checkout_url:", bachsData);
      return json({ error: "Invalid response from the payment gateway." }, 502);
    }

    await supabase
      .from("payments")
      .update({
        bachs_checkout_id: bachsData.checkout_id || null,
        checkout_url: bachsData.checkout_url,
      })
      .eq("id", paymentId);

    return json({ payment_id: paymentId, checkout_url: bachsData.checkout_url });
  } catch (err: any) {
    console.error("Unexpected error in create-member-checkout:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
});
