import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_PROFILE_STATUSES = ["submitted", "approved", "needs_changes", "rejected"];
const ALLOWED_FOLLOWUP_STATUSES = ["new", "contacted", "replied", "not_interested", "converted"];
const ALLOWED_DESK_STATUSES = ["forwarded", "dismissed", "pending"];
const ALLOWED_MATCH_STATUSES = ["released", "talking", "met", "not_continuing", "engaged_married"];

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

function cleanString(val: unknown): string {
  if (typeof val !== "string") return "";
  return val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
}

// Two-step sign-in (authenticator app). Keep this true in production.
// Emergency only: setting it to false switches the server-side check off.
const REQUIRE_MFA = true;

/**
 * Reads the "aal" (authenticator assurance level) claim from a JWT that has
 * ALREADY been validated by auth.getUser(jwt). aal2 means the user completed
 * the authenticator-app step in this session.
 */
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

// ---- Stage 6D helper (delete tools) ----
/**
 * Removes all files in a storage folder in batches of 100.
 * Returns { ok: true, count } on success or { ok: false, count } on failure.
 */
async function removeStorageFolderFiles(
  supabase: any,
  bucket: string,
  folder: string
): Promise<{ ok: boolean; count: number }> {
  if (!folder) return { ok: true, count: 0 };
  let totalDeleted = 0;

  while (true) {
    const { data: files, error: listErr } = await supabase.storage
      .from(bucket)
      .list(folder, { limit: 100 });

    if (listErr) {
      console.error("Storage list error:", listErr);
      return { ok: false, count: totalDeleted };
    }

    const validFiles = (files || []).filter(
      (f: any) => f.name && f.name !== ".emptyFolderPlaceholder"
    );

    if (validFiles.length === 0) {
      break;
    }

    const filePaths = validFiles.map((f: any) => `${folder}/${f.name}`);
    const { error: removeErr } = await supabase.storage
      .from(bucket)
      .remove(filePaths);

    if (removeErr) {
      console.error("Storage remove error:", removeErr);
      return { ok: false, count: totalDeleted };
    }

    totalDeleted += filePaths.length;
    if (validFiles.length < 100) {
      break;
    }
  }

  return { ok: true, count: totalDeleted };
}


// ---- Stage 6C helpers (plans editor and payments page) ----
const MIN_PRICE_NGN = 1000;
const MAX_PRICE_NGN = 1000000;

