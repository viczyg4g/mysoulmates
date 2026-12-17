import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const JSON_HEADERS = { ...corsHeaders, "Content-Type": "application/json" };

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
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

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const WEAK_PASSWORDS = [
  "password", "password1", "12345678", "123456789", "1234567890",
  "qwertyui", "qwerty123", "11111111", "00000000", "iloveyou",
  "mysoulmates", "mysoulmate",
];

function validatePassword(password: unknown, email: string): string | null {
  if (typeof password !== "string") return "Please enter a password.";
  if (password.length < 8) return "Your password must be at least 8 characters.";
  if (password.length > 72) return "Your password must be 72 characters or fewer.";
  const lower = password.toLowerCase();
  if (WEAK_PASSWORDS.includes(lower)) return "That password is too easy to guess. Choose another.";
  if (/^(.)\1+$/.test(password)) return "That password is too easy to guess. Choose another.";
  const local = email.split("@")[0];
  if (local.length >= 4 && lower.includes(local.toLowerCase())) {
    return "Your password should not contain your email name.";
  }
  return null;
}

function maskEmail(email: string): string {
  const [local, domain] = String(email).split("@");
  if (!local || !domain) return "";
  return `${local.slice(0, 1)}***@${domain}`;
}

async function findPaymentByToken(supabase: any, token: string) {
  return await supabase
    .from("payments")
    .select("id, lead_id, status")
    .eq("access_token", token.trim())
    .eq("status", "paid")
    .maybeSingle();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return reply({ error: "Method not allowed. Use POST." }, 405);
  }

  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return reply({ error: "Malformed JSON body." }, 400);
    }

    const action = body?.action;
    const supabase = getSupabaseAdmin();

    // ---------------------------------------------------------------
    // "link-status" {token}: does this private link already have a login?
    // ---------------------------------------------------------------
    if (action === "link-status") {
      const token = body?.token;
      if (typeof token !== "string" || !token.trim() || token.length > 256) {
        return reply({ error: "invalid_token" }, 403);
      }
      const { data: payment, error: payErr } = await findPaymentByToken(supabase, token);
      if (payErr) {
        console.error("Database error (link-status payment):", payErr);
        return reply({ error: "Database error." }, 500);
      }
      if (!payment) return reply({ error: "invalid_token" }, 403);

      const { data: account, error: accErr } = await supabase
        .from("member_accounts")
        .select("user_id, email")
        .eq("lead_id", payment.lead_id)
        .maybeSingle();
      if (accErr) {
        console.error("Database error (link-status account):", accErr);
        return reply({ error: "Database error." }, 500);
      }
      return reply({
        has_account: !!account,
        email_hint: account?.email ? maskEmail(account.email) : null,
      });
    }

    // ---------------------------------------------------------------
    // "claim" {token, email, password}: create the member's login
    // Only the holder of a valid private link can create one, and only
    // one login per member.
    // ---------------------------------------------------------------
    if (action === "claim") {
      const token = body?.token;
      if (typeof token !== "string" || !token.trim() || token.length > 256) {
        return reply({ error: "invalid_token" }, 403);
      }

      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
        return reply({ error: "invalid_email", message: "Please enter a valid email address." }, 400);
      }
      const pwError = validatePassword(body?.password, email);
      if (pwError) {
        return reply({ error: "weak_password", message: pwError }, 400);
      }

      const { data: payment, error: payErr } = await findPaymentByToken(supabase, token);
      if (payErr) {
        console.error("Database error (claim payment):", payErr);
        return reply({ error: "Database error." }, 500);
      }
      if (!payment) return reply({ error: "invalid_token" }, 403);

      const { data: existing, error: existErr } = await supabase
        .from("member_accounts")
        .select("user_id")
        .eq("lead_id", payment.lead_id)
        .maybeSingle();
      if (existErr) {
        console.error("Database error (claim existing):", existErr);
        return reply({ error: "Database error." }, 500);
      }
      if (existing) {
        return reply({ error: "account_exists", message: "This membership already has a login." }, 409);
      }

      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email,
        password: body.password,
        email_confirm: true,
        app_metadata: { role: "member" },
      });

      if (createErr || !created?.user) {
        const msg = String(createErr?.message || "").toLowerCase();
        if (msg.includes("already") || msg.includes("registered") || msg.includes("exists")) {
          return reply({ error: "email_taken", message: "That email is already used by another login." }, 409);
        }
        console.error("Error creating member user:", createErr?.message || createErr);
        return reply({ error: "Could not create the login. Please try again." }, 500);
      }

      const { error: linkErr } = await supabase
        .from("member_accounts")
        .insert({ user_id: created.user.id, lead_id: payment.lead_id, email });

      if (linkErr) {
        console.error("Error linking member account:", linkErr);
        // roll back the user so the email is not left reserved
        await supabase.auth.admin.deleteUser(created.user.id);
        if (linkErr.code === "23505") {
          return reply({ error: "account_exists", message: "This membership already has a login." }, 409);
        }
        return reply({ error: "Could not create the login. Please try again." }, 500);
      }

      return reply({ ok: true });
    }

    // ---------------------------------------------------------------
    // "session": the signed-in member (Bearer JWT from signInWithPassword)
    // gets the private token of their latest paid membership.
    // ---------------------------------------------------------------
    if (action === "session") {
      const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
      if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
        return reply({ error: "unauthorized" }, 401);
      }
      const jwt = authHeader.substring(7).trim();
      if (!jwt) return reply({ error: "unauthorized" }, 401);

      const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
      if (userErr || !userData?.user) return reply({ error: "unauthorized" }, 401);

      const { data: account, error: accErr } = await supabase
        .from("member_accounts")
        .select("lead_id")
        .eq("user_id", userData.user.id)
        .maybeSingle();
      if (accErr) {
        console.error("Database error (session account):", accErr);
        return reply({ error: "Database error." }, 500);
      }
      if (!account) return reply({ error: "forbidden" }, 403);

      const { data: payments, error: payErr } = await supabase
        .from("payments")
        .select("access_token, paid_at, created_at")
        .eq("lead_id", account.lead_id)
        .eq("status", "paid")
        .not("access_token", "is", null)
        .order("paid_at", { ascending: false })
        .limit(1);
      if (payErr) {
        console.error("Database error (session payments):", payErr);
        return reply({ error: "Database error." }, 500);
      }
      const latest = payments && payments[0];
      if (!latest || !latest.access_token) {
        return reply({ error: "no_membership" }, 404);
      }

      return reply({ token: latest.access_token });
    }

    // ---------------------------------------------------------------
    // "recheck": I paid but I'm still locked. Re-reads the member's own
    // payments and repairs a confirmed payment whose unlock was not stamped
    // (a webhook that arrived before the profile existed, for instance).
    // Anything still unresolved is logged for the desk with its reference.
    // ---------------------------------------------------------------
    if (action === "recheck") {
      const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
      if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
        return reply({ error: "unauthorized" }, 401);
      }
      const jwt = authHeader.substring(7).trim();
      if (!jwt) return reply({ error: "unauthorized" }, 401);

      const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
      if (userErr || !userData?.user) return reply({ error: "unauthorized" }, 401);

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, lead_id, account_status, plan_expires_at")
        .eq("user_id", userData.user.id)
        .maybeSingle();

      if (!profile) return reply({ error: "no_profile" }, 404);
      if (profile.account_status === "active") {
        return reply({ ok: true, status: "already_active" });
      }

      if (!profile.lead_id) {
        return reply({ ok: false, status: "no_payment" });
      }

      const { data: payments, error: payErr } = await supabase
        .from("payments")
        .select("id, plan_id, plan_name, amount_ngn, status, paid_at")
        .eq("lead_id", profile.lead_id)
        .eq("status", "paid")
        .order("paid_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (payErr) {
        console.error("Database error (recheck payments):", payErr);
        return reply({ error: "Database error." }, 500);
      }

      const settledPayment = payments;
      let confirmed = settledPayment;

      if (!confirmed) {
        // Nothing paid in the database yet: ask Bachs about this member's
        // latest pending checkout, so a lost webhook never leaves them locked.
        const { data: pending } = await supabase
          .from("payments")
          .select("id, status")
          .eq("lead_id", profile.lead_id)
          .in("status", ["pending", "needs_review"])
          .not("bachs_checkout_id", "is", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (pending?.id) {
          try {
            await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/verify-payment`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                apikey: Deno.env.get("SUPABASE_ANON_KEY") || "",
              },
              body: JSON.stringify({ payment_id: pending.id }),
            });
          } catch (verifyErr) {
            console.warn("recheck could not verify with Bachs:", verifyErr);
          }

          const { data: nowPaid } = await supabase
            .from("payments")
            .select("id, plan_id, plan_name, amount_ngn, status, paid_at")
            .eq("id", pending.id)
            .eq("status", "paid")
            .maybeSingle();

          confirmed = nowPaid ?? null;
        }
      }

      if (!confirmed) {
        return reply({ ok: false, status: "no_paid_payment" });
      }

      // One idempotent grant writes the payment state, the profile stamp and
      // any free Boost, whichever path gets there first.
      const { data: granted, error: grantError } = await supabase.rpc("grant_paid_access", {
        p_payment_id: confirmed.id,
      });

      if (grantError || !(granted as any)?.ok) {
        console.error("Could not repair access (recheck):", grantError?.message || granted);
        return reply({ error: "Could not unlock the account." }, 500);
      }

      console.log(
        `recheck repaired access. payment=${confirmed.id} plan=${confirmed.plan_name || "?"}`
      );

      return reply({ ok: true, status: "unlocked", payment_id: confirmed.id });
    }

    return reply({ error: "Unknown action." }, 400);
  } catch (err: any) {
    console.error("Unexpected error in member-account:", err?.message || err);
    return reply({ error: "Internal server error." }, 500);
  }
});