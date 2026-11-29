import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type",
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
 * Starts a Boost payment.
 *
 * The member is identified by their own Supabase session, never by a body
 * field, and the price is read from `boost_packages`. The row is written
 * before the gateway call so the webhook always has something to find; the
 * boost itself is only created by the webhook after a confirmed payment.
 */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405);

  try {
    const bachsApiKey = Deno.env.get("BACHS_API_KEY");
    const bachsApiBase = Deno.env.get("BACHS_API_BASE");
    const siteUrl = Deno.env.get("SITE_URL");

    if (!bachsApiKey || !bachsApiBase || !siteUrl) {
      console.error("create-boost-checkout is missing its server configuration.");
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

    const packageId = body?.package_id;
    if (!packageId || typeof packageId !== "string" || !UUID_REGEX.test(packageId)) {
      return json({ error: "Invalid or missing boost package." }, 400);
    }

    const supabase = getSupabaseAdmin();

    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    const user = userData?.user;
    if (userError || !user) return json({ error: "Please sign in again." }, 401);

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, user_id, full_name, whatsapp, bio, photo_paths")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Error loading profile for boost:", profileError);
      return json({ error: "Unable to verify your profile." }, 500);
    }
    if (!profile) return json({ error: "Complete your profile before boosting." }, 400);
    if (
      !Array.isArray(profile.photo_paths) ||
      profile.photo_paths.length === 0 ||
      !String(profile.bio || "").trim()
    ) {
      return json({ error: "Add a photo and an About me before boosting." }, 400);
    }

    const { data: pkg, error: packageError } = await supabase
      .from("boost_packages")
      .select("id, label, duration_minutes, price_naira, is_active")
      .eq("id", packageId)
      .eq("is_active", true)
      .maybeSingle();

    if (packageError) {
      console.error("Error loading boost package:", packageError);
      return json({ error: "Unable to verify the boost package." }, 500);
    }
    if (!pkg) return json({ error: "That boost option is no longer available." }, 404);

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: recentCount } = await supabase
      .from("boost_purchases")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("created_at", oneHourAgo);

    if (recentCount !== null && recentCount >= 5) {
      return json({ error: "Too many boost requests. Please try again later." }, 429);
    }

    const fiftyMinutesAgo = new Date(Date.now() - 50 * 60 * 1000).toISOString();
    const { data: existing } = await supabase
      .from("boost_purchases")
      .select("id, checkout_url")
      .eq("user_id", user.id)
      .eq("package_id", pkg.id)
      .eq("status", "pending")
      .not("checkout_url", "is", null)
      .gte("created_at", fiftyMinutesAgo)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.checkout_url) {
      return json({ purchase_id: existing.id, checkout_url: existing.checkout_url });
    }

    const purchaseId = crypto.randomUUID();
    const amount = Number(pkg.price_naira).toFixed(2);

    const { error: insertError } = await supabase.from("boost_purchases").insert({
      id: purchaseId,
      user_id: user.id,
      package_id: pkg.id,
      package_label: pkg.label,
      duration_minutes: pkg.duration_minutes,
      amount_naira: pkg.price_naira,
      currency: "NGN",
      status: "pending",
      payment_ref: purchaseId,
    });

    if (insertError) {
      console.error("Failed to insert boost purchase:", insertError);
      return json({ error: "Failed to initialize the boost payment." }, 500);
    }

    const cleanBaseUrl = bachsApiBase.replace(/\/+$/, "");
    const cleanSiteUrl = siteUrl.replace(/\/+$/, "");

    const bachsPayload: Record<string, unknown> = {
      pricing: { currency: "NGN", amount },
      reference: purchaseId,
      metadata: {
        product_type: "boost",
        boost_purchase_id: purchaseId,
        user_id: user.id,
        package_id: pkg.id,
        duration_minutes: pkg.duration_minutes,
      },
      success_url: `${cleanSiteUrl}/boost?purchase=${purchaseId}`,
      cancel_url: `${cleanSiteUrl}/boost?cancelled=true`,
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
        "Idempotency-Key": `boost-${purchaseId}`,
      },
      body: JSON.stringify(bachsPayload),
    });

    if (!bachsRes.ok) {
      const errText = await bachsRes.text();
      console.error("Bachs boost checkout error:", bachsRes.status, errText);
      await supabase
        .from("boost_purchases")
        .update({ status: "failed", note: `Bachs error: ${bachsRes.status}` })
        .eq("id", purchaseId);
      return json({ error: "Unable to start the boost payment. Please try again." }, 502);
    }

    const bachsData = await bachsRes.json();
    if (!bachsData?.checkout_url) {
      console.error("Bachs response missing checkout_url for boost:", bachsData);
      return json({ error: "Invalid response from the payment gateway." }, 502);
    }

    await supabase
      .from("boost_purchases")
      .update({
        bachs_checkout_id: bachsData.checkout_id || null,
        checkout_url: bachsData.checkout_url,
      })
      .eq("id", purchaseId);

    return json({ purchase_id: purchaseId, checkout_url: bachsData.checkout_url });
  } catch (err: any) {
    console.error("Unexpected error in create-boost-checkout:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
});
