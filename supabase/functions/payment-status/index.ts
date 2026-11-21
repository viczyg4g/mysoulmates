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
    let body: any;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Malformed JSON body." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { payment_id } = body || {};

    if (!payment_id || typeof payment_id !== "string" || !UUID_REGEX.test(payment_id)) {
      return new Response(
        JSON.stringify({ error: "Invalid payment identifier." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = getSupabaseAdmin();

    const { data: payment, error: payErr } = await supabase
      .from("payments")
      .select("id, status, access_token, lead_id")
      .eq("id", payment_id)
      .maybeSingle();

    if (payErr) {
      console.error("Database error querying payment status:", payErr);
      return new Response(
        JSON.stringify({ error: "Database error." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!payment) {
      return new Response(
        JSON.stringify({ status: "not_found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (payment.status !== "paid") {
      return new Response(
        JSON.stringify({ status: payment.status }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Status is 'paid': also retrieve lead first name
    let firstName = "Friend";
    if (payment.lead_id) {
      const { data: lead } = await supabase
        .from("leads")
        .select("full_name")
        .eq("id", payment.lead_id)
        .maybeSingle();

      if (lead?.full_name) {
        const parts = lead.full_name.trim().split(/\s+/);
        if (parts.length > 0 && parts[0]) {
          firstName = parts[0];
        }
      }
    }

    return new Response(
      JSON.stringify({
        status: "paid",
        access_token: payment.access_token,
        first_name: firstName,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("Unexpected error in payment-status function:", err?.message || err);
    return new Response(
      JSON.stringify({ error: "Internal server error." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
