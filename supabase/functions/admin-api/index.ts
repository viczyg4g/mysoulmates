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
      const allProfileIds = new Set<string>([...reporterIds, ...Array.from(candidateIds)]);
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