function sanitizeMemberSearch(val: unknown): string {
  if (typeof val !== "string") return "";
  return val.replace(/[^a-zA-Z0-9\s'-]/g, "").trim().slice(0, 50);
}

function validatePriceNgn(price: unknown): number | null {
  if (typeof price !== "number" || isNaN(price) || !isFinite(price)) {
    return null;
  }
  if (price < MIN_PRICE_NGN || price > MAX_PRICE_NGN) {
    return null;
  }
  // At most 2 decimal places
  if (Math.abs(Math.round(price * 100) - price * 100) > 1e-6) {
    return null;
  }
  return price;
}

function validateFeaturesList(features: unknown): string[] | null {
  if (!Array.isArray(features)) return null;
  if (features.length < 1 || features.length > 10) return null;
  const cleaned: string[] = [];
  for (const item of features) {
    if (typeof item !== "string") return null;
    const str = item.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
    if (str.length < 3 || str.length > 120) return null;
    cleaned.push(str);
  }
  return cleaned;
}



/**
 * Returns UTC ISO string for beginning of day in Africa/Lagos (UTC+1, no DST).
 */
function getLagosTodayStartISO(): string {
  const lagosNow = new Date(Date.now() + 60 * 60 * 1000);
  const y = lagosNow.getUTCFullYear();
  const m = lagosNow.getUTCMonth();
  const d = lagosNow.getUTCDate();
  const lagosMidnightUTC = new Date(Date.UTC(y, m, d) - 60 * 60 * 1000);
  return lagosMidnightUTC.toISOString();
}

/**
 * Helper to compute member entitlement and credit usage for introductions
 */
async function computeEntitlement(supabase: any, profileId: string) {
  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("id, status, payment_id")
    .eq("id", profileId)
    .maybeSingle();

  if (profErr || !profile) {
    return null;
  }

  let payment: any = null;
  if (profile.payment_id) {
    const { data: payData } = await supabase
      .from("payments")
      .select("id, plan_id, plan_name, status, paid_at, created_at")
      .eq("id", profile.payment_id)
      .maybeSingle();
    payment = payData;
  }

  if (!payment || payment.status !== "paid") {
    return {
      plan_name: payment?.plan_name || "No Plan",
      limit: 0,
      used: 0,
      remaining: 0,
      weekly_cap: null,
      used_this_week: 0,
      remaining_this_week: null,
      next_available_at: null,
      is_active: false,
      expires_at: null,
      blocked_reason: (profile.status !== "approved" ? "not_approved" : "membership_expired") as
        | "not_approved"
        | "membership_expired"
        | "limit_reached"
        | "weekly_cap_reached"
        | null,
    };
  }

  let plan: any = null;
  if (payment.plan_id) {
    const { data: planData } = await supabase
      .from("plans")
      .select("id, name, duration_days, match_limit, weekly_intro_cap")
      .eq("id", payment.plan_id)
      .maybeSingle();
    plan = planData;
  }

  const startsAt = payment.paid_at ? new Date(payment.paid_at) : new Date(payment.created_at);
  let expiresAt: string | null = null;
  if (plan && typeof plan.duration_days === "number" && plan.duration_days > 0) {
    const exp = new Date(startsAt.getTime() + plan.duration_days * 24 * 60 * 60 * 1000);
    expiresAt = exp.toISOString();
  }

  const now = Date.now();
  const isActive = payment.status === "paid" && (expiresAt === null || now < new Date(expiresAt).getTime());

  const { data: intros } = await supabase
    .from("introductions")
    .select("id, shown_at, status, counts_toward_limit")
    .eq("payment_id", payment.id)
    .eq("counts_toward_limit", true)
    .neq("status", "withdrawn");

  const countedIntros = intros || [];
  const used = countedIntros.length;
  const limit = plan && typeof plan.match_limit === "number" ? plan.match_limit : null;
  const remaining = limit !== null ? Math.max(0, limit - used) : null;

  const weeklyCap = plan && typeof plan.weekly_intro_cap === "number" ? plan.weekly_intro_cap : null;
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  const introsThisWeek = countedIntros.filter(
    (i: any) => new Date(i.shown_at).getTime() >= sevenDaysAgo
  );
  const usedThisWeek = introsThisWeek.length;
  const remainingThisWeek = weeklyCap !== null ? Math.max(0, weeklyCap - usedThisWeek) : null;

  let nextAvailableAt: string | null = null;
  if (weeklyCap !== null && remainingThisWeek === 0 && introsThisWeek.length > 0) {
    const sorted = [...introsThisWeek].sort(
      (a: any, b: any) => new Date(a.shown_at).getTime() - new Date(b.shown_at).getTime()
    );
    const oldestShown = new Date(sorted[0].shown_at).getTime();
    nextAvailableAt = new Date(oldestShown + 7 * 24 * 60 * 60 * 1000).toISOString();
  }

  let blockedReason: "not_approved" | "membership_expired" | "limit_reached" | "weekly_cap_reached" | null = null;
  if (profile.status !== "approved") {
    blockedReason = "not_approved";
  } else if (!isActive) {
    blockedReason = "membership_expired";
  } else if (limit !== null && remaining === 0) {
    blockedReason = "limit_reached";
  } else if (weeklyCap !== null && remainingThisWeek === 0) {
    blockedReason = "weekly_cap_reached";
  }

  return {
    plan_name: plan?.name || payment.plan_name || "Membership",
    limit,
    used,
    remaining,
    weekly_cap: weeklyCap,
    used_this_week: usedThisWeek,
    remaining_this_week: remainingThisWeek,
    next_available_at: nextAvailableAt,
    is_active: isActive,
    expires_at: expiresAt,
    blocked_reason: blockedReason,
  };
}

function checkLocationPref(
  pref: string,
  stateA: string,
  countryA: string,
  stateB: string,
  countryB: string
): boolean {
  const normPref = (pref || "same state").toLowerCase().trim();
  const sA = (stateA || "").toLowerCase().trim();
  const sB = (stateB || "").toLowerCase().trim();
  const cB = (countryB || "Nigeria").toLowerCase().trim();

  if (normPref === "same state") {
    return sA === sB;
  }
  if (normPref === "anywhere in nigeria") {
    return sB !== "outside nigeria" && cB === "nigeria";
  }
  return true;
}

function checkGenotypeCompat(
  genoReqA: boolean,
  genoReqB: boolean,
  genoA: string,
  genoB: string
): boolean {
  if (!genoReqA && !genoReqB) {
    return true;
  }
  const gA = (genoA || "").toUpperCase().trim();
  const gB = (genoB || "").toUpperCase().trim();

  if (gA === "NOT SURE YET" || gB === "NOT SURE YET" || !gA || !gB) {
    return false;
  }
  return gA === "AA" || gB === "AA";
}

function checkReligionCompat(
  relPrefA: string,
  relPrefB: string,
  relA: string,
  relB: string
): boolean {
  const rA = (relA || "").toLowerCase().trim();
  const rB = (relB || "").toLowerCase().trim();
  const sameA = (relPrefA || "same").toLowerCase().trim() === "same";
  const sameB = (relPrefB || "same").toLowerCase().trim() === "same";

  if (sameA && rA !== rB) return false;
  if (sameB && rA !== rB) return false;
  return true;
}

/**
 * PAIR ORDERING RULE (important)
 * Always store a pair with profile_a_id < profile_b_id comparing the two lowercase uuid strings
 * with normal string comparison (this matches PostgreSQL uuid ordering).
 */
function orderPair(x: string, y: string): [string, string] {
  const lx = (x || "").toLowerCase().trim();
  const ly = (y || "").toLowerCase().trim();
  return lx < ly ? [lx, ly] : [ly, lx];
}

/**
 * syncMutualPairs(supabase)
 * Fetch introductions with status 'interested' (limit 2000, select member_profile_id, candidate_profile_id).
 * A pair is MUTUAL when both directions exist.
 * Build the ordered list of mutual pairs and upsert them into match_pairs with onConflict
 * 'profile_a_id,profile_b_id' and ignoreDuplicates true (new rows get status 'ready').
 * Return the set of mutual pair keys `${a}:${b}` currently mutual.
 */
async function syncMutualPairs(supabase: any): Promise<Set<string>> {
  const { data: intros, error: introErr } = await supabase
    .from("introductions")
    .select("member_profile_id, candidate_profile_id")
    .eq("status", "interested")
    .limit(2000);

  if (introErr || !intros) {
    console.error("Error fetching introductions in syncMutualPairs:", introErr);
    return new Set<string>();
  }

  const directedSet = new Set<string>();
  for (const item of intros) {
    if (item.member_profile_id && item.candidate_profile_id) {
      directedSet.add(`${item.member_profile_id}:${item.candidate_profile_id}`);
    }
  }

  const mutualPairsSet = new Set<string>();
  for (const item of intros) {
    const m = item.member_profile_id;
    const c = item.candidate_profile_id;
    if (m && c && directedSet.has(`${c}:${m}`)) {
      const [a, b] = orderPair(m, c);
      mutualPairsSet.add(`${a}:${b}`);
    }
  }

  if (mutualPairsSet.size > 0) {
    const pairsToUpsert = Array.from(mutualPairsSet).map((key) => {
      const [profile_a_id, profile_b_id] = key.split(":");
      return {
        profile_a_id,
        profile_b_id,
      };
    });

    const { error: upsertErr } = await supabase
      .from("match_pairs")
      .upsert(pairsToUpsert, {
        onConflict: "profile_a_id,profile_b_id",
        ignoreDuplicates: true,
      });

    if (upsertErr) {
      console.error("Error upserting match_pairs in syncMutualPairs:", upsertErr);
    }
  }

  return mutualPairsSet;
}

/**
 * Delete one person by profile id.
 *
 * Storage is cleared first (the profile's own photo paths, the member's upload
 * folder and the legacy payment-id folders), then one database call removes
 * the profile, its payments and lead(s), the member_accounts row and the
 * auth.users login, so the email and WhatsApp number are free to register
 * again. Used by both the single delete and the bulk action.
 */
async function deleteMemberProfile(
  supabase: any,
  profileId: string,
  includePaid: boolean,
  confirmName: string | null,
  adminEmail: string
): Promise<{ ok: boolean; status: number; error?: string; deleted?: any }> {
  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("id, user_id, lead_id, full_name, photo_paths")
    .eq("id", profileId)
    .maybeSingle();

  if (profErr) {
    console.error("Error loading profile for delete:", profErr);
    return { ok: false, status: 500, error: "Could not load this person." };
  }
  if (!profile) {
    return { ok: false, status: 404, error: "Person not found." };
  }

  // Same safety gate the console shows: paid records need the checkbox and the
  // first name typed. Bulk deletes have no name field, so they pass null.
  if (includePaid && confirmName !== null) {
    const first = String(profile.full_name || "").trim().split(/\s+/)[0] || "";
    if (!first || cleanString(confirmName).toLowerCase() !== first.toLowerCase()) {
      return { ok: false, status: 409, error: "paid_confirmation_required" };
    }
  }

  let photosDeleted = 0;

  const paths = (profile.photo_paths || []).filter(Boolean);
  if (paths.length > 0) {
    const { error: removeErr } = await supabase.storage
      .from("profile-photos")
      .remove(paths);
    if (!removeErr) photosDeleted += paths.length;
  }

  if (profile.user_id) {
    const own = await removeStorageFolderFiles(supabase, "profile-photos", profile.user_id);
    if (!own.ok) return { ok: false, status: 500, error: "storage_failed" };
    photosDeleted += own.count;
  }

  if (profile.lead_id) {
    const { data: pays } = await supabase
      .from("payments")
      .select("id")
      .eq("lead_id", profile.lead_id);
    for (const pay of pays || []) {
      const folder = await removeStorageFolderFiles(supabase, "profile-photos", pay.id);
      if (!folder.ok) return { ok: false, status: 500, error: "storage_failed" };
      photosDeleted += folder.count;
    }
  }

  const { data, error } = await supabase.rpc("admin_delete_member", {
    p_profile_id: profileId,
    p_include_paid: includePaid,
  });

  if (error) {
    const message = String(error.message || "");
    if (message.includes("paid_confirmation_required")) {
      return { ok: false, status: 409, error: "paid_confirmation_required" };
    }
    if (message.includes("profile_not_found")) {
      return { ok: false, status: 404, error: "Person not found." };
    }
    console.error("admin_delete_member failed:", error);
    return { ok: false, status: 500, error: "partial_failure" };
  }

  const deleted = {
    profiles: 0,
    payments: 0,
    introductions: 0,
    reports: 0,
    match_pairs: 0,
    followups: 0,
    lead: 0,
    ...(data?.deleted || {}),
    photos: photosDeleted,
  };

  await supabase.from("admin_audit").insert({
    admin_email: adminEmail,
    action: "delete_member",
    target_type: "profile",
    target_id: profileId,
    details: {
      profile_id: profileId,
      login_removed: Boolean(data?.login_removed),
      counts: deleted,
    },
  });

  return { ok: true, status: 200, deleted };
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
    const supabase = getSupabaseAdmin();

    // 1. Verify Authorization Header (Bearer JWT)
    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
    if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
      return new Response(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const jwt = authHeader.substring(7).trim();
    if (!jwt) {
      return new Response(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) {
      return new Response(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const user = userData.user;

    // SECURITY BLOCK THAT MUST BE KEPT EXACTLY: Reject unconfirmed emails
    if (!user.email_confirmed_at) {
      return new Response(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userEmail = (user.email || "").trim().toLowerCase();
    if (!userEmail) {
      return new Response(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Authorize against public.admins table (must be is_active = true)
    const { data: adminRecord, error: adminQueryErr } = await supabase
      .from("admins")
      .select("email, display_name, is_active")
      .eq("email", userEmail)
      .eq("is_active", true)
      .maybeSingle();

    if (adminQueryErr) {
      console.error("Error looking up admin record:", adminQueryErr);
      return new Response(
        JSON.stringify({ error: "Internal server error." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!adminRecord) {
      return new Response(
        JSON.stringify({ error: "forbidden" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2b. Two-step verification: the session must be at assurance level aal2
    if (REQUIRE_MFA && getJwtAssuranceLevel(jwt) !== "aal2") {
      return new Response(
        JSON.stringify({ error: "mfa_required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Parse request body
    let body: any;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Malformed JSON body." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { action } = body || {};

    // -------------------------------------------------------------
    // ACTION 1: "whoami"
    // -------------------------------------------------------------
    if (action === "whoami") {
      return new Response(
        JSON.stringify({
          email: adminRecord.email,
          display_name: adminRecord.display_name || adminRecord.email.split("@")[0],
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 2: "overview" (updated with Stage 8B metrics)
    // -------------------------------------------------------------
    if (action === "overview") {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      const [
        leadsTotalRes,
        leadsPaidRes,
        paymentsPaidCountRes,
        paymentsNeedsReviewRes,
        profilesSubmittedRes,
        profilesApprovedRes,
        profilesNeedsChangesRes,
        profilesRejectedRes,
        newLeadsRes,
        newPaidRes,
        newProfilesRes,
        paymentsPaidAmountsRes,
        unpaidLeads7dRes,
        paidPendingProfileRes,
        leads30dRes,
        responsesPendingRes,
        reportsOpenRes,
      ] = await Promise.all([
        supabase.from("leads").select("id", { count: "exact", head: true }),
        supabase.from("leads").select("id", { count: "exact", head: true }).in("status", ["paid", "profile_submitted"]),
        supabase.from("payments").select("id", { count: "exact", head: true }).eq("status", "paid"),
        supabase.from("payments").select("id", { count: "exact", head: true }).eq("status", "needs_review"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "submitted"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "approved"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "needs_changes"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "rejected"),
        supabase.from("leads").select("id", { count: "exact", head: true }).gte("created_at", sevenDaysAgo),
        supabase.from("payments").select("id", { count: "exact", head: true }).eq("status", "paid").gte("paid_at", sevenDaysAgo),
        supabase.from("profiles").select("id", { count: "exact", head: true }).gte("submitted_at", sevenDaysAgo),
        supabase.from("payments").select("paid_amount").eq("status", "paid"),
        supabase.from("leads").select("id", { count: "exact", head: true }).eq("status", "lead").gte("created_at", sevenDaysAgo),
        supabase.from("leads").select("id", { count: "exact", head: true }).eq("status", "paid"),
        supabase.from("leads").select("status").gte("created_at", thirtyDaysAgo),
        // Stage 8B: responses_pending (count of introductions with status 'interested' and desk_status 'pending')
        supabase.from("introductions").select("id", { count: "exact", head: true }).eq("status", "interested").eq("desk_status", "pending"),
        // Stage 8B: reports_open (count of introduction_reports with status 'open')
        supabase.from("introduction_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
      ]);

      let totalCents = 0;
      if (paymentsPaidAmountsRes.data) {
        for (const row of paymentsPaidAmountsRes.data) {
          const amt = row.paid_amount ? Number(row.paid_amount) : 0;
          if (!isNaN(amt) && amt > 0) {
            totalCents += Math.round(amt * 100);
          }
        }
      }
      const revenueNgn = totalCents / 100;

      let conversion30d = 0;
      if (leads30dRes.data && leads30dRes.data.length > 0) {
        const total30d = leads30dRes.data.length;
        const converted30d = leads30dRes.data.filter(
          (l: any) => l.status === "paid" || l.status === "profile_submitted"
        ).length;
        conversion30d = Number(((converted30d / total30d) * 100).toFixed(1));
      }

      // Stage 8C: mutual_ready (count of match_pairs with status 'ready' that are currently mutual)
      const mutualSet = await syncMutualPairs(supabase);
      const { data: readyPairs } = await supabase
        .from("match_pairs")
        .select("profile_a_id, profile_b_id")
        .eq("status", "ready");

      const mutualReadyPairs = (readyPairs || []).filter((p: any) =>
        mutualSet.has(`${p.profile_a_id}:${p.profile_b_id}`)
      );

      let mutualReadyCount = 0;
      if (mutualReadyPairs.length > 0) {
        const profIds = Array.from(
          new Set(mutualReadyPairs.flatMap((p: any) => [p.profile_a_id, p.profile_b_id]))
        );
        const { data: profs } = await supabase
          .from("profiles")
          .select("id, status")
          .in("id", profIds);
        const approvedSet = new Set(
          (profs || []).filter((p: any) => p.status === "approved").map((p: any) => p.id)
        );
        mutualReadyCount = mutualReadyPairs.filter(
          (p: any) => approvedSet.has(p.profile_a_id) && approvedSet.has(p.profile_b_id)
        ).length;
      }

      return new Response(
        JSON.stringify({
          leads_total: leadsTotalRes.count ?? 0,
          leads_paid: leadsPaidRes.count ?? 0,
          payments_paid: paymentsPaidCountRes.count ?? 0,
          revenue_ngn: revenueNgn,
          payments_needs_review: paymentsNeedsReviewRes.count ?? 0,
          profiles_by_status: {
            submitted: profilesSubmittedRes.count ?? 0,
            approved: profilesApprovedRes.count ?? 0,
            needs_changes: profilesNeedsChangesRes.count ?? 0,
            rejected: profilesRejectedRes.count ?? 0,
          },
          last_7_days: {
            new_leads: newLeadsRes.count ?? 0,
            new_paid: newPaidRes.count ?? 0,
            new_profiles: newProfilesRes.count ?? 0,
          },
          unpaid_leads_7d: unpaidLeads7dRes.count ?? 0,
          paid_pending_profile: paidPendingProfileRes.count ?? 0,
          conversion_30d: conversion30d,
          // Stage 8B metrics
          responses_pending: responsesPendingRes.count ?? 0,
          reports_open: reportsOpenRes.count ?? 0,
          // Stage 8C metric
          mutual_ready: mutualReadyCount,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 3: "list-profiles"
    // -------------------------------------------------------------
    if (action === "list-profiles") {
      const page = Math.max(1, parseInt(body.page, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(body.page_size, 10) || 20));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      const [
        allCountRes,
        submittedCountRes,
        needsChangesCountRes,
        approvedCountRes,
        rejectedCountRes,
      ] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "submitted"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "needs_changes"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "approved"),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "rejected"),
      ]);

      const statusCounts = {
        all: allCountRes.count ?? 0,
        submitted: submittedCountRes.count ?? 0,
        needs_changes: needsChangesCountRes.count ?? 0,
        approved: approvedCountRes.count ?? 0,
        rejected: rejectedCountRes.count ?? 0,
      };

      let query = supabase
        .from("profiles")
        .select("id, payment_id, full_name, age, gender, state_of_residence, genotype, religion, status, submitted_at, photo_paths", { count: "exact" })
        .order("submitted_at", { ascending: false });

      if (body.status && ALLOWED_PROFILE_STATUSES.includes(body.status)) {
        query = query.eq("status", body.status);
      }

      if (body.search && typeof body.search === "string") {
        const sanitizedSearch = body.search
          .replace(/[^a-zA-Z0-9\s'-]/g, "")
          .trim()
          .slice(0, 50);

        if (sanitizedSearch.length > 0) {
          query = query.ilike("full_name", `%${sanitizedSearch}%`);
        }
      }

      query = query.range(from, to);

      const { data: profiles, count: totalCount, error: profilesErr } = await query;

      if (profilesErr) {
        console.error("Error listing profiles:", profilesErr);
        return new Response(
          JSON.stringify({ error: "Failed to load profiles." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const paymentIds = Array.from(new Set((profiles || []).map((p: any) => p.payment_id).filter(Boolean)));
      const planNameMap = new Map<string, string>();

      if (paymentIds.length > 0) {
        const { data: paymentsData } = await supabase
          .from("payments")
          .select("id, plan_name")
          .in("id", paymentIds);

        if (paymentsData) {
          for (const pay of paymentsData) {
            planNameMap.set(pay.id, pay.plan_name || "Membership");
          }
        }
      }

      const rows = (profiles || []).map((p: any) => ({
        id: p.id,
        full_name: p.full_name,
        age: p.age,
        gender: p.gender,
        state_of_residence: p.state_of_residence,
        genotype: p.genotype,
        religion: p.religion,
        status: p.status,
        submitted_at: p.submitted_at,
        plan_name: planNameMap.get(p.payment_id) || "Membership",
        photo_count: Array.isArray(p.photo_paths) ? p.photo_paths.length : 0,
      }));

      return new Response(
        JSON.stringify({
          rows,
          total: totalCount ?? 0,
          status_counts: statusCounts,
          page,
          page_size: pageSize,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 4: "get-profile"
    // -------------------------------------------------------------
    if (action === "get-profile") {
      const profileId = body.id;
      if (!profileId || typeof profileId !== "string" || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: profile, error: profileErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", profileId)
        .maybeSingle();

      if (profileErr) {
        console.error("Error fetching profile:", profileErr);
        return new Response(
          JSON.stringify({ error: "Database error." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!profile) {
        return new Response(
          JSON.stringify({ error: "Profile not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "view_profile",
        target_type: "profile",
        target_id: profile.id,
        details: { full_name: profile.full_name },
      });

      let leadData: any = null;
      if (profile.lead_id) {
        const { data: lead } = await supabase
          .from("leads")
          .select("whatsapp, email, seeking_gender, quiz_answers, utm, created_at")
          .eq("id", profile.lead_id)
          .maybeSingle();
        leadData = lead;
      }

      let paymentData: any = null;
      if (profile.payment_id) {
        const { data: payment } = await supabase
          .from("payments")
          .select("plan_name, amount_ngn, paid_at")
          .eq("id", profile.payment_id)
          .maybeSingle();
        paymentData = payment;
      }

      let photoUrls: string[] = [];
      const photoPaths: string[] = Array.isArray(profile.photo_paths) ? profile.photo_paths : [];
      if (photoPaths.length > 0) {
        const { data: signedUrlsData, error: signedUrlsErr } = await supabase.storage
          .from("profile-photos")
          .createSignedUrls(photoPaths, 600);

        if (signedUrlsErr) {
          console.error("Error generating signed photo URLs:", signedUrlsErr);
        } else if (signedUrlsData) {
          photoUrls = signedUrlsData.map((item: any) => item.signedUrl).filter(Boolean);
        }
      }

      return new Response(
        JSON.stringify({
          profile,
          lead: leadData,
          payment: paymentData,
          photo_urls: photoUrls,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 5: "update-profile"
    // -------------------------------------------------------------
    if (action === "update-profile") {
      const profileId = body.id;
      if (!profileId || typeof profileId !== "string" || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const newStatus = cleanString(body.status);
      if (!ALLOWED_PROFILE_STATUSES.includes(newStatus)) {
        return new Response(
          JSON.stringify({ error: "Invalid status value." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const adminNotes = cleanString(body.admin_notes).slice(0, 1000);

      const { data: existingProfile, error: getErr } = await supabase
        .from("profiles")
        .select("id, status")
        .eq("id", profileId)
        .maybeSingle();

      if (getErr) {
        console.error("Error fetching profile before update:", getErr);
        return new Response(
          JSON.stringify({ error: "Database error." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!existingProfile) {
        return new Response(
          JSON.stringify({ error: "Profile not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const oldStatus = existingProfile.status;

      const { error: updateErr } = await supabase
        .from("profiles")
        .update({
          status: newStatus,
          admin_notes: adminNotes || null,
        })
        .eq("id", profileId);

      if (updateErr) {
        console.error("Error updating profile:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to update profile." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "update_profile_status",
        target_type: "profile",
        target_id: profileId,
        details: {
          old_status: oldStatus,
          new_status: newStatus,
          admin_notes: adminNotes,
        },
      });

      return new Response(
        JSON.stringify({
          ok: true,
          status: newStatus,
          admin_notes: adminNotes,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 6: "list-leads"
    // -------------------------------------------------------------
    if (action === "list-leads") {
      const tab = body.tab === "paid_pending_profile" || body.tab === "all" ? body.tab : "unpaid";
      const period = body.period === "today" || body.period === "30d" || body.period === "all" ? body.period : "7d";
      const page = Math.max(1, parseInt(body.page, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(body.page_size, 10) || 20));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let periodStart: string | null = null;
      if (period === "today") {
        periodStart = getLagosTodayStartISO();
      } else if (period === "7d") {
        periodStart = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      } else if (period === "30d") {
        periodStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      }

      let sanitizedSearch = "";
      if (body.search && typeof body.search === "string") {
        sanitizedSearch = body.search
          .replace(/[^a-zA-Z0-9\s'-]/g, "")
          .trim()
          .slice(0, 50);
      }

      const applyPeriodAndSearch = (builder: any) => {
        let b = builder;
        if (periodStart) {
          b = b.gte("created_at", periodStart);
        }
        if (sanitizedSearch.length > 0) {
          b = b.ilike("full_name", `%${sanitizedSearch}%`);
        }
        return b;
      };

      const [unpaidCountRes, paidPendingCountRes, allCountRes] = await Promise.all([
        applyPeriodAndSearch(supabase.from("leads").select("id", { count: "exact", head: true }).eq("status", "lead")),
        applyPeriodAndSearch(supabase.from("leads").select("id", { count: "exact", head: true }).eq("status", "paid")),
        applyPeriodAndSearch(supabase.from("leads").select("id", { count: "exact", head: true })),
      ]);

      const tabCounts = {
        unpaid: unpaidCountRes.count ?? 0,
        paid_pending_profile: paidPendingCountRes.count ?? 0,
        all: allCountRes.count ?? 0,
      };

      const followupStatusFilter = cleanString(body.followup_status);
      let allowedLeadIds: string[] | null = null;
      let excludedLeadIds: string[] | null = null;

      if (followupStatusFilter && ALLOWED_FOLLOWUP_STATUSES.includes(followupStatusFilter)) {
        if (followupStatusFilter === "new") {
          const { data: nonNewRows } = await supabase
            .from("lead_followups")
            .select("lead_id")
            .in("status", ["contacted", "replied", "not_interested", "converted"])
            .limit(1000);

          if (nonNewRows && nonNewRows.length > 0) {
            excludedLeadIds = nonNewRows.map((r: any) => r.lead_id).filter(Boolean);
          }
        } else {
          const { data: matchingRows } = await supabase
            .from("lead_followups")
            .select("lead_id")
            .eq("status", followupStatusFilter)
            .limit(1000);

          allowedLeadIds = (matchingRows || []).map((r: any) => r.lead_id).filter(Boolean);
          if (allowedLeadIds.length === 0) {
            return new Response(
              JSON.stringify({
                rows: [],
                total: 0,
                tab_counts: tabCounts,
                page,
                page_size: pageSize,
              }),
              { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
      }

      let query = supabase
        .from("leads")
        .select("id, full_name, whatsapp, seeking_gender, created_at, status, quiz_answers, utm", { count: "exact" })
        .order("created_at", { ascending: false });

      query = applyPeriodAndSearch(query);

      if (tab === "unpaid") {
        query = query.eq("status", "lead");
      } else if (tab === "paid_pending_profile") {
        query = query.eq("status", "paid");
      }

      if (allowedLeadIds && allowedLeadIds.length > 0) {
        query = query.in("id", allowedLeadIds);
      } else if (excludedLeadIds && excludedLeadIds.length > 0) {
        query = query.not("id", "in", `(${excludedLeadIds.join(",")})`);
      }

      query = query.range(from, to);

      const { data: leadsData, count: totalCount, error: leadsErr } = await query;

      if (leadsErr) {
        console.error("Error listing leads:", leadsErr);
        return new Response(
          JSON.stringify({ error: "Failed to load leads." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const leads = leadsData || [];
      const pageLeadIds = leads.map((l: any) => l.id).filter(Boolean);

      const followupMap = new Map<string, any>();
      if (pageLeadIds.length > 0) {
        const { data: followupsData } = await supabase
          .from("lead_followups")
          .select("lead_id, status, contact_count, last_contacted_at, notes")
          .in("lead_id", pageLeadIds);

        if (followupsData) {
          for (const f of followupsData) {
            followupMap.set(f.lead_id, f);
          }
        }
      }

      const paidLeadIds = leads
        .filter((l: any) => l.status === "paid" || tab === "paid_pending_profile")
        .map((l: any) => l.id);

      const paymentMap = new Map<string, { plan_name: string; paid_at: string | null }>();
      if (paidLeadIds.length > 0) {
        const { data: paymentsData } = await supabase
          .from("payments")
          .select("lead_id, plan_name, paid_at, created_at")
          .in("lead_id", paidLeadIds)
          .eq("status", "paid")
          .order("created_at", { ascending: false });

        if (paymentsData) {
          for (const p of paymentsData) {
            if (!paymentMap.has(p.lead_id)) {
              paymentMap.set(p.lead_id, {
                plan_name: p.plan_name || "Matchmaking Plan",
                paid_at: p.paid_at || null,
              });
            }
          }
        }
      }

      const rows = leads.map((lead: any) => {
        const quiz = lead.quiz_answers || {};
        const utm = lead.utm || {};
        const fu = followupMap.get(lead.id);
        const paymentInfo = paymentMap.get(lead.id);

        return {
          id: lead.id,
          full_name: lead.full_name,
          whatsapp: lead.whatsapp,
          seeking_gender: lead.seeking_gender,
          created_at: lead.created_at,
          status: lead.status,
          quiz_highlights: {
            timeline: quiz.timeline || null,
            hardest: quiz.hardest || null,
            readiness: quiz.readiness || null,
          },
          utm_source: utm.utm_source || null,
          utm_campaign: utm.utm_campaign || null,
          followup: {
            status: fu?.status || "new",
            contact_count: fu?.contact_count ?? 0,
            last_contacted_at: fu?.last_contacted_at || null,
          },
          ...(paymentInfo ? { plan_name: paymentInfo.plan_name, paid_at: paymentInfo.paid_at } : {}),
        };
      });

      return new Response(
        JSON.stringify({
          rows,
          total: totalCount ?? 0,
          tab_counts: tabCounts,
          page,
          page_size: pageSize,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 7: "get-lead"
    // -------------------------------------------------------------
    if (action === "get-lead") {
      const leadId = body.id;
      if (!leadId || typeof leadId !== "string" || !UUID_REGEX.test(leadId)) {
        return new Response(
          JSON.stringify({ error: "Invalid lead identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: lead, error: leadErr } = await supabase
        .from("leads")
        .select("*")
        .eq("id", leadId)
        .maybeSingle();

      if (leadErr) {
        console.error("Error fetching lead:", leadErr);
        return new Response(
          JSON.stringify({ error: "Database error." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!lead) {
        return new Response(
          JSON.stringify({ error: "Lead not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "view_lead",
        target_type: "lead",
        target_id: lead.id,
        details: { full_name: lead.full_name },
      });

      const [followupRes, paymentsRes, profileRes] = await Promise.all([
        supabase.from("lead_followups").select("*").eq("lead_id", leadId).maybeSingle(),
        supabase.from("payments").select("plan_name, amount_ngn, status, paid_at").eq("lead_id", leadId).order("created_at", { ascending: false }),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("lead_id", leadId),
      ]);

      const followup = followupRes.data || {
        lead_id: leadId,
        status: "new",
        notes: "",
        contact_count: 0,
        last_contacted_at: null,
      };

      const payments = (paymentsRes.data || []).map((p: any) => ({
        plan_name: p.plan_name || "Matchmaking Plan",
        amount_ngn: p.amount_ngn,
        status: p.status,
        paid_at: p.paid_at,
      }));

      const profileSubmitted = (profileRes.count ?? 0) > 0 || lead.status === "profile_submitted";

      return new Response(
        JSON.stringify({
          lead,
          followup,
          payments,
          profile_submitted: profileSubmitted,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 8: "update-followup"
    // -------------------------------------------------------------
    if (action === "update-followup") {
      const leadId = body.lead_id;
      if (!leadId || typeof leadId !== "string" || !UUID_REGEX.test(leadId)) {
        return new Response(
          JSON.stringify({ error: "Invalid lead identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const newStatus = cleanString(body.status);
      if (!ALLOWED_FOLLOWUP_STATUSES.includes(newStatus)) {
        return new Response(
          JSON.stringify({ error: "Invalid status value." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const notes = cleanString(body.notes).slice(0, 1000);
      const markContacted = Boolean(body.mark_contacted);

      const { data: existingFollowup } = await supabase
        .from("lead_followups")
        .select("*")
        .eq("lead_id", leadId)
        .maybeSingle();

      const oldStatus = existingFollowup?.status || "new";

      if (oldStatus === "not_interested" && markContacted) {
        return new Response(
          JSON.stringify({ error: "not_interested" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      let contactCount = existingFollowup?.contact_count ?? 0;
      let lastContactedAt = existingFollowup?.last_contacted_at || null;
      let finalStatus = newStatus;

      if (markContacted) {
        contactCount += 1;
        lastContactedAt = new Date().toISOString();
        if (finalStatus === "new") {
          finalStatus = "contacted";
        }
      }

      const nowIso = new Date().toISOString();

      const { data: savedFollowup, error: upsertErr } = await supabase
        .from("lead_followups")
        .upsert(
          {
            lead_id: leadId,
            status: finalStatus,
            notes: notes || null,
            contact_count: contactCount,
            last_contacted_at: lastContactedAt,
            updated_at: nowIso,
          },
          { onConflict: "lead_id" }
        )
        .select()
        .single();

      if (upsertErr) {
        console.error("Error updating lead followup:", upsertErr);
        return new Response(
          JSON.stringify({ error: "Failed to update followup." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "update_followup",
        target_type: "lead",
        target_id: leadId,
        details: {
          old_status: oldStatus,
          new_status: finalStatus,
          mark_contacted: markContacted,
          contact_count: contactCount,
          notes_length: notes.length,
        },
      });

      return new Response(
        JSON.stringify({
          ok: true,
          followup: savedFollowup,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 9: "access-link" (for leads without profile)
    // -------------------------------------------------------------
    if (action === "access-link") {
      const leadId = body.lead_id;
      if (!leadId || typeof leadId !== "string" || !UUID_REGEX.test(leadId)) {
        return new Response(
          JSON.stringify({ error: "Invalid lead identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: payment } = await supabase
        .from("payments")
        .select("id, access_token, status")
        .eq("lead_id", leadId)
        .eq("status", "paid")
        .not("access_token", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!payment || !payment.access_token) {
        return new Response(
          JSON.stringify({ error: "not_available" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { count: profileCount } = await supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("lead_id", leadId);

      if ((profileCount ?? 0) > 0) {
        return new Response(
          JSON.stringify({ error: "not_available" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const rawSiteUrl = Deno.env.get("SITE_URL");
      if (!rawSiteUrl) {
        console.error("Missing secret: SITE_URL");
        return new Response(
          JSON.stringify({ error: "Server configuration error" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const cleanSiteUrl = rawSiteUrl.replace(/\/+$/, "");
      const link = `${cleanSiteUrl}/access/${payment.access_token}`;

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "view_access_link",
        target_type: "lead",
        target_id: leadId,
        details: {},
      });

      return new Response(
        JSON.stringify({ link }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 10: "campaign-stats"
    // -------------------------------------------------------------
    if (action === "campaign-stats") {
      const period = body.period === "7d" ? "7d" : "30d";
      const days = period === "7d" ? 7 : 30;
      const periodStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

      const { data: leadsData, error: leadsErr } = await supabase
        .from("leads")
        .select("created_at, status, utm")
        .gte("created_at", periodStart)
        .limit(5000);

      if (leadsErr) {
        console.error("Error fetching leads for campaign stats:", leadsErr);
        return new Response(
          JSON.stringify({ error: "Failed to load campaign stats." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const leads = leadsData || [];
      const truncated = leads.length >= 5000;

      const groups = new Map<string, { source: string; campaign: string; leads: number; paid: number }>();

      for (const lead of leads) {
        const utm = (lead.utm && typeof lead.utm === "object") ? lead.utm : {};
        const source = cleanString(utm.utm_source) || "direct";
        const campaign = cleanString(utm.utm_campaign) || "(none)";
        const key = `${source} / ${campaign}`;

        let entry = groups.get(key);
        if (!entry) {
          entry = { source, campaign, leads: 0, paid: 0 };
          groups.set(key, entry);
        }

        entry.leads += 1;
        if (lead.status === "paid" || lead.status === "profile_submitted") {
          entry.paid += 1;
        }
      }

      const rows = Array.from(groups.values()).map((g) => ({
        source: g.source,
        campaign: g.campaign,
        leads: g.leads,
        paid: g.paid,
        conversion_pct: g.leads > 0 ? Number(((g.paid / g.leads) * 100).toFixed(1)) : 0,
      }));

      rows.sort((a, b) => b.leads - a.leads);
      const top30 = rows.slice(0, 30);

      return new Response(
        JSON.stringify({
          period,
          truncated,
          rows: top30,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 11: "member-introductions" (STAGE 8A & 8B updated)
    // -------------------------------------------------------------
    if (action === "member-introductions") {
      const profileId = cleanString(body.profile_id);
      if (!profileId || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const entitlement = await computeEntitlement(supabase, profileId);
      if (!entitlement) {
        return new Response(
          JSON.stringify({ error: "Profile not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Stage 8B: additionally select seen_at and desk_status
      const { data: introsData, error: introsErr } = await supabase
        .from("introductions")
        .select("id, candidate_profile_id, status, counts_toward_limit, admin_note, shown_at, responded_at, seen_at, desk_status")
        .eq("member_profile_id", profileId)
        .order("shown_at", { ascending: false });

      if (introsErr) {
        console.error("Error fetching introductions:", introsErr);
        return new Response(
          JSON.stringify({ error: "Failed to fetch introductions." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const intros = introsData || [];
      const candIds = Array.from(new Set(intros.map((i: any) => i.candidate_profile_id).filter(Boolean)));
      const candMap = new Map<string, { full_name: string; age: number }>();

      if (candIds.length > 0) {
        const { data: candProfiles } = await supabase
          .from("profiles")
          .select("id, full_name, age")
          .in("id", candIds);

        if (candProfiles) {
          for (const cp of candProfiles) {
            candMap.set(cp.id, { full_name: cp.full_name, age: cp.age });
          }
        }
      }

      const introductions = intros.map((i: any) => {
        const cand = candMap.get(i.candidate_profile_id);
        return {
          id: i.id,
          candidate_profile_id: i.candidate_profile_id,
          candidate_name: cand?.full_name || "Candidate",
          candidate_age: cand?.age || 0,
          status: i.status,
          counts_toward_limit: i.counts_toward_limit,
          admin_note: i.admin_note,
          shown_at: i.shown_at,
          responded_at: i.responded_at,
          // Stage 8B fields
          seen_at: i.seen_at || null,
          desk_status: i.desk_status || "pending",
        };
      });

      return new Response(
        JSON.stringify({
          entitlement,
          introductions,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 12: "suggest-candidates"
    // -------------------------------------------------------------
    if (action === "suggest-candidates") {
      const profileId = cleanString(body.profile_id);
      if (!profileId || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: member, error: memberErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", profileId)
        .maybeSingle();

      if (memberErr || !member) {
        return new Response(
          JSON.stringify({ error: "Profile not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (member.status !== "approved") {
        return new Response(
          JSON.stringify({ error: "Member profile must be approved to find matches." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const entitlement = await computeEntitlement(supabase, profileId);

      const { data: existingIntros } = await supabase
        .from("introductions")
        .select("candidate_profile_id, status")
        .eq("member_profile_id", profileId)
        .neq("status", "withdrawn");

      const excludedIds = new Set<string>();
      excludedIds.add(profileId);
      if (existingIntros) {
        for (const ei of existingIntros) {
          excludedIds.add(ei.candidate_profile_id);
        }
      }

      const targetGender = member.gender === "woman" ? "man" : "woman";

      const { data: candidateRows, error: candQueryErr } = await supabase
        .from("profiles")
        .select("id, payment_id, full_name, age, gender, state_of_origin, state_of_residence, country_of_residence, genotype, religion, denomination, education, occupation, bio, partner_preferences, photo_paths, status, submitted_at")
        .eq("status", "approved")
        .eq("gender", targetGender)
        .neq("id", profileId)
        .limit(1000);

      if (candQueryErr) {
        console.error("Error fetching candidates pool:", candQueryErr);
        return new Response(
          JSON.stringify({ error: "Failed to search candidates." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const rawPool = (candidateRows || []).filter((c: any) => !excludedIds.has(c.id));

      const candPaymentIds = Array.from(new Set(rawPool.map((c: any) => c.payment_id).filter(Boolean)));
      const paymentsMap = new Map<string, any>();
      const plansMap = new Map<string, any>();

      if (candPaymentIds.length > 0) {
        const { data: paymentsData } = await supabase
          .from("payments")
          .select("id, plan_id, status, paid_at, created_at")
          .in("id", candPaymentIds)
          .eq("status", "paid");

        if (paymentsData) {
          const planIds = new Set<string>();
          for (const p of paymentsData) {
            paymentsMap.set(p.id, p);
            if (p.plan_id) planIds.add(p.plan_id);
          }

          if (planIds.size > 0) {
            const { data: plansData } = await supabase
              .from("plans")
              .select("id, duration_days")
              .in("id", Array.from(planIds));

            if (plansData) {
              for (const pl of plansData) {
                plansMap.set(pl.id, pl);
              }
            }
          }
        }
      }

      const now = Date.now();
      const activeCandidates = rawPool.filter((c: any) => {
        if (!c.payment_id) return false;
        const p = paymentsMap.get(c.payment_id);
        if (!p || p.status !== "paid") return false;
        const pl = plansMap.get(p.plan_id);
        if (pl && typeof pl.duration_days === "number" && pl.duration_days > 0) {
          const starts = p.paid_at ? new Date(p.paid_at).getTime() : new Date(p.created_at).getTime();
          const exp = starts + pl.duration_days * 24 * 60 * 60 * 1000;
          if (now >= exp) return false;
        }
        return true;
      });

      const mPref = member.partner_preferences || {};
      const mAgeMin = Number(mPref.age_min) || 18;
      const mAgeMax = Number(mPref.age_max) || 100;
      const mRelPref = cleanString(mPref.religion_pref) || "same";
      const mGenoReq = mPref.genotype_compatibility_required === true;
      const mLocPref = cleanString(mPref.location_pref) || "same state";

      const relaxArray = Array.isArray(body.relax) ? body.relax : [];
      const relaxSet = new Set(relaxArray.map((r: any) => String(r).toLowerCase().trim()));

      const scoredCandidates: any[] = [];

      for (const candidate of activeCandidates) {
        const cPref = candidate.partner_preferences || {};
        const cAgeMin = Number(cPref.age_min) || 18;
        const cAgeMax = Number(cPref.age_max) || 100;
        const cRelPref = cleanString(cPref.religion_pref) || "same";
        const cGenoReq = cPref.genotype_compatibility_required === true;
        const cLocPref = cleanString(cPref.location_pref) || "same state";

        const ageOk =
          candidate.age >= mAgeMin &&
          candidate.age <= mAgeMax &&
          member.age >= cAgeMin &&
          member.age <= cAgeMax;

        const religionOk = checkReligionCompat(
          mRelPref,
          cRelPref,
          member.religion,
          candidate.religion
        );

        const genotypeOk = checkGenotypeCompat(
          mGenoReq,
          cGenoReq,
          member.genotype,
          candidate.genotype
        );

        const locationOk =
          checkLocationPref(
            mLocPref,
            member.state_of_residence,
            member.country_of_residence,
            candidate.state_of_residence,
            candidate.country_of_residence
          ) &&
          checkLocationPref(
            cLocPref,
            candidate.state_of_residence,
            candidate.country_of_residence,
            member.state_of_residence,
            member.country_of_residence
          );

        if (!ageOk) continue;

        if (!religionOk && !relaxSet.has("religion")) continue;
        if (!genotypeOk && !relaxSet.has("genotype")) continue;
        if (!locationOk && !relaxSet.has("location")) continue;

        let score = 0;
        if (
          cleanString(member.religion).toLowerCase() ===
          cleanString(candidate.religion).toLowerCase()
        ) {
          score += 2;
        }
        if (
          cleanString(member.state_of_residence).toLowerCase() ===
          cleanString(candidate.state_of_residence).toLowerCase()
        ) {
          score += 2;
        }
        if (Math.abs(member.age - candidate.age) <= 5) {
          score += 1;
        }

        scoredCandidates.push({
          candidate,
          score,
          compat: {
            age_ok: ageOk,
            religion_ok: religionOk,
            genotype_ok: genotypeOk,
            location_ok: locationOk,
          },
        });
      }

      scoredCandidates.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const timeA = new Date(a.candidate.submitted_at || 0).getTime();
        const timeB = new Date(b.candidate.submitted_at || 0).getTime();
        return timeA - timeB;
      });

      const total = scoredCandidates.length;
      const page = Math.max(1, parseInt(body.page, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(body.page_size, 10) || 20));
      const from = (page - 1) * pageSize;
      const pageSlice = scoredCandidates.slice(from, from + pageSize);

      const pageCandidateIds = pageSlice.map((sc) => sc.candidate.id);

      const timesShownMap = new Map<string, number>();
      if (pageCandidateIds.length > 0) {
        const { data: timesShownData } = await supabase
          .from("introductions")
          .select("candidate_profile_id")
          .in("candidate_profile_id", pageCandidateIds)
          .neq("status", "withdrawn");

        if (timesShownData) {
          for (const intro of timesShownData) {
            const current = timesShownMap.get(intro.candidate_profile_id) || 0;
            timesShownMap.set(intro.candidate_profile_id, current + 1);
          }
        }
      }

      const photoPathMap = new Map<string, string>();
      const photoPathsToSign: string[] = [];

      for (const sc of pageSlice) {
        const paths = Array.isArray(sc.candidate.photo_paths) ? sc.candidate.photo_paths : [];
        if (paths.length > 0 && paths[0]) {
          photoPathsToSign.push(paths[0]);
        }
      }

      if (photoPathsToSign.length > 0) {
        const { data: signedUrlsData } = await supabase.storage
          .from("profile-photos")
          .createSignedUrls(photoPathsToSign, 600);

        if (signedUrlsData) {
          for (const item of signedUrlsData) {
            if (item.path && item.signedUrl) {
              photoPathMap.set(item.path, item.signedUrl);
            }
          }
        }
      }

      const candidates = pageSlice.map((sc) => {
        const c = sc.candidate;
        const firstPath = Array.isArray(c.photo_paths) && c.photo_paths.length > 0 ? c.photo_paths[0] : null;
        const firstPhotoUrl = firstPath ? photoPathMap.get(firstPath) || null : null;

        return {
          id: c.id,
          full_name: c.full_name,
          age: c.age,
          state_of_residence: c.state_of_residence,
          country_of_residence: c.country_of_residence || "Nigeria",
          genotype: c.genotype,
          religion: c.religion,
          denomination: c.denomination,
          education: c.education,
          occupation: c.occupation,
          bio: c.bio,
          first_photo_url: firstPhotoUrl,
          score: sc.score,
          compat: sc.compat,
          partner_preferences: c.partner_preferences,
          times_shown: timesShownMap.get(c.id) || 0,
          submitted_at: c.submitted_at,
        };
      });

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "search_candidates",
        target_type: "profile",
        target_id: profileId,
        details: { relax: Array.from(relaxSet), count: total },
      });

      return new Response(
        JSON.stringify({
          candidates,
          total,
          page,
          page_size: pageSize,
          entitlement,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 13: "introduce"
    // -------------------------------------------------------------
    if (action === "introduce") {
      const memberProfileId = cleanString(body.member_profile_id);
      const candidateProfileId = cleanString(body.candidate_profile_id);
      const adminNote = cleanString(body.admin_note).slice(0, 500);

      if (
        !memberProfileId ||
        !candidateProfileId ||
        !UUID_REGEX.test(memberProfileId) ||
        !UUID_REGEX.test(candidateProfileId) ||
        memberProfileId === candidateProfileId
      ) {
        return new Response(
          JSON.stringify({ error: "Invalid member or candidate identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: memberProfile, error: mErr } = await supabase
        .from("profiles")
        .select("id, status, gender, payment_id")
        .eq("id", memberProfileId)
        .maybeSingle();

      if (mErr || !memberProfile) {
        return new Response(
          JSON.stringify({ error: "Member profile not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (memberProfile.status !== "approved") {
        return new Response(
          JSON.stringify({ error: "not_approved" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: candidateProfile, error: cErr } = await supabase
        .from("profiles")
        .select("id, status, gender, payment_id")
        .eq("id", candidateProfileId)
        .maybeSingle();

      if (cErr || !candidateProfile) {
        return new Response(
          JSON.stringify({ error: "Candidate profile not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (candidateProfile.status !== "approved") {
        return new Response(
          JSON.stringify({ error: "Candidate profile must be approved." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (memberProfile.gender === candidateProfile.gender) {
        return new Response(
          JSON.stringify({ error: "Introductions require opposite genders." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const entitlement = await computeEntitlement(supabase, memberProfileId);
      if (!entitlement || entitlement.blocked_reason) {
        return new Response(
          JSON.stringify({ error: entitlement?.blocked_reason || "membership_expired" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!candidateProfile.payment_id) {
        return new Response(
          JSON.stringify({ error: "candidate_membership_expired" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: candPayment } = await supabase
        .from("payments")
        .select("id, plan_id, status, paid_at, created_at")
        .eq("id", candidateProfile.payment_id)
        .maybeSingle();

      if (!candPayment || candPayment.status !== "paid") {
        return new Response(
          JSON.stringify({ error: "candidate_membership_expired" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (candPayment.plan_id) {
        const { data: candPlan } = await supabase
          .from("plans")
          .select("id, duration_days")
          .eq("id", candPayment.plan_id)
          .maybeSingle();

        if (candPlan && typeof candPlan.duration_days === "number" && candPlan.duration_days > 0) {
          const candStarts = candPayment.paid_at
            ? new Date(candPayment.paid_at).getTime()
            : new Date(candPayment.created_at).getTime();
          const candExp = candStarts + candPlan.duration_days * 24 * 60 * 60 * 1000;
          if (Date.now() >= candExp) {
            return new Response(
              JSON.stringify({ error: "candidate_membership_expired" }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
      }

      const { data: existingIntro } = await supabase
        .from("introductions")
        .select("id, status")
        .eq("member_profile_id", memberProfileId)
        .eq("candidate_profile_id", candidateProfileId)
        .maybeSingle();

      let introRow: any = null;

      if (existingIntro) {
        if (existingIntro.status !== "withdrawn") {
          return new Response(
            JSON.stringify({ error: "already_introduced" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { data: updatedIntro, error: updateErr } = await supabase
          .from("introductions")
          .update({
            status: "shown",
            desk_status: "pending",
            counts_toward_limit: true,
            shown_at: new Date().toISOString(),
            responded_at: null,
            seen_at: null,
            admin_note: adminNote || null,
            created_by: adminRecord.email,
            payment_id: memberProfile.payment_id,
          })
          .eq("id", existingIntro.id)
          .select()
          .single();

        if (updateErr) {
          console.error("Error reactivating introduction:", updateErr);
          return new Response(
            JSON.stringify({ error: "Failed to create introduction." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        introRow = updatedIntro;
      } else {
        const { data: newIntro, error: insertErr } = await supabase
          .from("introductions")
          .insert({
            member_profile_id: memberProfileId,
            candidate_profile_id: candidateProfileId,
            payment_id: memberProfile.payment_id,
            status: "shown",
            desk_status: "pending",
            counts_toward_limit: true,
            admin_note: adminNote || null,
            created_by: adminRecord.email,
            shown_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (insertErr) {
          console.error("Error inserting introduction:", insertErr);
          return new Response(
            JSON.stringify({ error: "Failed to create introduction." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        introRow = newIntro;
      }

      const newEntitlement = await computeEntitlement(supabase, memberProfileId);

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "create_introduction",
        target_type: "profile",
        target_id: memberProfileId,
        details: {
          candidate_profile_id: candidateProfileId,
          remaining_after: newEntitlement?.remaining ?? null,
          admin_note: adminNote || null,
        },
      });

      return new Response(
        JSON.stringify({
          ok: true,
          introduction: introRow,
          entitlement: newEntitlement,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 14: "withdraw-introduction"
    // -------------------------------------------------------------
    if (action === "withdraw-introduction") {
      const introId = cleanString(body.id);
      if (!introId || !UUID_REGEX.test(introId)) {
        return new Response(
          JSON.stringify({ error: "Invalid introduction identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: intro, error: introErr } = await supabase
        .from("introductions")
        .select("id, member_profile_id, candidate_profile_id, status")
        .eq("id", introId)
        .maybeSingle();

      if (introErr || !intro) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (intro.status !== "shown") {
        return new Response(
          JSON.stringify({ error: "cannot_withdraw" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: updateErr } = await supabase
        .from("introductions")
        .update({
          status: "withdrawn",
          counts_toward_limit: false,
        })
        .eq("id", introId);

      if (updateErr) {
        console.error("Error withdrawing introduction:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to withdraw introduction." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const newEntitlement = await computeEntitlement(supabase, intro.member_profile_id);

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "withdraw_introduction",
        target_type: "introduction",
        target_id: introId,
        details: {
          member_profile_id: intro.member_profile_id,
          candidate_profile_id: intro.candidate_profile_id,
        },
      });

      return new Response(
        JSON.stringify({
          ok: true,
          entitlement: newEntitlement,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 15: "member-link" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "member-link") {
      const profileId = cleanString(body.profile_id);
      if (!profileId || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "not_available" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, status, payment_id")
        .eq("id", profileId)
        .maybeSingle();

      if (!profile || profile.status !== "approved" || !profile.payment_id) {
        return new Response(
          JSON.stringify({ error: "not_available" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: payment } = await supabase
        .from("payments")
        .select("id, status, access_token")
        .eq("id", profile.payment_id)
        .eq("status", "paid")
        .maybeSingle();

      if (!payment || !payment.access_token) {
        return new Response(
          JSON.stringify({ error: "not_available" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const rawSiteUrl = Deno.env.get("SITE_URL");
      if (!rawSiteUrl) {
        console.error("Missing secret: SITE_URL");
        return new Response(
          JSON.stringify({ error: "Server configuration error" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const cleanSiteUrl = rawSiteUrl.replace(/\/+$/, "");
      const link = `${cleanSiteUrl}/access/${payment.access_token}`;

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "view_member_link",
        target_type: "profile",
        target_id: profileId,
        details: {},
      });

      return new Response(
        JSON.stringify({ link }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 16: "list-responses" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "list-responses") {
      const statusFilter = body.status === "all" ? "all" : "pending";
      const page = Math.max(1, parseInt(body.page, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(body.page_size, 10) || 20));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      // Count queries: pending vs all
      const [pendingCountRes, allCountRes] = await Promise.all([
        supabase.from("introductions").select("id", { count: "exact", head: true }).eq("status", "interested").eq("desk_status", "pending"),
        supabase.from("introductions").select("id", { count: "exact", head: true }).eq("status", "interested"),
      ]);

      const counts = {
        pending: pendingCountRes.count ?? 0,
        all: allCountRes.count ?? 0,
      };

      let query = supabase
        .from("introductions")
        .select("id, member_profile_id, candidate_profile_id, status, desk_status, admin_note, shown_at, responded_at")
        .eq("status", "interested")
        .order("responded_at", { ascending: false });

      if (statusFilter === "pending") {
        query = query.eq("desk_status", "pending");
      }

      query = query.range(from, to);

      const { data: introRows, error: introsErr } = await query;

      if (introsErr) {
        console.error("Error listing interested responses:", introsErr);
        return new Response(
          JSON.stringify({ error: "Failed to list responses." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const intros = introRows || [];

      // Collect all profile IDs (members and candidates) for a SINGLE batch query
      const allProfileIds = new Set<string>();
      for (const i of intros) {
        if (i.member_profile_id) allProfileIds.add(i.member_profile_id);
        if (i.candidate_profile_id) allProfileIds.add(i.candidate_profile_id);
      }

      const profileMap = new Map<string, { id: string; full_name: string; age: number; gender: string }>();

      if (allProfileIds.size > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("id, full_name, age, gender")
          .in("id", Array.from(allProfileIds));

        if (profilesData) {
          for (const p of profilesData) {
            profileMap.set(p.id, p);
          }
        }
      }

      // Check reverse introductions in batch
      // Reverse is: member_profile_id = candidate_profile_id AND candidate_profile_id = member_profile_id
      const reverseMap = new Map<string, { exists: boolean; status: string | null }>();

      if (intros.length > 0) {
        const memberIds = Array.from(new Set(intros.map((i: any) => i.member_profile_id)));
        const candidateIds = Array.from(new Set(intros.map((i: any) => i.candidate_profile_id)));

        const { data: reverseIntros } = await supabase
          .from("introductions")
          .select("member_profile_id, candidate_profile_id, status")
          .in("member_profile_id", candidateIds)
          .in("candidate_profile_id", memberIds)
          .neq("status", "withdrawn");

        if (reverseIntros) {
          for (const r of reverseIntros) {
            const key = `${r.candidate_profile_id}:${r.member_profile_id}`;
            reverseMap.set(key, { exists: true, status: r.status });
          }
        }
      }

      const rows = intros.map((i: any) => {
        const member = profileMap.get(i.member_profile_id) || {
          id: i.member_profile_id,
          full_name: "Member",
          age: 0,
          gender: "unknown",
        };
        const candidate = profileMap.get(i.candidate_profile_id) || {
          id: i.candidate_profile_id,
          full_name: "Candidate",
          age: 0,
          gender: "unknown",
        };

        const revKey = `${i.member_profile_id}:${i.candidate_profile_id}`;
        const rev = reverseMap.get(revKey) || { exists: false, status: null };
        const mutual = rev.status === "interested";

        return {
          id: i.id,
          responded_at: i.responded_at,
          desk_status: i.desk_status || "pending",
          admin_note: i.admin_note || null,
          member,
          candidate,
          reverse: rev,
          mutual,
        };
      });

      return new Response(
        JSON.stringify({
          rows,
          counts,
          page,
          page_size: pageSize,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 17: "mark-response" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "mark-response") {
      const introId = cleanString(body.introduction_id);
      const deskStatus = cleanString(body.desk_status);

      if (!introId || !UUID_REGEX.test(introId)) {
        return new Response(
          JSON.stringify({ error: "Invalid introduction identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!ALLOWED_DESK_STATUSES.includes(deskStatus)) {
        return new Response(
          JSON.stringify({ error: "Invalid desk_status value." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: intro, error: introErr } = await supabase
        .from("introductions")
        .select("id, status, desk_status, member_profile_id, candidate_profile_id")
        .eq("id", introId)
        .maybeSingle();

      if (introErr || !intro) {
        return new Response(
          JSON.stringify({ error: "Introduction not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (intro.status !== "interested") {
        return new Response(
          JSON.stringify({ error: "Only introductions with 'interested' status can be marked." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const oldDeskStatus = intro.desk_status || "pending";
      const reviewedAt = deskStatus === "pending" ? null : new Date().toISOString();

      const { error: updateErr } = await supabase
        .from("introductions")
        .update({
          desk_status: deskStatus,
          desk_reviewed_at: reviewedAt,
        })
        .eq("id", introId);

      if (updateErr) {
        console.error("Error updating introduction desk_status:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to update response." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "mark_response",
        target_type: "introduction",
        target_id: introId,
        details: {
          old_desk_status: oldDeskStatus,
          new_desk_status: deskStatus,
          member_profile_id: intro.member_profile_id,
          candidate_profile_id: intro.candidate_profile_id,
        },
      });

      return new Response(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 18: "list-reports" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "list-reports") {
      const statusFilter = body.status === "all" ? "all" : "open";
      const page = Math.max(1, parseInt(body.page, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(body.page_size, 10) || 20));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      const [openCountRes, allCountRes] = await Promise.all([
        supabase.from("introduction_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
        supabase.from("introduction_reports").select("id", { count: "exact", head: true }),
      ]);

      const counts = {
        open: openCountRes.count ?? 0,
        all: allCountRes.count ?? 0,
      };

      let query = supabase
        .from("introduction_reports")
        .select("id, introduction_id, reporter_profile_id, reason, details, status, created_at")
        .order("created_at", { ascending: false });

      if (statusFilter === "open") {
        query = query.eq("status", "open");
      }

      query = query.range(from, to);

      const { data: reportRows, error: repErr } = await query;

      if (repErr) {
        console.error("Error listing reports:", repErr);
        return new Response(
          JSON.stringify({ error: "Failed to list reports." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const reports = reportRows || [];
      const introIds = Array.from(new Set(reports.map((r: any) => r.introduction_id).filter(Boolean)));
      const reporterIds = Array.from(new Set(reports.map((r: any) => r.reporter_profile_id).filter(Boolean)));

      // Batch query introductions to get candidate_profile_id (the reported person)
      const introMap = new Map<string, { candidate_profile_id: string }>();
      const candidateIds = new Set<string>();

      if (introIds.length > 0) {
        const { data: introsData } = await supabase
          .from("introductions")
          .select("id, candidate_profile_id")
          .in("id", introIds);

        if (introsData) {
          for (const i of introsData) {
            introMap.set(i.id, i);
            if (i.candidate_profile_id) candidateIds.add(i.candidate_profile_id);
          }
        }
      }

      // Collect all profile IDs to fetch names
      const allProfileIds = new Set<string>([...(reporterIds as string[]), ...Array.from(candidateIds)]);
      const profileMap = new Map<string, { id: string; full_name: string }>();

      if (allProfileIds.size > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", Array.from(allProfileIds));

        if (profilesData) {
          for (const p of profilesData) {
            profileMap.set(p.id, p);
          }
        }
      }

      const rows = reports.map((r: any) => {
        const reporter = profileMap.get(r.reporter_profile_id) || {
          id: r.reporter_profile_id,
          full_name: "Member",
        };

        const intro = introMap.get(r.introduction_id);
        const reportedId = intro?.candidate_profile_id || "";
        const reported = profileMap.get(reportedId) || {
          id: reportedId,
          full_name: "Reported Profile",
        };

        return {
          id: r.id,
          reason: r.reason,
          details: r.details,
          status: r.status,
          created_at: r.created_at,
          reporter: { id: reporter.id, full_name: reporter.full_name },
          reported: { id: reported.id, full_name: reported.full_name },
          introduction_id: r.introduction_id,
        };
      });

      return new Response(
        JSON.stringify({
          rows,
          counts,
          page,
          page_size: pageSize,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 19: "resolve-report" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "resolve-report") {
      const reportId = cleanString(body.id);
      if (!reportId || !UUID_REGEX.test(reportId)) {
        return new Response(
          JSON.stringify({ error: "Invalid report identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: report, error: repErr } = await supabase
        .from("introduction_reports")
        .select("id, status")
        .eq("id", reportId)
        .maybeSingle();

      if (repErr || !report) {
        return new Response(
          JSON.stringify({ error: "Report not found." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: updateErr } = await supabase
        .from("introduction_reports")
        .update({ status: "reviewed" })
        .eq("id", reportId);

      if (updateErr) {
        console.error("Error updating report status:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to resolve report." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "resolve_report",
        target_type: "report",
        target_id: reportId,
        details: { old_status: report.status, new_status: "reviewed" },
      });

      return new Response(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 20: "mutual-matches" (STAGE 8C)
    // -------------------------------------------------------------
    if (action === "mutual-matches") {
      const tab = ["ready", "active", "closed", "all"].includes(body?.tab)
        ? body.tab
        : "ready";
      const page = Math.max(1, parseInt(body?.page, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(body?.page_size, 10) || 20));

      const mutualSet = await syncMutualPairs(supabase);

      const { data: allPairs, error: pairsErr } = await supabase
        .from("match_pairs")
        .select("*")
        .order("created_at", { ascending: false });

      if (pairsErr) {
        console.error("Error fetching match_pairs:", pairsErr);
        return new Response(
          JSON.stringify({ error: "Failed to list mutual matches." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Rule: A row is listed when its status is not 'ready' OR its pair is in the current mutual set
      let listedPairs = (allPairs || []).filter(
        (p: any) => p.status !== "ready" || mutualSet.has(`${p.profile_a_id}:${p.profile_b_id}`)
      );

      // Rule: Only include pairs where BOTH profiles currently have status 'approved'
      const allProfileIds = Array.from(
        new Set(listedPairs.flatMap((p: any) => [p.profile_a_id, p.profile_b_id]))
      );

      const profileMap = new Map<string, any>();
      if (allProfileIds.length > 0) {
        const { data: profsData, error: profsErr } = await supabase
          .from("profiles")
          .select("id, full_name, age, gender, state_of_residence, status, lead_id, payment_id")
          .in("id", allProfileIds);

        if (profsErr) {
          console.error("Error fetching profiles for mutual-matches:", profsErr);
        } else if (profsData) {
          for (const p of profsData) {
            profileMap.set(p.id, p);
          }
        }
      }

      listedPairs = listedPairs.filter((p: any) => {
        const profA = profileMap.get(p.profile_a_id);
        const profB = profileMap.get(p.profile_b_id);
        return profA?.status === "approved" && profB?.status === "approved";
      });

      // Tab counts
      const counts = {
        ready: listedPairs.filter((p: any) => p.status === "ready").length,
        active: listedPairs.filter((p: any) => ["released", "talking", "met"].includes(p.status)).length,
        closed: listedPairs.filter((p: any) => ["not_continuing", "engaged_married"].includes(p.status)).length,
        all: listedPairs.length,
      };

      // Filter by tab
      let filtered = listedPairs;
      if (tab === "ready") {
        filtered = listedPairs.filter((p: any) => p.status === "ready");
      } else if (tab === "active") {
        filtered = listedPairs.filter((p: any) => ["released", "talking", "met"].includes(p.status));
      } else if (tab === "closed") {
        filtered = listedPairs.filter((p: any) => ["not_continuing", "engaged_married"].includes(p.status));
      }

      // Paginate in code
      const startIdx = (page - 1) * pageSize;
      const pagePairs = filtered.slice(startIdx, startIdx + pageSize);

      // Batch load leads for WhatsApp numbers
      const leadIds = Array.from(
        new Set(
          pagePairs.flatMap((p: any) => {
            const a = profileMap.get(p.profile_a_id)?.lead_id;
            const b = profileMap.get(p.profile_b_id)?.lead_id;
            return [a, b].filter(Boolean);
          })
        )
      );
      const leadMap = new Map<string, string>();
      if (leadIds.length > 0) {
        const { data: leadsData } = await supabase
          .from("leads")
          .select("id, whatsapp")
          .in("id", leadIds);
        if (leadsData) {
          for (const l of leadsData) {
            leadMap.set(l.id, l.whatsapp || "");
          }
        }
      }

      // Batch load payments for plan names
      const paymentIds = Array.from(
        new Set(
          pagePairs.flatMap((p: any) => {
            const a = profileMap.get(p.profile_a_id)?.payment_id;
            const b = profileMap.get(p.profile_b_id)?.payment_id;
            return [a, b].filter(Boolean);
          })
        )
      );
      const paymentMap = new Map<string, string>();
      if (paymentIds.length > 0) {
        const { data: paysData } = await supabase
          .from("payments")
          .select("id, plan_name")
          .in("id", paymentIds);
        if (paysData) {
          for (const pay of paysData) {
            paymentMap.set(pay.id, pay.plan_name || "Standard");
          }
        }
      }

      // Batch load introductions and open reports for pagePairs
      const pageProfileIds = Array.from(
        new Set(pagePairs.flatMap((p: any) => [p.profile_a_id, p.profile_b_id]))
      );
      const introPairMap = new Map<string, string[]>();
      const allIntroIds: string[] = [];

      if (pageProfileIds.length > 0) {
        const { data: introsData } = await supabase
          .from("introductions")
          .select("id, member_profile_id, candidate_profile_id")
          .in("member_profile_id", pageProfileIds)
          .in("candidate_profile_id", pageProfileIds);

        if (introsData) {
          for (const intro of introsData) {
            const [a, b] = orderPair(intro.member_profile_id, intro.candidate_profile_id);
            const pairKey = `${a}:${b}`;
            if (!introPairMap.has(pairKey)) {
              introPairMap.set(pairKey, []);
            }
            introPairMap.get(pairKey)!.push(intro.id);
            allIntroIds.push(intro.id);
          }
        }
      }

      const openReportsCountMap = new Map<string, number>();
      if (allIntroIds.length > 0) {
        const { data: reportsData } = await supabase
          .from("introduction_reports")
          .select("id, introduction_id")
          .eq("status", "open")
          .in("introduction_id", allIntroIds);

        if (reportsData) {
          for (const rep of reportsData) {
            const current = openReportsCountMap.get(rep.introduction_id) || 0;
            openReportsCountMap.set(rep.introduction_id, current + 1);
          }
        }
      }

      const rows = pagePairs.map((p: any) => {
        const profA = profileMap.get(p.profile_a_id);
        const profB = profileMap.get(p.profile_b_id);

        const formatPerson = (prof: any) => {
          const fullName = prof?.full_name || "";
          const firstName = fullName.trim().split(/\s+/)[0] || "";
          const whatsapp = (prof?.lead_id ? leadMap.get(prof.lead_id) : "") || "";
          const planName = (prof?.payment_id ? paymentMap.get(prof.payment_id) : "") || "Standard";
          return {
            profile_id: prof?.id || "",
            first_name: firstName,
            full_name: fullName,
            age: prof?.age || 0,
            gender: prof?.gender || "",
            state_of_residence: prof?.state_of_residence || "",
            whatsapp,
            plan_name: planName,
          };
        };

        const personA = formatPerson(profA);
        const personB = formatPerson(profB);

        const pairKey = `${p.profile_a_id}:${p.profile_b_id}`;
        const pairIntros = introPairMap.get(pairKey) || [];
        let pairOpenReports = 0;
        for (const introId of pairIntros) {
          pairOpenReports += openReportsCountMap.get(introId) || 0;
        }

        return {
          id: p.id,
          status: p.status,
          released_at: p.released_at,
          released_by: p.released_by,
          notes: p.notes,
          a_message_sent_at: p.a_message_sent_at,
          b_message_sent_at: p.b_message_sent_at,
          open_reports: pairOpenReports,
          people: [personA, personB],
        };
      });

      // Audit list_mutual_matches with count only (no numbers in details)
      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "list_mutual_matches",
        target_type: "match_pairs",
        target_id: null,
        details: { count: rows.length, tab, page },
      });

      return new Response(
        JSON.stringify({
          rows,
          counts,
          page,
          page_size: pageSize,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 21: "mark-contact-sent" (STAGE 8C)
    // -------------------------------------------------------------
    if (action === "mark-contact-sent") {
      const pairId = cleanString(body?.pair_id);
      const side = cleanString(body?.side).toLowerCase();

      if (!pairId || !UUID_REGEX.test(pairId)) {
        return new Response(
          JSON.stringify({ error: "Invalid pair identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (side !== "a" && side !== "b") {
        return new Response(
          JSON.stringify({ error: "Invalid side parameter. Must be 'a' or 'b'." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: pair, error: pairErr } = await supabase
        .from("match_pairs")
        .select("*")
        .eq("id", pairId)
        .maybeSingle();

      if (pairErr || !pair) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Safety: never send contact details for a pair that has been closed
      if (pair.status === "not_continuing" || pair.status === "engaged_married") {
        return new Response(
          JSON.stringify({ error: "closed" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Load both introduction rows for this pair
      const { data: pairIntros, error: introsErr } = await supabase
        .from("introductions")
        .select("id, member_profile_id, candidate_profile_id, status, desk_status")
        .or(
          `and(member_profile_id.eq.${pair.profile_a_id},candidate_profile_id.eq.${pair.profile_b_id}),and(member_profile_id.eq.${pair.profile_b_id},candidate_profile_id.eq.${pair.profile_a_id})`
        );

      if (introsErr) {
        console.error("Error loading pair introductions:", introsErr);
        return new Response(
          JSON.stringify({ error: "Database error." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const introIds = (pairIntros || []).map((i: any) => i.id);

      // Rule: Refuse with 409 {error:'open_report'} when the pair has any open report
      if (introIds.length > 0) {
        const { count: openRepCount } = await supabase
          .from("introduction_reports")
          .select("id", { count: "exact", head: true })
          .eq("status", "open")
          .in("introduction_id", introIds);

        if ((openRepCount ?? 0) > 0) {
          return new Response(
            JSON.stringify({ error: "open_report" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      // Rule: Refuse with 409 {error:'not_mutual'} when status is 'ready' and the pair is no longer mutual
      if (pair.status === "ready") {
        const isMutual =
          pairIntros &&
          pairIntros.length === 2 &&
          pairIntros.every((i: any) => i.status === "interested");

        if (!isMutual) {
          return new Response(
            JSON.stringify({ error: "not_mutual" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      const nowISO = new Date().toISOString();
      let newASent = pair.a_message_sent_at;
      let newBSent = pair.b_message_sent_at;

      if (side === "a" && !newASent) {
        newASent = nowISO;
      } else if (side === "b" && !newBSent) {
        newBSent = nowISO;
      }

      // Rule: On the first call for a pair also set desk_status = 'forwarded' and desk_reviewed_at = now on BOTH introduction rows of the pair (so members can no longer change their answers)
      const isFirstCall = !pair.a_message_sent_at && !pair.b_message_sent_at;
      if (isFirstCall && introIds.length > 0) {
        await supabase
          .from("introductions")
          .update({ desk_status: "forwarded", desk_reviewed_at: nowISO })
          .in("id", introIds);
      }

      // Rule: When both sent timestamps are set and status is 'ready', set status 'released', released_at now, released_by the admin email
      let newStatus = pair.status;
      let releasedAt = pair.released_at;
      let releasedBy = pair.released_by;

      if (newASent && newBSent && pair.status === "ready") {
        newStatus = "released";
        releasedAt = nowISO;
        releasedBy = adminRecord.email;
      }

      const updatePayload: any = {
        a_message_sent_at: newASent,
        b_message_sent_at: newBSent,
        updated_at: nowISO,
      };

      if (newStatus !== pair.status) {
        updatePayload.status = newStatus;
        updatePayload.released_at = releasedAt;
        updatePayload.released_by = releasedBy;
      }

      const { error: updateErr } = await supabase
        .from("match_pairs")
        .update(updatePayload)
        .eq("id", pairId);

      if (updateErr) {
        console.error("Error updating match_pairs contact sent:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to mark contact as sent." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Audit "mark_contact_sent" with pair id and side
      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "mark_contact_sent",
        target_type: "match_pair",
        target_id: pairId,
        details: { side, status: newStatus },
      });

      return new Response(
        JSON.stringify({
          ok: true,
          status: newStatus,
          a_message_sent_at: newASent,
          b_message_sent_at: newBSent,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 22: "update-match" (STAGE 8C)
    // -------------------------------------------------------------
    if (action === "update-match") {
      const pairId = cleanString(body?.pair_id);
      const targetStatus = cleanString(body?.status);
      const rawNotes = body?.notes;

      if (!pairId || !UUID_REGEX.test(pairId)) {
        return new Response(
          JSON.stringify({ error: "Invalid pair identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!ALLOWED_MATCH_STATUSES.includes(targetStatus)) {
        return new Response(
          JSON.stringify({
            error: "Invalid match status. Must be one of: 'released', 'talking', 'met', 'not_continuing', 'engaged_married'.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: pair, error: pairErr } = await supabase
        .from("match_pairs")
        .select("*")
        .eq("id", pairId)
        .maybeSingle();

      if (pairErr || !pair) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Rule: a pair that is still 'ready' (contact not released) can only be moved to 'not_continuing'
      if (pair.status === "ready" && targetStatus !== "not_continuing") {
        return new Response(
          JSON.stringify({ error: "A ready pair can only be closed as not continuing." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const cleanedNotes =
        typeof rawNotes === "string" ? cleanString(rawNotes).slice(0, 1000) : pair.notes;

      const nowISO = new Date().toISOString();

      // Rule: when moving from 'ready' to 'not_continuing' also set desk_status 'dismissed' on both introduction rows
      if (pair.status === "ready" && targetStatus === "not_continuing") {
        const { data: pairIntros } = await supabase
          .from("introductions")
          .select("id")
          .or(
            `and(member_profile_id.eq.${pair.profile_a_id},candidate_profile_id.eq.${pair.profile_b_id}),and(member_profile_id.eq.${pair.profile_b_id},candidate_profile_id.eq.${pair.profile_a_id})`
          );

        const introIds = (pairIntros || []).map((i: any) => i.id);
        if (introIds.length > 0) {
          await supabase
            .from("introductions")
            .update({ desk_status: "dismissed", desk_reviewed_at: nowISO })
            .in("id", introIds);
        }
      }

      const { error: updateErr } = await supabase
        .from("match_pairs")
        .update({
          status: targetStatus,
          notes: cleanedNotes,
          updated_at: nowISO,
        })
        .eq("id", pairId);

      if (updateErr) {
        console.error("Error updating match pair status:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to update match pair." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Audit "update_match" with old and new status
      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "update_match",
        target_type: "match_pair",
        target_id: pairId,
        details: { old_status: pair.status, new_status: targetStatus },
      });

      return new Response(
        JSON.stringify({ ok: true, status: targetStatus, notes: cleanedNotes }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }


    // ---- Stage 6C actions ----
// =============================================================================
// PART 2: ACTION BLOCKS (paste before the final "unknown_action" return)
// =============================================================================

/*
--------------------------------------------------------------------------------
ACTION: list-plans
--------------------------------------------------------------------------------
*/
if (action === "list-plans") {
  // 1. Fetch all plans ordered by sort_order
  const { data: plans, error: pErr } = await supabase
    .from("plans")
    .select("*")
    .order("sort_order", { ascending: true });

  if (pErr) {
    console.error("Error listing plans:", pErr);
    return new Response(
      JSON.stringify({ error: "Failed to load plans." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 2. Batch fetch paid payments to compute paid_count and active_members
  const { data: paidPayments, error: payErr } = await supabase
    .from("payments")
    .select("plan_id, paid_at")
    .eq("status", "paid");

  if (payErr) {
    console.error("Error fetching payments for plan counts:", payErr);
    return new Response(
      JSON.stringify({ error: "Failed to calculate plan metrics." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const paymentsByPlan = new Map<string, Array<{ paid_at: string | null }>>();
  for (const pay of paidPayments || []) {
    if (!pay.plan_id) continue;
    let list = paymentsByPlan.get(pay.plan_id);
    if (!list) {
      list = [];
      paymentsByPlan.set(pay.plan_id, list);
    }
    list.push(pay);
  }

  const nowMs = Date.now();
  const enrichedPlans = (plans || []).map((plan: any) => {
    const list = paymentsByPlan.get(plan.id) || [];
    const paidCount = list.length;
    let activeMembers = 0;

    for (const p of list) {
      if (plan.duration_days === null || plan.duration_days === undefined) {
        // null = no fixed end date / running indefinitely
        activeMembers++;
      } else if (p.paid_at) {
        const expiresMs = new Date(p.paid_at).getTime() + Number(plan.duration_days) * 24 * 60 * 60 * 1000;
        if (nowMs < expiresMs) {
          activeMembers++;
        }
      }
    }

    return {
      ...plan,
      paid_count: paidCount,
      active_members: activeMembers,
    };
  });

  return new Response(
    JSON.stringify({ ok: true, plans: enrichedPlans }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: update-plan
--------------------------------------------------------------------------------
*/
if (action === "update-plan") {
  const planId = cleanString(body?.id);
  if (!planId || !UUID_REGEX.test(planId)) {
    return new Response(
      JSON.stringify({ error: "Invalid plan ID." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const expectedUpdatedAt = cleanString(body?.expected_updated_at);
  if (!expectedUpdatedAt) {
    return new Response(
      JSON.stringify({ error: "expected_updated_at is required." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const name = cleanString(body?.name);
  if (name.length < 2 || name.length > 40) {
    return new Response(
      JSON.stringify({ error: "Name must be between 2 and 40 characters." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const tagline = body?.tagline !== null && body?.tagline !== undefined
    ? cleanString(body.tagline).slice(0, 80) || null
    : null;

  const badge = body?.badge !== null && body?.badge !== undefined
    ? cleanString(body.badge).slice(0, 24) || null
    : null;

  const headline = cleanString(body?.headline);
  if (headline.length < 2 || headline.length > 80) {
    return new Response(
      JSON.stringify({ error: "Headline must be between 2 and 80 characters." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const priceNgn = validatePriceNgn(body?.price_ngn);
  if (priceNgn === null) {
    return new Response(
      JSON.stringify({ error: "Price must be between ₦1,000 and ₦1,000,000." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const features = validateFeaturesList(body?.features);
  if (!features) {
    return new Response(
      JSON.stringify({ error: "Features must have between 1 and 10 items (3-120 characters each)." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const finePrint = body?.fine_print !== null && body?.fine_print !== undefined
    ? cleanString(body.fine_print).slice(0, 300) || null
    : null;

  let durationDays: number | null = null;
  if (body?.duration_days !== null && body?.duration_days !== undefined && body?.duration_days !== "") {
    const val = Number(body.duration_days);
    if (!Number.isInteger(val) || val < 1 || val > 3650) {
      return new Response(
        JSON.stringify({ error: "Duration days must be null or an integer between 1 and 3650." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    durationDays = val;
  }

  let matchLimit: number | null = null;
  if (body?.match_limit !== null && body?.match_limit !== undefined && body?.match_limit !== "") {
    const val = Number(body.match_limit);
    if (!Number.isInteger(val) || val < 1 || val > 1000) {
      return new Response(
        JSON.stringify({ error: "Match limit must be null or an integer between 1 and 1000." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    matchLimit = val;
  }

  let weeklyIntroCap: number | null = null;
  if (body?.weekly_intro_cap !== null && body?.weekly_intro_cap !== undefined && body?.weekly_intro_cap !== "") {
    const val = Number(body.weekly_intro_cap);
    if (!Number.isInteger(val) || val < 1 || val > 50) {
      return new Response(
        JSON.stringify({ error: "Weekly intro cap must be null or an integer between 1 and 50." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    weeklyIntroCap = val;
  }

  const sortOrder = Number.isInteger(Number(body?.sort_order))
    ? Math.max(0, Math.min(99, Number(body.sort_order)))
    : 0;

  const isFeatured = Boolean(body?.is_featured);
  const isActive = Boolean(body?.is_active);

  // 1. Load the plan
  const { data: existingPlan, error: fetchErr } = await supabase
    .from("plans")
    .select("*")
    .eq("id", planId)
    .maybeSingle();

  if (fetchErr || !existingPlan) {
    return new Response(
      JSON.stringify({ error: "Plan not found." }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 2. Check stale concurrency edit
  const storedUpdatedTime = new Date(existingPlan.updated_at).getTime();
  const expectedUpdatedTime = new Date(expectedUpdatedAt).getTime();
  if (Math.abs(storedUpdatedTime - expectedUpdatedTime) > 1000) {
    return new Response(
      JSON.stringify({ error: "stale" }),
      { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 3. Check last active plan constraint
  if (existingPlan.is_active && !isActive) {
    const { count, error: actErr } = await supabase
      .from("plans")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true)
      .neq("id", planId);

    if (actErr || !count || count === 0) {
      return new Response(
        JSON.stringify({ error: "last_active_plan" }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // 4. If is_featured is true, unset is_featured on all other plans
  if (isFeatured) {
    await supabase
      .from("plans")
      .update({ is_featured: false })
      .neq("id", planId);
  }

  const nowIso = new Date().toISOString();
  const updatePayload = {
    name,
    tagline,
    badge,
    headline,
    price_ngn: priceNgn,
    features,
    fine_print: finePrint,
    duration_days: durationDays,
    match_limit: matchLimit,
    weekly_intro_cap: weeklyIntroCap,
    sort_order: sortOrder,
    is_featured: isFeatured,
    is_active: isActive,
    updated_at: nowIso,
    updated_by: adminRecord.email,
  };

  // 5. Update plan in database
  const { data: updatedPlan, error: updErr } = await supabase
    .from("plans")
    .update(updatePayload)
    .eq("id", planId)
    .select()
    .single();

  if (updErr || !updatedPlan) {
    console.error("Error updating plan:", updErr);
    return new Response(
      JSON.stringify({ error: "Failed to update plan." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 6. Audit logging with detailed old/new changes for limits/price/flags and field names for text
  const changes: Record<string, any> = {};
  if (Number(existingPlan.price_ngn) !== priceNgn) {
    changes.price_ngn = { old: existingPlan.price_ngn, new: priceNgn };
  }
  if (existingPlan.duration_days !== durationDays) {
    changes.duration_days = { old: existingPlan.duration_days, new: durationDays };
  }
  if (existingPlan.match_limit !== matchLimit) {
    changes.match_limit = { old: existingPlan.match_limit, new: matchLimit };
  }
  if (existingPlan.weekly_intro_cap !== weeklyIntroCap) {
    changes.weekly_intro_cap = { old: existingPlan.weekly_intro_cap, new: weeklyIntroCap };
  }
  if (existingPlan.is_active !== isActive) {
    changes.is_active = { old: existingPlan.is_active, new: isActive };
  }
  if (existingPlan.is_featured !== isFeatured) {
    changes.is_featured = { old: existingPlan.is_featured, new: isFeatured };
  }
  if (existingPlan.sort_order !== sortOrder) {
    changes.sort_order = { old: existingPlan.sort_order, new: sortOrder };
  }

  const textFields = ["name", "tagline", "badge", "headline", "features", "fine_print"];
  const textFieldsChanged = textFields.filter(
    (field) => JSON.stringify(existingPlan[field]) !== JSON.stringify(updatePayload[field as keyof typeof updatePayload])
  );
  if (textFieldsChanged.length > 0) {
    changes.text_fields_changed = textFieldsChanged;
  }

  await supabase.from("admin_audit").insert({
    admin_email: adminRecord.email,
    action: "update_plan",
    target_type: "plan",
    target_id: planId,
    details: { plan_name: name, changes },
  });

  return new Response(
    JSON.stringify({ ok: true, plan: updatedPlan }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: create-plan
--------------------------------------------------------------------------------
*/
if (action === "create-plan") {
  const name = cleanString(body?.name);
  if (name.length < 2 || name.length > 40) {
    return new Response(
      JSON.stringify({ error: "Name must be between 2 and 40 characters." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const tagline = body?.tagline !== null && body?.tagline !== undefined
    ? cleanString(body.tagline).slice(0, 80) || null
    : null;

  const badge = body?.badge !== null && body?.badge !== undefined
    ? cleanString(body.badge).slice(0, 24) || null
    : null;

  const headline = cleanString(body?.headline);
  if (headline.length < 2 || headline.length > 80) {
    return new Response(
      JSON.stringify({ error: "Headline must be between 2 and 80 characters." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const priceNgn = validatePriceNgn(body?.price_ngn);
  if (priceNgn === null) {
    return new Response(
      JSON.stringify({ error: "Price must be between ₦1,000 and ₦1,000,000." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const features = validateFeaturesList(body?.features);
  if (!features) {
    return new Response(
      JSON.stringify({ error: "Features must have between 1 and 10 items (3-120 characters each)." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const finePrint = body?.fine_print !== null && body?.fine_print !== undefined
    ? cleanString(body.fine_print).slice(0, 300) || null
    : null;

  let durationDays: number | null = null;
  if (body?.duration_days !== null && body?.duration_days !== undefined && body?.duration_days !== "") {
    const val = Number(body.duration_days);
    if (!Number.isInteger(val) || val < 1 || val > 3650) {
      return new Response(
        JSON.stringify({ error: "Duration days must be null or an integer between 1 and 3650." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    durationDays = val;
  }

  let matchLimit: number | null = null;
  if (body?.match_limit !== null && body?.match_limit !== undefined && body?.match_limit !== "") {
    const val = Number(body.match_limit);
    if (!Number.isInteger(val) || val < 1 || val > 1000) {
      return new Response(
        JSON.stringify({ error: "Match limit must be null or an integer between 1 and 1000." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    matchLimit = val;
  }

  let weeklyIntroCap: number | null = null;
  if (body?.weekly_intro_cap !== null && body?.weekly_intro_cap !== undefined && body?.weekly_intro_cap !== "") {
    const val = Number(body.weekly_intro_cap);
    if (!Number.isInteger(val) || val < 1 || val > 50) {
      return new Response(
        JSON.stringify({ error: "Weekly intro cap must be null or an integer between 1 and 50." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    weeklyIntroCap = val;
  }

  const sortOrder = Number.isInteger(Number(body?.sort_order))
    ? Math.max(0, Math.min(99, Number(body.sort_order)))
    : 99;

  const isFeatured = Boolean(body?.is_featured);

  // Generate unique slug
  let baseSlug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "plan";

  const { data: existingSlugs } = await supabase.from("plans").select("slug");
  const takenSlugs = new Set((existingSlugs || []).map((s: any) => s.slug));

  let finalSlug = baseSlug;
  let counter = 2;
  while (takenSlugs.has(finalSlug)) {
    finalSlug = `${baseSlug}-${counter}`;
    counter++;
  }

  // If new plan is featured, un-feature others
  if (isFeatured) {
    await supabase.from("plans").update({ is_featured: false }).neq("id", "00000000-0000-0000-0000-000000000000");
  }

  const nowIso = new Date().toISOString();
  const insertPayload = {
    slug: finalSlug,
    name,
    tagline,
    badge,
    headline,
    price_ngn: priceNgn,
    features,
    fine_print: finePrint,
    duration_days: durationDays,
    match_limit: matchLimit,
    weekly_intro_cap: weeklyIntroCap,
    sort_order: sortOrder,
    is_featured: isFeatured,
    is_active: false, // Rule: new plans are created inactive
    created_at: nowIso,
    updated_at: nowIso,
    updated_by: adminRecord.email,
  };

  const { data: newPlan, error: insErr } = await supabase
    .from("plans")
    .insert(insertPayload)
    .select()
    .single();

  if (insErr || !newPlan) {
    console.error("Error creating plan:", insErr);
    return new Response(
      JSON.stringify({ error: "Failed to create plan." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  await supabase.from("admin_audit").insert({
    admin_email: adminRecord.email,
    action: "create_plan",
    target_type: "plan",
    target_id: newPlan.id,
    details: { plan_name: name, slug: finalSlug, price_ngn: priceNgn },
  });

  return new Response(
    JSON.stringify({ ok: true, plan: newPlan }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: list-payments
--------------------------------------------------------------------------------
*/
if (action === "list-payments") {
  const allowedStatuses = ["all", "paid", "pending", "needs_review", "failed", "expired"];
  const rawStatus = cleanString(body?.status) || "all";
  const filterStatus = allowedStatuses.includes(rawStatus) ? rawStatus : "all";

  const allowedPeriods = ["today", "7d", "30d", "all"];
  const rawPeriod = cleanString(body?.period) || "30d";
  const filterPeriod = allowedPeriods.includes(rawPeriod) ? rawPeriod : "30d";

  const searchParam = sanitizeMemberSearch(body?.search);

  const page = Math.max(1, Number.isInteger(Number(body?.page)) ? Number(body.page) : 1);
  const pageSize = Math.max(1, Math.min(50, Number.isInteger(Number(body?.page_size)) ? Number(body.page_size) : 20));

  // Determine period start timestamp
  let periodStartIso: string | null = null;
  if (filterPeriod === "today") {
    // Africa/Lagos midnight UTC boundary
    const lagosNow = new Date(Date.now() + 60 * 60 * 1000);
    const y = lagosNow.getUTCFullYear();
    const m = lagosNow.getUTCMonth();
    const d = lagosNow.getUTCDate();
    const lagosMidnightUTC = new Date(Date.UTC(y, m, d) - 60 * 60 * 1000);
    periodStartIso = lagosMidnightUTC.toISOString();
  } else if (filterPeriod === "7d") {
    periodStartIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  } else if (filterPeriod === "30d") {
    periodStartIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  }

  // If member search provided, find matching lead IDs first
  let matchingLeadIds: string[] | null = null;
  if (searchParam.length > 0) {
    const { data: matchedLeads, error: leadSearchErr } = await supabase
      .from("leads")
      .select("id")
      .ilike("full_name", `%${searchParam}%`)
      .limit(200);

    if (leadSearchErr) {
      console.error("Error searching leads by name:", leadSearchErr);
    }
    matchingLeadIds = (matchedLeads || []).map((l: any) => l.id);
  }

  // If search was specified but no leads matched, return empty results
  if (matchingLeadIds !== null && matchingLeadIds.length === 0) {
    return new Response(
      JSON.stringify({
        ok: true,
        rows: [],
        counts: { all: 0, paid: 0, pending: 0, needs_review: 0, failed: 0, expired: 0 },
        total: 0,
        page,
        page_size: pageSize,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 1. Build counts query for the chosen period & search filter
  let countQuery = supabase.from("payments").select("status");
  if (periodStartIso) {
    countQuery = countQuery.gte("created_at", periodStartIso);
  }
  if (matchingLeadIds !== null) {
    countQuery = countQuery.in("lead_id", matchingLeadIds);
  }

  const { data: countRows, error: countErr } = await countQuery;
  if (countErr) {
    console.error("Error fetching payment counts:", countErr);
    return new Response(
      JSON.stringify({ error: "Failed to compute payment counts." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const counts = { all: 0, paid: 0, pending: 0, needs_review: 0, failed: 0, expired: 0 };
  for (const r of countRows || []) {
    counts.all++;
    if (r.status in counts) {
      counts[r.status as keyof typeof counts]++;
    }
  }

  // 2. Build rows query
  // NOTE: access_token column is strictly excluded from select
  let rowsQuery = supabase
    .from("payments")
    .select("id, created_at, status, plan_name, amount_ngn, paid_amount, paid_at, note, bachs_checkout_id, bachs_charge_id, lead_id");

  if (periodStartIso) {
    rowsQuery = rowsQuery.gte("created_at", periodStartIso);
  }
  if (matchingLeadIds !== null) {
    rowsQuery = rowsQuery.in("lead_id", matchingLeadIds);
  }
  if (filterStatus !== "all") {
    rowsQuery = rowsQuery.eq("status", filterStatus);
  }

  const total = filterStatus === "all" ? counts.all : (counts[filterStatus as keyof typeof counts] || 0);
  const fromOffset = (page - 1) * pageSize;
  const toOffset = fromOffset + pageSize - 1;

  rowsQuery = rowsQuery.order("created_at", { ascending: false }).range(fromOffset, toOffset);

  const { data: paymentRows, error: rowsErr } = await rowsQuery;
  if (rowsErr) {
    console.error("Error fetching payment rows:", rowsErr);
    return new Response(
      JSON.stringify({ error: "Failed to list payments." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 3. Batch fetch leads for the payment rows
  const leadIdsToFetch = Array.from(new Set((paymentRows || []).map((p: any) => p.lead_id).filter(Boolean)));
  const leadsMap = new Map<string, { id: string; full_name: string; whatsapp: string }>();

  if (leadIdsToFetch.length > 0) {
    const { data: leadsData } = await supabase
      .from("leads")
      .select("id, full_name, whatsapp")
      .in("id", leadIdsToFetch);

    for (const l of leadsData || []) {
      leadsMap.set(l.id, l);
    }
  }

  const enrichedRows = (paymentRows || []).map((p: any) => {
    const lead = p.lead_id ? leadsMap.get(p.lead_id) || null : null;
    return {
      id: p.id,
      created_at: p.created_at,
      status: p.status,
      plan_name: p.plan_name,
      amount_ngn: p.amount_ngn,
      paid_amount: p.paid_amount,
      paid_at: p.paid_at,
      note: p.note,
      bachs_checkout_id: p.bachs_checkout_id,
      bachs_charge_id: p.bachs_charge_id,
      lead: lead
        ? { id: lead.id, full_name: lead.full_name, whatsapp: lead.whatsapp }
        : null,
    };
  });

  // Audit list_payments with counts only (no phone numbers in details)
  await supabase.from("admin_audit").insert({
    admin_email: adminRecord.email,
    action: "list_payments",
    target_type: "payments",
    target_id: null,
    details: { period: filterPeriod, status: filterStatus, total, page },
  });

  return new Response(
    JSON.stringify({
      ok: true,
      rows: enrichedRows,
      counts,
      total,
      page,
      page_size: pageSize,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: payments-summary
--------------------------------------------------------------------------------
*/
if (action === "payments-summary") {
  const allowedPeriods = ["7d", "30d", "all"];
  const rawPeriod = cleanString(body?.period) || "30d";
  const filterPeriod = allowedPeriods.includes(rawPeriod) ? rawPeriod : "30d";

  let periodStartIso: string | null = null;
  if (filterPeriod === "7d") {
    periodStartIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  } else if (filterPeriod === "30d") {
    periodStartIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  }

  let query = supabase
    .from("payments")
    .select("status, amount_ngn, paid_amount, plan_name")
    .limit(5000);

  if (periodStartIso) {
    query = query.gte("created_at", periodStartIso);
  }

  const { data: rows, error: sumErr } = await query;
  if (sumErr) {
    console.error("Error computing payments summary:", sumErr);
    return new Response(
      JSON.stringify({ error: "Failed to generate payments summary." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const rawList = rows || [];
  const truncated = rawList.length >= 5000;

  let paidCount = 0;
  let revenueCents = 0;
  let needsReviewCount = 0;
  let pendingCount = 0;

  const planStats = new Map<string, { plan_name: string; paid_count: number; revenueCents: number }>();

  for (const row of rawList) {
    if (row.status === "paid") {
      paidCount++;
      const val = Number(row.paid_amount ?? row.amount_ngn) || 0;
      const cents = Math.round(val * 100);
      revenueCents += cents;

      const pName = cleanString(row.plan_name) || "Standard Plan";
      let stat = planStats.get(pName);
      if (!stat) {
        stat = { plan_name: pName, paid_count: 0, revenueCents: 0 };
        planStats.set(pName, stat);
      }
      stat.paid_count++;
      stat.revenueCents += cents;
    } else if (row.status === "needs_review") {
      needsReviewCount++;
    } else if (row.status === "pending") {
      pendingCount++;
    }
  }

  const byPlan = Array.from(planStats.values())
    .map((s) => ({
      plan_name: s.plan_name,
      paid_count: s.paid_count,
      revenue_ngn: s.revenueCents / 100,
    }))
    .sort((a, b) => b.revenue_ngn - a.revenue_ngn);

  return new Response(
    JSON.stringify({
      ok: true,
      paid_count: paidCount,
      revenue_ngn: revenueCents / 100,
      needs_review_count: needsReviewCount,
      pending_count: pendingCount,
      by_plan: byPlan,
      truncated,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}


    // ---- Stage 6D actions ----
/*
--------------------------------------------------------------------------------
ACTION: delete-preview (Stage 6D)
--------------------------------------------------------------------------------
*/
if (action === "delete-preview") {
  const profileIdIn = cleanString(body?.profile_id);
  let targetLeadId = cleanString(body?.lead_id);
  const hasProfileId = Boolean(profileIdIn && UUID_REGEX.test(profileIdIn));

  if (!hasProfileId && (!targetLeadId || !UUID_REGEX.test(targetLeadId))) {
    return new Response(
      JSON.stringify({ error: "Invalid lead or profile ID." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (!UUID_REGEX.test(targetLeadId)) targetLeadId = "";

  // The console now sends a profile id, which also covers members who have no
  // registration lead at all (self-service signups, some imports).
  let profileRow: any = null;
  if (hasProfileId) {
    const { data: byId } = await supabase
      .from("profiles")
      .select("id, lead_id, full_name, user_id, photo_paths, payment_id")
      .eq("id", profileIdIn)
      .maybeSingle();
    profileRow = byId ?? null;
  }

  if (!targetLeadId && profileRow?.lead_id) targetLeadId = profileRow.lead_id;

  // Load lead
  let lead: any = null;
  if (targetLeadId) {
    const { data: leadRow } = await supabase
      .from("leads")
      .select("id, full_name")
      .eq("id", targetLeadId)
      .maybeSingle();
    lead = leadRow ?? null;
  }

  // If not found directly, check if the id given was actually a profile id
  if (!lead && targetLeadId) {
    const { data: profLookup } = await supabase
      .from("profiles")
      .select("lead_id")
      .eq("id", targetLeadId)
      .maybeSingle();

    if (profLookup?.lead_id) {
      targetLeadId = profLookup.lead_id;
      const { data: leadRefound } = await supabase
        .from("leads")
        .select("id, full_name")
        .eq("id", targetLeadId)
        .maybeSingle();
      lead = leadRefound;
    }
  }

  if (!lead && !profileRow) {
    return new Response(
      JSON.stringify({ error: "Person not found." }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const firstName =
    (profileRow?.full_name || lead?.full_name || "Member").trim().split(/\s+/)[0] || "Member";

  // 1. Profiles
  let profs: any[] = [];
  if (targetLeadId) {
    const { data: profRows } = await supabase
      .from("profiles")
      .select("id, payment_id")
      .eq("lead_id", targetLeadId);
    profs = profRows || [];
  }
  if (profileRow && !profs.some((p: any) => p.id === profileRow.id)) profs.push(profileRow);

  const profilesCount = profs.length;
  const profileIds = profs.map((p: any) => p.id);

  // 2. Payments
  let pays: any[] = [];
  if (targetLeadId) {
    const { data: payRows } = await supabase
      .from("payments")
      .select("id, status")
      .eq("lead_id", targetLeadId);
    pays = payRows || [];
  }

  const paymentsCount = pays.length;
  const hasPaidPayment = (pays || []).some(
    (p: any) => p.status === "paid" || p.status === "needs_review"
  );

  const paymentIds = Array.from(
    new Set([
      ...(pays || []).map((p: any) => p.id),
      ...(profs || []).map((p: any) => p.payment_id).filter(Boolean),
    ])
  );

  // 3. Photos (in profile-photos bucket)
  let photosCount = (profileRow?.photo_paths || []).filter(Boolean).length;
  for (const pid of paymentIds) {
    const { data: files } = await supabase.storage
      .from("profile-photos")
      .list(pid, { limit: 100 });
    photosCount += (files || []).filter(
      (f: any) => f.name && f.name !== ".emptyFolderPlaceholder"
    ).length;
  }

  // 4. Introductions (as member or candidate)
  let introsCount = 0;
  if (profileIds.length > 0) {
    const { count: c1 } = await supabase
      .from("introductions")
      .select("id", { count: "exact", head: true })
      .in("member_profile_id", profileIds);

    const { count: c2 } = await supabase
      .from("introductions")
      .select("id", { count: "exact", head: true })
      .in("candidate_profile_id", profileIds);

    introsCount = (c1 || 0) + (c2 || 0);
  }

  // 5. Reports (reporter or reported)
  let reportsCount = 0;
  if (profileIds.length > 0) {
    const { count: r1 } = await supabase
      .from("introduction_reports")
      .select("id", { count: "exact", head: true })
      .in("reporter_profile_id", profileIds);

    const { data: candIntroRows } = await supabase
      .from("introductions")
      .select("id")
      .in("candidate_profile_id", profileIds);
    const candIntroIds = (candIntroRows || []).map((i: any) => i.id);
    let r2: number | null = 0;
    if (candIntroIds.length > 0) {
      const { count: rc } = await supabase
        .from("introduction_reports")
        .select("id", { count: "exact", head: true })
        .in("introduction_id", candIntroIds);
      r2 = rc;
    }

    reportsCount = (r1 || 0) + (r2 || 0);
  }

  // 6. Match Pairs & in_released_pair
  let matchPairsCount = 0;
  let inReleasedPair = false;
  if (profileIds.length > 0) {
    const { data: mpA } = await supabase
      .from("match_pairs")
      .select("id, status")
      .in("profile_a_id", profileIds);

    const { data: mpB } = await supabase
      .from("match_pairs")
      .select("id, status")
      .in("profile_b_id", profileIds);

    const allMp = Array.from(
      new Map([...(mpA || []), ...(mpB || [])].map((m: any) => [m.id, m])).values()
    );

    matchPairsCount = allMp.length;
    inReleasedPair = allMp.some((m: any) => m.status !== "ready");
  }

  // 7. Followups
  let followupsCount = 0;
  if (targetLeadId) {
    const { count: fCount } = await supabase
      .from("lead_followups")
      .select("lead_id", { count: "exact", head: true })
      .eq("lead_id", targetLeadId);
    followupsCount = fCount || 0;
  }

  return new Response(
    JSON.stringify({
      first_name: firstName,
      counts: {
        profiles: profilesCount,
        photos: photosCount,
        payments: paymentsCount,
        introductions: introsCount,
        reports: reportsCount,
        match_pairs: matchPairsCount,
        followups: followupsCount,
      },
      has_paid_payment: hasPaidPayment,
      in_released_pair: inReleasedPair,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: reset-profile (Stage 6D)
--------------------------------------------------------------------------------
*/
if (action === "reset-profile") {
  const profileId = cleanString(body?.profile_id);
  if (!profileId || !UUID_REGEX.test(profileId)) {
    return new Response(
      JSON.stringify({ error: "Invalid profile ID." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (body?.confirm !== "DELETE") {
    return new Response(
      JSON.stringify({ error: "Confirmation text must be 'DELETE'." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 1. Load the profile
  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("id, payment_id, lead_id")
    .eq("id", profileId)
    .maybeSingle();

  if (profErr || !profile) {
    return new Response(
      JSON.stringify({ error: "Profile not found." }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 2. Remove photos from bucket folder
  if (profile.payment_id) {
    const storageRes = await removeStorageFolderFiles(
      supabase,
      "profile-photos",
      profile.payment_id
    );
    if (!storageRes.ok) {
      return new Response(
        JSON.stringify({ error: "storage_failed" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // 3. Delete the profile row (foreign keys cascade introductions, reports, match_pairs)
  const { error: delErr } = await supabase
    .from("profiles")
    .delete()
    .eq("id", profileId);

  if (delErr) {
    console.error("Error deleting profile row:", delErr);
    return new Response(
      JSON.stringify({ error: "Failed to reset profile." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 4. Update lead's status: 'paid' when payment is paid, otherwise 'lead'
  if (profile.lead_id) {
    const { data: pays } = await supabase
      .from("payments")
      .select("status")
      .eq("lead_id", profile.lead_id);

    const hasPaid = (pays || []).some((p: any) => p.status === "paid");
    const targetStatus = hasPaid ? "paid" : "lead";

    await supabase
      .from("leads")
      .update({ status: targetStatus })
      .eq("id", profile.lead_id);
  }

  // 5. Audit reset_profile (IDs and counts only)
  await supabase.from("admin_audit").insert({
    admin_email: adminRecord.email,
    action: "reset_profile",
    target_type: "profile",
    target_id: profileId,
    details: { profile_id: profileId, payment_id: profile.payment_id, lead_id: profile.lead_id },
  });

  return new Response(
    JSON.stringify({ ok: true, status: "reset" }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: delete-person (Stage 6D)
--------------------------------------------------------------------------------
*/
if (action === "delete-person") {
  const leadId = cleanString(body?.lead_id);
  if (!leadId || !UUID_REGEX.test(leadId)) {
    return new Response(
      JSON.stringify({ error: "Invalid lead ID." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (body?.confirm !== "DELETE") {
    return new Response(
      JSON.stringify({ error: "Confirmation text must be 'DELETE'." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // A profile id is the reliable key: it exists for every member, including
  // the ones with no registration lead.
  const profileIdInput = cleanString(body?.profile_id);
  if (profileIdInput && UUID_REGEX.test(profileIdInput)) {
    const result = await deleteMemberProfile(
      supabase,
      profileIdInput,
      Boolean(body?.include_paid),
      cleanString(body?.confirm_name),
      adminRecord.email
    );

    return new Response(
      JSON.stringify(
        result.ok ? { ok: true, deleted: result.deleted } : { error: result.error, deleted: result.deleted }
      ),
      { status: result.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Load lead
  const { data: lead, error: leadErr } = await supabase
    .from("leads")
    .select("id, full_name")
    .eq("id", leadId)
    .maybeSingle();

  if (leadErr || !lead) {
    return new Response(
      JSON.stringify({ error: "Person not found." }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Check paid payment
  const { data: pays } = await supabase
    .from("payments")
    .select("id, status")
    .eq("lead_id", leadId);

  const hasPaidPayment = (pays || []).some(
    (p: any) => p.status === "paid" || p.status === "needs_review"
  );

  const leadFirstName = lead.full_name?.trim().split(/\s+/)[0] || "";

  if (hasPaidPayment) {
    const includePaid = Boolean(body?.include_paid);
    const typedName = cleanString(body?.confirm_name);

    if (!includePaid || typedName.toLowerCase() !== leadFirstName.toLowerCase()) {
      return new Response(
        JSON.stringify({ error: "paid_confirmation_required" }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // Procedure:
  // (a) Collect payment IDs and profile IDs
  const { data: profs } = await supabase
    .from("profiles")
    .select("id, payment_id")
    .eq("lead_id", leadId);

  const profileIds = (profs || []).map((p: any) => p.id);
  const paymentIds = Array.from(
    new Set([
      ...(pays || []).map((p: any) => p.id),
      ...(profs || []).map((p: any) => p.payment_id).filter(Boolean),
    ])
  );

  // (b) Pre-calculate counts of cascading items for reporting
  let introsCount = 0;
  let reportsCount = 0;
  let matchPairsCount = 0;
  if (profileIds.length > 0) {
    const { count: c1 } = await supabase
      .from("introductions")
      .select("id", { count: "exact", head: true })
      .in("member_profile_id", profileIds);
    const { count: c2 } = await supabase
      .from("introductions")
      .select("id", { count: "exact", head: true })
      .in("candidate_profile_id", profileIds);
    introsCount = (c1 || 0) + (c2 || 0);

    const { count: r1 } = await supabase
      .from("introduction_reports")
      .select("id", { count: "exact", head: true })
      .in("reporter_profile_id", profileIds);
    const { data: candIntroRows } = await supabase
      .from("introductions")
      .select("id")
      .in("candidate_profile_id", profileIds);
    const candIntroIds = (candIntroRows || []).map((i: any) => i.id);
    let r2: number | null = 0;
    if (candIntroIds.length > 0) {
      const { count: rc } = await supabase
        .from("introduction_reports")
        .select("id", { count: "exact", head: true })
        .in("introduction_id", candIntroIds);
      r2 = rc;
    }
    reportsCount = (r1 || 0) + (r2 || 0);

    const { data: mpA } = await supabase
      .from("match_pairs")
      .select("id")
      .in("profile_a_id", profileIds);
    const { data: mpB } = await supabase
      .from("match_pairs")
      .select("id")
      .in("profile_b_id", profileIds);
    const allMp = Array.from(new Set([...(mpA || []).map((m: any) => m.id), ...(mpB || []).map((m: any) => m.id)]));
    matchPairsCount = allMp.length;
  }

  // (c) Remove all files in each payment-id folder of the bucket
  let photosDeleted = 0;
  for (const pid of paymentIds) {
    const storageRes = await removeStorageFolderFiles(supabase, "profile-photos", pid);
    if (!storageRes.ok) {
      return new Response(
        JSON.stringify({ error: "storage_failed" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    photosDeleted += storageRes.count;
  }

  // (d) Database deletes: profiles -> payments -> lead
  let profilesDeleted = 0;
  if (profileIds.length > 0) {
    const { error: profDelErr } = await supabase
      .from("profiles")
      .delete()
      .in("id", profileIds);

    if (profDelErr) {
      console.error("Error deleting profiles during person delete:", profDelErr);
      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "delete_person_partial",
        target_type: "lead",
        target_id: leadId,
        details: { lead_id: leadId, deleted: { profiles: 0, photos: photosDeleted, payments: 0, introductions: 0, reports: 0, match_pairs: 0 } },
      });
      return new Response(
        JSON.stringify({ error: "partial_failure", deleted: { profiles: 0, photos: photosDeleted, payments: 0, introductions: 0, reports: 0, match_pairs: 0 } }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    profilesDeleted = profileIds.length;
  }

  let paymentsDeleted = 0;
  if (paymentIds.length > 0) {
    const { error: payDelErr } = await supabase
      .from("payments")
      .delete()
      .in("id", paymentIds);

    if (payDelErr) {
      console.error("Error deleting payments during person delete:", payDelErr);
      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "delete_person_partial",
        target_type: "lead",
        target_id: leadId,
        details: { lead_id: leadId, deleted: { profiles: profilesDeleted, photos: photosDeleted, payments: 0, introductions: introsCount, reports: reportsCount, match_pairs: matchPairsCount } },
      });
      return new Response(
        JSON.stringify({ error: "partial_failure", deleted: { profiles: profilesDeleted, photos: photosDeleted, payments: 0, introductions: introsCount, reports: reportsCount, match_pairs: matchPairsCount } }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    paymentsDeleted = paymentIds.length;
  }

  // Remove the member's login (if they have one) so the email can be used again
  try {
    const { data: loginRow } = await supabase
      .from("member_accounts")
      .select("user_id")
      .eq("lead_id", leadId)
      .maybeSingle();
    if (loginRow && loginRow.user_id) {
      await supabase.auth.admin.deleteUser(loginRow.user_id);
    }
  } catch {
    // never block a delete because of the login cleanup
  }

  const { error: leadDelErr } = await supabase
    .from("leads")
    .delete()
    .eq("id", leadId);

  if (leadDelErr) {
    console.error("Error deleting lead during person delete:", leadDelErr);
    await supabase.from("admin_audit").insert({
      admin_email: adminRecord.email,
      action: "delete_person_partial",
      target_type: "lead",
      target_id: leadId,
      details: { lead_id: leadId, deleted: { profiles: profilesDeleted, photos: photosDeleted, payments: paymentsDeleted, introductions: introsCount, reports: reportsCount, match_pairs: matchPairsCount } },
    });
    return new Response(
      JSON.stringify({ error: "partial_failure", deleted: { profiles: profilesDeleted, photos: photosDeleted, payments: paymentsDeleted, introductions: introsCount, reports: reportsCount, match_pairs: matchPairsCount } }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // (e) Best-effort delete webhook_events whose payload data.reference equals deleted payment ID
  for (const pid of paymentIds) {
    try {
      await supabase
        .from("webhook_events")
        .delete()
        .filter("payload->data->>reference", "eq", pid);
    } catch {
      // Ignore failures as per prompt
    }
  }

  // (f) Audit delete_person (IDs and counts only)
  await supabase.from("admin_audit").insert({
    admin_email: adminRecord.email,
    action: "delete_person",
    target_type: "lead",
    target_id: leadId,
    details: {
      lead_id: leadId,
      counts: {
        profiles: profilesDeleted,
        photos: photosDeleted,
        payments: paymentsDeleted,
        introductions: introsCount,
        reports: reportsCount,
        match_pairs: matchPairsCount,
      },
    },
  });

  return new Response(
    JSON.stringify({
      ok: true,
      deleted: {
        profiles: profilesDeleted,
        photos: photosDeleted,
        payments: paymentsDeleted,
        introductions: introsCount,
        reports: reportsCount,
        match_pairs: matchPairsCount,
      },
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

/*
--------------------------------------------------------------------------------
ACTION: bulk-delete-people (Stage 6D)
--------------------------------------------------------------------------------
*/
if (action === "bulk-delete-people") {
  if (body?.confirm !== "DELETE") {
    return new Response(
      JSON.stringify({ error: "Confirmation text must be 'DELETE'." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // The profiles page selects profile ids. Deleting by profile works for every
  // member, including those without a lead.
  if (Array.isArray(body?.profile_ids) && body.profile_ids.length > 0) {
    const rawProfileIds = body.profile_ids;
    if (rawProfileIds.length > 50) {
      return new Response(
        JSON.stringify({ error: "profile_ids must contain at most 50 ids." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const cleaned = rawProfileIds.map((id: any) => cleanString(id));
    for (const id of cleaned) {
      if (!UUID_REGEX.test(id)) {
        return new Response(
          JSON.stringify({ error: `Invalid UUID: ${id}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const includePaidBulk = Boolean(body?.include_paid);
    const results: Array<{ lead_id: string; status: string; error?: string }> = [];
    let deletedCount = 0;
    let skippedPaidCount = 0;
    let errorCount = 0;

    for (const profileId of Array.from(new Set(cleaned))) {
      const result = await deleteMemberProfile(
        supabase,
        profileId,
        includePaidBulk,
        null,
        adminRecord.email
      );

      if (result.ok) {
        deletedCount += 1;
        results.push({ lead_id: profileId, status: "deleted" });
      } else if (result.error === "paid_confirmation_required") {
        skippedPaidCount += 1;
        results.push({ lead_id: profileId, status: "skipped_paid" });
      } else {
        errorCount += 1;
        results.push({ lead_id: profileId, status: "error", error: result.error });
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        deleted_count: deletedCount,
        skipped_paid_count: skippedPaidCount,
        error_count: errorCount,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const rawIds = body?.lead_ids;
  if (!Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > 50) {
    return new Response(
      JSON.stringify({ error: "lead_ids must be an array of 1 to 50 UUIDs." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Reject duplicates
  const cleanedIds = rawIds.map((id: any) => cleanString(id));
  const uniqueIds = Array.from(new Set(cleanedIds));
  if (uniqueIds.length !== cleanedIds.length) {
    return new Response(
      JSON.stringify({ error: "Duplicate lead IDs." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  for (const id of cleanedIds) {
    if (!UUID_REGEX.test(id)) {
      return new Response(
        JSON.stringify({ error: `Invalid UUID: ${id}` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  const includePaid = Boolean(body?.include_paid);
  const results: Array<{ lead_id: string; status: 'deleted' | 'skipped_paid' | 'not_found' | 'failed' }> = [];
  let deletedCount = 0;

  for (const rawLeadId of cleanedIds) {
    try {
      let targetLeadId = rawLeadId;

      // 1. Check if lead exists directly
      let { data: lead } = await supabase
        .from("leads")
        .select("id")
        .eq("id", targetLeadId)
        .maybeSingle();

      // If not found as lead, check if passed ID is a profile ID (for Profiles page bulk actions)
      if (!lead) {
        const { data: profLookup } = await supabase
          .from("profiles")
          .select("lead_id")
          .eq("id", targetLeadId)
          .maybeSingle();

        if (profLookup?.lead_id) {
          targetLeadId = profLookup.lead_id;
          const { data: leadRefound } = await supabase
            .from("leads")
            .select("id")
            .eq("id", targetLeadId)
            .maybeSingle();
          lead = leadRefound;
        }
      }

      if (!lead) {
        results.push({ lead_id: rawLeadId, status: "not_found" });
        continue;
      }

      // 2. Check paid payment
      const { data: pays } = await supabase
        .from("payments")
        .select("id, status")
        .eq("lead_id", targetLeadId);

      const hasPaid = (pays || []).some(
        (p: any) => p.status === "paid" || p.status === "needs_review"
      );

      if (hasPaid && !includePaid) {
        results.push({ lead_id: rawLeadId, status: "skipped_paid" });
        continue;
      }

      // 3. Collect payment and profile IDs
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, payment_id")
        .eq("lead_id", targetLeadId);

      const profileIds = (profs || []).map((p: any) => p.id);
      const paymentIds = Array.from(
        new Set([
          ...(pays || []).map((p: any) => p.id),
          ...(profs || []).map((p: any) => p.payment_id).filter(Boolean),
        ])
      );

      // 4. Remove photos from bucket
      let storageSuccess = true;
      for (const pid of paymentIds) {
        const storageRes = await removeStorageFolderFiles(supabase, "profile-photos", pid);
        if (!storageRes.ok) {
          storageSuccess = false;
          break;
        }
      }

      if (!storageSuccess) {
        results.push({ lead_id: rawLeadId, status: "failed" });
        continue;
      }

      // 5. Delete profiles -> payments -> lead
      if (profileIds.length > 0) {
        const { error: pErr } = await supabase.from("profiles").delete().in("id", profileIds);
        if (pErr) {
          results.push({ lead_id: rawLeadId, status: "failed" });
          continue;
        }
      }

      if (paymentIds.length > 0) {
        const { error: payErr } = await supabase.from("payments").delete().in("id", paymentIds);
        if (payErr) {
          results.push({ lead_id: rawLeadId, status: "failed" });
          continue;
        }
      }

      try {
        const { data: loginRow } = await supabase
          .from("member_accounts")
          .select("user_id")
          .eq("lead_id", targetLeadId)
          .maybeSingle();
        if (loginRow && loginRow.user_id) {
          await supabase.auth.admin.deleteUser(loginRow.user_id);
        }
      } catch {
        // never block a delete because of the login cleanup
      }

      const { error: lErr } = await supabase.from("leads").delete().eq("id", targetLeadId);
      if (lErr) {
        results.push({ lead_id: rawLeadId, status: "failed" });
        continue;
      }

      // Best effort cleanup of webhook_events
      for (const pid of paymentIds) {
        try {
          await supabase.from("webhook_events").delete().filter("payload->data->>reference", "eq", pid);
        } catch {
          // Ignore
        }
      }

      results.push({ lead_id: rawLeadId, status: "deleted" });
      deletedCount++;
    } catch (itemErr) {
      console.error("Error deleting item in bulk delete:", itemErr);
      results.push({ lead_id: rawLeadId, status: "failed" });
    }
  }

  // Write single audit row per call with counts
  const skippedPaidCount = results.filter((r) => r.status === "skipped_paid").length;
  const failedCount = results.filter((r) => r.status === "failed").length;
  const notFoundCount = results.filter((r) => r.status === "not_found").length;

  await supabase.from("admin_audit").insert({
    admin_email: adminRecord.email,
    action: "bulk_delete_people",
    target_type: "leads",
    target_id: null,
    details: {
      requested_count: cleanedIds.length,
      deleted_count: deletedCount,
      skipped_paid_count: skippedPaidCount,
      failed_count: failedCount,
      not_found_count: notFoundCount,
    },
  });

  return new Response(
    JSON.stringify({ results, deleted_count: deletedCount }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}


    // ---- Stage 6E: reorder plans (drag and drop in the plans editor) ----
    // Only changes sort_order. Prices, names, limits, active/featured flags and
    // updated_at are never touched.
    if (action === "reorder-plans") {
      const orderedRaw = Array.isArray(body.ordered_ids) ? body.ordered_ids : null;
      if (!orderedRaw || orderedRaw.length < 1 || orderedRaw.length > 50) {
        return new Response(
          JSON.stringify({ error: "Invalid plan order." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const orderedIds: string[] = [];
      for (const raw of orderedRaw) {
        const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
        if (!id || !UUID_REGEX.test(id) || orderedIds.includes(id)) {
          return new Response(
            JSON.stringify({ error: "Invalid plan order." }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        orderedIds.push(id);
      }

      const { data: existingPlans, error: planListErr } = await supabase
        .from("plans")
        .select("id, sort_order");

      if (planListErr || !existingPlans) {
        console.error("Error loading plans for reorder:", planListErr);
        return new Response(
          JSON.stringify({ error: "Failed to load plans." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // The new order must contain EVERY plan exactly once (otherwise the
      // screen is out of date: reload it).
      const existingIds = existingPlans.map((p: any) => String(p.id).toLowerCase());
      const sameSet =
        existingIds.length === orderedIds.length &&
        existingIds.every((id: string) => orderedIds.includes(id));
      if (!sameSet) {
        return new Response(
          JSON.stringify({ error: "plans_changed" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const oldOrder = [...existingPlans]
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((p: any) => p.id);

      for (let i = 0; i < orderedIds.length; i++) {
        const { error: sortErr } = await supabase
          .from("plans")
          .update({ sort_order: i + 1 })
          .eq("id", orderedIds[i]);
        if (sortErr) {
          console.error("Error saving plan order:", sortErr);
          return new Response(
            JSON.stringify({ error: "Failed to save the new order. Reload and check it." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "reorder_plans",
        target_type: "plan",
        target_id: null,
        details: { old_order: oldOrder, new_order: orderedIds },
      });

      return new Response(
        JSON.stringify({ ok: true, ordered_ids: orderedIds }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -----------------------------------------------------------------
    // Stage 9: broadcast messages, manual membership and password resets
    // -----------------------------------------------------------------
    if (action === "create-announcement") {
      const title = cleanString(body.title).slice(0, 120);
      const messageBody = cleanString(body.body).slice(0, 2000);

      if (title.length < 3 || messageBody.length < 3) {
        return new Response(
          JSON.stringify({ error: "Add a title and a message." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Only one message is live at a time.
      await supabase
        .from("announcements")
        .update({ is_active: false, deactivated_at: new Date().toISOString() })
        .eq("is_active", true);

      const { data: created, error: createErr } = await supabase
        .from("announcements")
        .insert({
          title,
          body: messageBody,
          is_active: true,
          created_by: adminRecord.email,
        })
        .select("id, title, body, is_active, created_at")
        .single();

      if (createErr || !created) {
        console.error("Error creating announcement:", createErr);
        return new Response(
          JSON.stringify({ error: "Failed to publish the message." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "create_announcement",
        target_type: "announcement",
        target_id: created.id,
        details: { title },
      });

      return new Response(JSON.stringify({ ok: true, announcement: created }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list-announcements") {
      const { data: rows, error: listErr } = await supabase
        .from("announcements")
        .select("id, title, body, is_active, created_by, created_at, deactivated_at")
        .order("created_at", { ascending: false })
        .limit(50);

      if (listErr) {
        console.error("Error listing announcements:", listErr);
        return new Response(
          JSON.stringify({ error: "Failed to load messages." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ ok: true, rows: rows || [] }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "deactivate-announcement") {
      const announcementId = body.id;
      if (!announcementId || typeof announcementId !== "string" || !UUID_REGEX.test(announcementId)) {
        return new Response(
          JSON.stringify({ error: "Invalid message identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: offErr } = await supabase
        .from("announcements")
        .update({ is_active: false, deactivated_at: new Date().toISOString() })
        .eq("id", announcementId);

      if (offErr) {
        console.error("Error deactivating announcement:", offErr);
        return new Response(
          JSON.stringify({ error: "Failed to take the message down." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "deactivate_announcement",
        target_type: "announcement",
        target_id: announcementId,
        details: {},
      });

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "member-access") {
      const profileId = body.profile_id;
      if (!profileId || typeof profileId !== "string" || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, user_id, full_name, status")
        .eq("id", profileId)
        .maybeSingle();

      if (!profile) {
        return new Response(JSON.stringify({ error: "Profile not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let email: string | null = null;
      if (profile.user_id) {
        const { data: authUser } = await supabase.auth.admin.getUserById(profile.user_id);
        email = authUser?.user?.email ?? null;
      }

      const { data: manual } = await supabase
        .from("manual_memberships")
        .select("id, plan_id, granted_at, expires_at, revoked_at, granted_by, note, plans ( name )")
        .eq("profile_id", profileId)
        .maybeSingle();

      const manualActive = Boolean(
        manual &&
          !manual.revoked_at &&
          (!manual.expires_at || new Date(manual.expires_at).getTime() > Date.now())
      );

      return new Response(
        JSON.stringify({
          has_account: Boolean(profile.user_id),
          email,
          manual: manual
            ? {
                plan_id: manual.plan_id,
                plan_name: (manual as any).plans?.name || null,
                granted_at: manual.granted_at,
                expires_at: manual.expires_at,
                revoked_at: manual.revoked_at,
                granted_by: manual.granted_by,
                note: manual.note,
                active: manualActive,
              }
            : null,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "grant-membership") {
      const profileId = body.profile_id;
      const planId = body.plan_id;
      if (!profileId || typeof profileId !== "string" || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (!planId || typeof planId !== "string" || !UUID_REGEX.test(planId)) {
        return new Response(
          JSON.stringify({ error: "Choose a plan first." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, user_id")
        .eq("id", profileId)
        .maybeSingle();

      if (!profile) {
        return new Response(JSON.stringify({ error: "Profile not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!profile.user_id) {
        return new Response(
          JSON.stringify({ error: "This profile has no login yet. Create an account first." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: plan } = await supabase
        .from("plans")
        .select("id, name, duration_days")
        .eq("id", planId)
        .maybeSingle();

      if (!plan) {
        return new Response(JSON.stringify({ error: "Plan not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let expiresAt: string | null = null;
      const requestedDays = Number(body.days);
      const durationDays = Number(plan.duration_days);
      const days = Number.isFinite(requestedDays) && requestedDays > 0 ? requestedDays : durationDays;
      if (Number.isFinite(days) && days > 0) {
        expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
      }

      const note = cleanString(body.note).slice(0, 500) || null;
      const nowIso = new Date().toISOString();

      const { error: grantErr } = await supabase.from("manual_memberships").upsert(
        {
          profile_id: profileId,
          plan_id: planId,
          granted_at: nowIso,
          expires_at: expiresAt,
          revoked_at: null,
          granted_by: adminRecord.email,
          note,
        },
        { onConflict: "profile_id" }
      );

      if (grantErr) {
        console.error("Error granting membership:", grantErr);
        return new Response(
          JSON.stringify({ error: "Failed to upgrade this member." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "grant_membership",
        target_type: "profile",
        target_id: profileId,
        details: { plan_id: planId, plan_name: plan.name, expires_at: expiresAt, note },
      });

      return new Response(
        JSON.stringify({
          ok: true,
          membership: { plan_name: plan.name, expires_at: expiresAt },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "revoke-membership") {
      const profileId = body.profile_id;
      if (!profileId || typeof profileId !== "string" || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: revokeErr } = await supabase
        .from("manual_memberships")
        .update({ revoked_at: new Date().toISOString() })
        .eq("profile_id", profileId);

      if (revokeErr) {
        console.error("Error revoking membership:", revokeErr);
        return new Response(
          JSON.stringify({ error: "Failed to remove the upgrade." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "revoke_membership",
        target_type: "profile",
        target_id: profileId,
        details: {},
      });

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "set-member-password") {
      const profileId = body.profile_id;
      if (!profileId || typeof profileId !== "string" || !UUID_REGEX.test(profileId)) {
        return new Response(
          JSON.stringify({ error: "Invalid profile identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, user_id, full_name")
        .eq("id", profileId)
        .maybeSingle();

      if (!profile?.user_id) {
        return new Response(
          JSON.stringify({ error: "This profile has no login yet." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const requested =
        typeof body.new_password === "string" ? body.new_password.trim() : "";
      let password = requested;
      const generated = !password;

      if (generated) {
        const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
        const bytes = new Uint8Array(10);
        crypto.getRandomValues(bytes);
        const tail = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
        const digitBytes = new Uint8Array(2);
        crypto.getRandomValues(digitBytes);
        const digits = String(1000 + ((digitBytes[0] * 256 + digitBytes[1]) % 9000));
        password = `Soul${tail}${digits}`;
      } else if (password.length < 8 || password.length > 72) {
        return new Response(
          JSON.stringify({ error: "Use a password of 8 to 72 characters." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: pwErr } = await supabase.auth.admin.updateUserById(profile.user_id, {
        password,
      });

      if (pwErr) {
        console.error("Error setting member password:", pwErr.message);
        return new Response(
          JSON.stringify({ error: "Failed to set the password." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "set_member_password",
        target_type: "profile",
        target_id: profileId,
        details: { generated, full_name: profile.full_name },
      });

      return new Response(
        JSON.stringify({ ok: true, password, generated }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION: consent-based introduction requests
    // -------------------------------------------------------------
    if (action === "list-intro-requests") {
      const { data: rows, error: rowsErr } = await supabase
        .from("interests")
        .select(
          "id,sender_profile_id,receiver_profile_id,note,status,type,created_at,responded_at,expires_at"
        )
        .eq("type", "intro_request")
        .order("created_at", { ascending: false })
        .limit(200);

      if (rowsErr) {
        console.error("Error listing intro requests:", rowsErr.message);
        return new Response(
          JSON.stringify({ error: "Could not load introduction requests." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const profileIds = Array.from(
        new Set(
          (rows || []).flatMap((row: any) => [row.sender_profile_id, row.receiver_profile_id])
        )
      ).filter(Boolean);

      const { data: profiles } = profileIds.length
        ? await supabase
            .from("profiles")
            .select(
              "id,full_name,age,gender,occupation,state_of_residence,state_of_origin,photo_paths,status,is_admin,contact_preference"
            )
            .in("id", profileIds)
        : { data: [] as any[] };

      const profileMap = new Map<string, any>(
        (profiles || []).map((profile: any) => [profile.id, profile])
      );

      const senderIds = Array.from(new Set((rows || []).map((row: any) => row.sender_profile_id)));

      const [{ data: recentInterests }, { data: openReports }] = await Promise.all([
        senderIds.length
          ? supabase
              .from("interests")
              .select("sender_profile_id,created_at")
              .in("sender_profile_id", senderIds)
              .gte("created_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
          : Promise.resolve({ data: [] as any[] }),
        senderIds.length
          ? supabase
              .from("reports")
              .select("reported_profile_id,status")
              .in("reported_profile_id", senderIds)
              .eq("status", "open")
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const sentCount = new Map<string, number>();
      for (const item of recentInterests || []) {
        sentCount.set(item.sender_profile_id, (sentCount.get(item.sender_profile_id) || 0) + 1);
      }
      const reportCount = new Map<string, number>();
      for (const item of openReports || []) {
        reportCount.set(
          item.reported_profile_id,
          (reportCount.get(item.reported_profile_id) || 0) + 1
        );
      }

      const sum = (profile: any) =>
        profile
          ? {
              id: profile.id,
              full_name: profile.full_name,
              age: profile.age,
              gender: profile.gender,
              occupation: profile.occupation,
              state_of_residence: profile.state_of_residence,
              state_of_origin: profile.state_of_origin,
              status: profile.status,
              contact_preference: profile.contact_preference,
              photo_path: (profile.photo_paths || [])[0] || null,
            }
          : null;

      const requests = (rows || []).map((row: any) => ({
        id: row.id,
        note: row.note,
        status: row.status,
        created_at: row.created_at,
        responded_at: row.responded_at,
        expires_at: row.expires_at,
        sender: sum(profileMap.get(row.sender_profile_id)),
        receiver: sum(profileMap.get(row.receiver_profile_id)),
        sender_recent_interests: sentCount.get(row.sender_profile_id) || 0,
        sender_open_reports: reportCount.get(row.sender_profile_id) || 0,
      }));

      return new Response(JSON.stringify({ requests }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "forward-intro-request") {
      const interestId = typeof body.interest_id === "string" ? body.interest_id : "";
      if (!UUID_REGEX.test(interestId)) {
        return new Response(JSON.stringify({ error: "Invalid request id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: item, error: itemErr } = await supabase
        .from("interests")
        .select("id,type,status,sender_profile_id,receiver_profile_id,receiver_id,note")
        .eq("id", interestId)
        .maybeSingle();

      if (itemErr || !item) {
        return new Response(JSON.stringify({ error: "Request not found." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (item.type !== "intro_request") {
        return new Response(JSON.stringify({ error: "Not an introduction request." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!item.receiver_id) {
        return new Response(
          JSON.stringify({ error: "This member has no account to notify yet." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: senderProfile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", item.sender_profile_id)
        .maybeSingle();

      const senderFirst = (senderProfile?.full_name || "A member").split(" ")[0];

      const { error: updateErr } = await supabase
        .from("interests")
        .update({
          status: "pending",
          responded_at: null,
          expires_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .eq("id", interestId);

      if (updateErr) {
        console.error("Error forwarding intro request:", updateErr.message);
        return new Response(JSON.stringify({ error: "Could not forward the request." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabase.from("notifications").insert({
        user_id: item.receiver_id,
        type: "intro_request_received",
        actor_profile_id: item.sender_profile_id,
        interest_id: item.id,
        title: "The MySoulmates team has an introduction for you",
        body: `${senderFirst} asked us to introduce you. Tap to view their profile.`,
        url: `/mates/${item.sender_profile_id}`,
      });

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "forward_intro_request",
        target_type: "interest",
        target_id: interestId,
        details: { sender_profile_id: item.sender_profile_id },
      });

      return new Response(JSON.stringify({ ok: true, status: "pending" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "reject-intro-request") {
      const interestId = typeof body.interest_id === "string" ? body.interest_id : "";
      if (!UUID_REGEX.test(interestId)) {
        return new Response(JSON.stringify({ error: "Invalid request id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Deliberately silent: the sender keeps seeing "Introduction requested".
      const { error: rejectErr } = await supabase
        .from("interests")
        .update({ status: "admin_rejected", responded_at: new Date().toISOString() })
        .eq("id", interestId)
        .eq("type", "intro_request");

      if (rejectErr) {
        return new Response(JSON.stringify({ error: "Could not update the request." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabase.from("admin_audit").insert({
        admin_email: adminRecord.email,
        action: "reject_intro_request",
        target_type: "interest",
        target_id: interestId,
        details: {},
      });

      return new Response(JSON.stringify({ ok: true, status: "admin_rejected" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "admin-contact") {
      const profileId = typeof body.profile_id === "string" ? body.profile_id : "";
      if (!UUID_REGEX.test(profileId)) {
        return new Response(JSON.stringify({ error: "Invalid profile id." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: privateRow } = await supabase
        .from("private_contacts")
        .select("whatsapp_number")
        .eq("profile_id", profileId)
        .maybeSingle();

      let number = privateRow?.whatsapp_number || null;
      if (!number) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("whatsapp,lead_id")
          .eq("id", profileId)
          .maybeSingle();
        number = profile?.whatsapp || null;
        if (!number && profile?.lead_id) {
          const { data: lead } = await supabase
            .from("leads")
            .select("whatsapp")
            .eq("id", profile.lead_id)
            .maybeSingle();
          number = lead?.whatsapp || null;
        }
      }

      return new Response(JSON.stringify({ whatsapp: number }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list-profile-reports") {
      const { data: rows, error: reportsErr } = await supabase
        .from("reports")
        .select("id,reason,details,status,created_at,reporter_profile_id,reported_profile_id")
        .order("created_at", { ascending: false })
        .limit(200);

      if (reportsErr) {
        return new Response(JSON.stringify({ error: "Could not load reports." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const ids = Array.from(
        new Set(
          (rows || []).flatMap((row: any) => [row.reporter_profile_id, row.reported_profile_id])
        )
      ).filter(Boolean);
      const { data: profiles } = ids.length
        ? await supabase
            .from("profiles")
            .select("id,full_name,age,occupation,state_of_residence,photo_paths,status")
            .in("id", ids)
        : { data: [] as any[] };
      const map = new Map<string, any>((profiles || []).map((p: any) => [p.id, p]));

      const brief = (profile: any) =>
        profile
          ? {
              id: profile.id,
              full_name: profile.full_name,
              age: profile.age,
              occupation: profile.occupation,
              state_of_residence: profile.state_of_residence,
              status: profile.status,
              photo_path: (profile.photo_paths || [])[0] || null,
            }
          : null;

      return new Response(
        JSON.stringify({
          reports: (rows || []).map((row: any) => ({
            id: row.id,
            reason: row.reason,
            details: row.details,
            status: row.status,
            created_at: row.created_at,
            reporter: brief(map.get(row.reporter_profile_id)),
            reported: brief(map.get(row.reported_profile_id)),
          })),
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "resolve-profile-report") {
      const reportId = typeof body.report_id === "string" ? body.report_id : "";
      const nextStatus = typeof body.status === "string" ? body.status : "dismissed";
      if (!UUID_REGEX.test(reportId) || !["reviewing", "dismissed", "actioned"].includes(nextStatus)) {
        return new Response(JSON.stringify({ error: "Invalid report update." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error: resolveErr } = await supabase
        .from("reports")
        .update({ status: nextStatus })
        .eq("id", reportId);

      if (resolveErr) {
        return new Response(JSON.stringify({ error: "Could not update the report." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({ error: "unknown_action" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("Unexpected error in admin-api:", err?.message || err);
    return new Response(
      JSON.stringify({ error: "Internal server error." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});