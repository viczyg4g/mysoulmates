import { createClient } from "npm:@supabase/supabase-js@2";

/**
 * Confirms a payment directly with Bachs and grants what was paid for.
 *
 * This is the recovery path the success page and the "I paid but I'm still
 * locked" button use. The webhook stays the primary path; this function makes
 * a late, lost or rejected webhook harmless: if Bachs says the charge
 * succeeded, the payment is marked paid here and the account is stamped.
 *
 * Everything is idempotent: the grant lives in public.grant_paid_access(), so
 * the webhook and this function can both run and only one grant is written.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cents(value: unknown): number {
  const n = parseFloat(String(value ?? "0"));
  return isNaN(n) ? 0 : Math.round(n * 100);
}

/** Reads the charge outcome out of a Bachs checkout session, whatever shape it arrives in. */
function readOutcome(session: any): { state: string; amount: string; currency: string; chargeId: string | null } {
  const charge = session?.charge;
  const state = String(
    charge?.status || session?.payment_status || session?.status || ""
  ).toLowerCase();
  const amount = String(charge?.amount_paid ?? charge?.amount ?? session?.amount ?? "");
  const currency = String(charge?.currency || session?.currency || "");
  const chargeId = charge?.payment_id || charge?.charge_id || charge?.id || null;
  return { state, amount, currency, chargeId };
}

type Decision = "paid" | "pending" | "failed" | "expired" | "needs_review";

function decide(outcome: { state: string; amount: string; currency: string }, expectedCents: number): Decision {
  const got = cents(outcome.amount);
  const currencyOk = !outcome.currency || outcome.currency.toUpperCase() === "NGN";

  if (outcome.state === "succeeded") {
    if (!currencyOk) return "needs_review";
    return got >= expectedCents ? "paid" : "needs_review";
  }

  if (outcome.state === "overpaid" || outcome.state === "overpayment") {
    return got >= expectedCents ? "paid" : "needs_review";
  }

  if (outcome.state === "accepted") {
    // Accepted means the gateway closed the charge on non-exact terms.
    return got >= expectedCents ? "paid" : "needs_review";
  }

  if (["expired", "cancelled", "canceled"].includes(outcome.state)) return "expired";
  if (["failed", "incomplete", "underpaid"].includes(outcome.state)) return "failed";

  // open / processing / created / unknown: still waiting.
  return "pending";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405);

  try {
    const bachsApiKey = Deno.env.get("BACHS_API_KEY");
    const bachsApiBase = Deno.env.get("BACHS_API_BASE");

    let body: any;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Malformed JSON body." }, 400);
    }

    const rawId = typeof body?.payment_id === "string" ? body.payment_id.trim() : "";
    const rawRef = typeof body?.reference === "string" ? body.reference.trim() : "";

    if (!rawId && !rawRef) return json({ error: "Missing payment reference." }, 400);
    if (rawId && !UUID_REGEX.test(rawId)) return json({ error: "Invalid payment identifier." }, 400);
    if (rawRef && (rawRef.length < 6 || rawRef.length > 64)) {
      return json({ error: "Invalid payment reference." }, 400);
    }

    const supabase = getSupabaseAdmin();

    // ---- 1. Find the record this reference belongs to -------------------
    let kind: "plan" | "boost" = "plan";
    let payment: any = null;

    if (rawId) {
      const { data, error } = await supabase
        .from("payments")
        .select("id, lead_id, plan_id, plan_name, amount_ngn, currency, status, bachs_checkout_id, access_token")
        .eq("id", rawId)
        .maybeSingle();
      if (error) {
        console.error("verify-payment: payments lookup failed:", error.message);
        return json({ error: "Database error." }, 500);
      }
      payment = data;
    } else {
      // A short reference (the first 8 characters the member sees) is enough.
      const { data, error } = await supabase.rpc("payment_lookup_by_reference", {
        p_ref: rawRef,
      });
      if (error) {
        console.error("verify-payment: reference lookup failed:", error.message);
        return json({ error: "Database error." }, 500);
      }
      payment = data;
    }

    if (!payment) {
      kind = "boost";
      // Boosts are always opened by their own purchase id.
      if (!rawId) return json({ status: "not_found" }, 404);

      const { data, error } = await supabase
        .from("boost_purchases")
        .select("id, user_id, package_id, amount_naira, currency, status, bachs_checkout_id")
        .eq("id", rawId)
        .maybeSingle();

      if (error) {
        console.error("verify-payment: boost lookup failed:", error.message);
        return json({ error: "Database error." }, 500);
      }
      payment = data;
    }

    if (!payment) return json({ status: "not_found" }, 404);

    // ---- 2. Already recorded: repair the stamp, then answer -------------
    if (payment.status === "paid") {
      if (kind === "plan") {
        const { error: repairErr } = await supabase.rpc("grant_paid_access", {
          p_payment_id: payment.id,
        });
        if (repairErr) console.error("verify-payment: repair stamp failed:", repairErr.message);
      }
      return await paidReply(supabase, payment, kind);
    }

    if (payment.status === "refunded") return json({ status: "refunded" });

    if (!payment.bachs_checkout_id) return json({ status: payment.status || "pending" });

    if (!bachsApiKey || !bachsApiBase) {
      console.error("verify-payment is missing BACHS_API_KEY / BACHS_API_BASE.");
      return json({ status: payment.status || "pending", verification: "unavailable" });
    }

    // ---- 3. Ask Bachs what really happened -----------------------------
    const base = bachsApiBase.replace(/\/+$/, "");
    let session: any = null;

    try {
      const res = await fetch(`${base}/v1/checkout-sessions/${encodeURIComponent(payment.bachs_checkout_id)}`, {
        headers: { Authorization: `Bearer ${bachsApiKey}`, Accept: "application/json" },
      });
      if (res.ok) {
        session = await res.json();
      } else {
        const text = await res.text();
        console.warn("verify-payment: Bachs lookup failed:", res.status, text.slice(0, 300));
      }
    } catch (err: any) {
      console.warn("verify-payment: Bachs request failed:", err?.message || err);
    }

    if (!session) {
      return json({ status: payment.status || "pending", verification: "unavailable" });
    }

    const outcome = readOutcome(session);
    const expected = cents(kind === "plan" ? payment.amount_ngn : payment.amount_naira);
    const decision = decide(outcome, expected);

    if (decision === "paid") {
      if (kind === "boost") {
        const paidAt = new Date().toISOString();
        const { error: payErr } = await supabase
          .from("boost_purchases")
          .update({ status: "paid", paid_at: paidAt, bachs_checkout_id: payment.bachs_checkout_id })
          .eq("id", payment.id)
          .in("status", ["pending", "failed"]);

        if (payErr) {
          console.error("verify-payment: boost update failed:", payErr.message);
          return json({ error: "Database error." }, 500);
        }

        const { error: grantErr } = await supabase.rpc("grant_boost_from_purchase", {
          p_purchase_id: payment.id,
        });
        if (grantErr) console.error("verify-payment: boost grant failed:", grantErr.message);

        console.log(`verify-payment granted boost ${payment.id} (Bachs ${outcome.state})`);
        return json({ status: "paid", kind: "boost", purchase_id: payment.id });
      }

      const note =
        outcome.state === "succeeded"
          ? null
          : `Confirmed with Bachs on return: ${outcome.state}, received ${outcome.amount}, expected ${payment.amount_ngn}.`;

      const { data: granted, error: grantErr } = await supabase.rpc("grant_paid_access", {
        p_payment_id: payment.id,
        p_paid_amount: parseFloat(outcome.amount) || null,
        p_charge_id: outcome.chargeId,
        p_note: note,
      });

      if (grantErr) {
        console.error("verify-payment: grant failed:", grantErr.message);
        return json({ error: "Could not unlock the account." }, 500);
      }

      console.log(
        `verify-payment granted ${payment.id} (Bachs ${outcome.state}, amount ${outcome.amount})`
      );

      return json({
        status: "paid",
        access_token: (granted as any)?.access_token ?? null,
        first_name: await firstNameFor(supabase, payment.lead_id),
        verification: "bachs",
      });
    }

    if (decision === "needs_review") {
      if (payment.status === "pending") {
        await supabase
          .from("payments")
          .update({
            status: "needs_review",
            note: `Verify on return: Bachs reports ${outcome.state}, received ${outcome.amount || "?"}, expected ${payment.amount_ngn}.`,
          })
          .eq("id", payment.id)
          .eq("status", "pending");
      }
      return json({ status: "needs_review" });
    }

    if (decision === "expired" || decision === "failed") {
      if (payment.status === "pending") {
        await supabase
          .from("payments")
          .update({ status: decision, note: `Confirmed with Bachs on return: ${outcome.state}.` })
          .eq("id", payment.id)
          .eq("status", "pending");
      }
      return json({ status: decision });
    }

    return json({ status: payment.status || "pending", verification: "bachs_waiting" });
  } catch (err: any) {
    console.error("Unexpected error in verify-payment:", err?.message || err);
    return json({ error: "Internal server error." }, 500);
  }
});

async function firstNameFor(supabase: any, leadId: string | null): Promise<string> {
  if (!leadId) return "Friend";
  try {
    const { data } = await supabase.from("leads").select("full_name").eq("id", leadId).maybeSingle();
    const first = data?.full_name ? String(data.full_name).trim().split(/\s+/)[0] : "";
    return first || "Friend";
  } catch {
    return "Friend";
  }
}

async function paidReply(supabase: any, payment: any, kind: "plan" | "boost") {
  if (kind === "boost") {
    return json({ status: "paid", kind: "boost", purchase_id: payment.id });
  }
  return json({
    status: "paid",
    access_token: payment.access_token ?? null,
    first_name: await firstNameFor(supabase, payment.lead_id),
    verification: "recorded",
  });
}
