/**
 * STAGE 6C & 6D ADDITIONS FOR admin-api
 *
 * This file contains:
 * 1. Top-level constants and helper functions
 * 2. New action blocks for:
 *    - "list-plans" (Stage 6C)
 *    - "update-plan" (Stage 6C)
 *    - "create-plan" (Stage 6C)
 *    - "list-payments" (Stage 6C)
 *    - "payments-summary" (Stage 6C)
 *    - "delete-preview" (Stage 6D)
 *    - "reset-profile" (Stage 6D)
 *    - "delete-person" (Stage 6D)
 *    - "bulk-delete-people" (Stage 6D)
 *
 * Paste helper functions near the top of admin-api/index.ts,
 * and paste the action blocks directly before the final:
 *   return new Response(JSON.stringify({ error: "unknown_action" }), ...);
 */

// =============================================================================
// PART 1: TOP-LEVEL CONSTANTS AND HELPERS (paste with other top-level helpers)
// =============================================================================

export const MIN_PRICE_NGN = 1000;
export const MAX_PRICE_NGN = 1000000;

export function sanitizeMemberSearch(val: unknown): string {
  if (typeof val !== "string") return "";
  return val.replace(/[^a-zA-Z0-9\s'-]/g, "").trim().slice(0, 50);
}

export function validatePriceNgn(price: unknown): number | null {
  if (typeof price !== "number" || isNaN(price) || !isFinite(price)) {
    return null;
  }
  if (price < MIN_PRICE_NGN || price > MAX_PRICE_NGN) {
    return null;
  }
  // At most 2 decimal places
  if (Math.round(price * 100) !== price * 100) {
    return null;
  }
  return price;
}

export function validateFeaturesList(features: unknown): string[] | null {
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
 * Removes all files in a storage folder in batches of 100.
 * Returns { ok: true, count } on success or { ok: false, count } on failure.
 */
export async function removeStorageFolderFiles(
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

// =============================================================================
// PART 2: ACTION BLOCKS (paste before the final "unknown_action" return)
// =============================================================================

/*
--------------------------------------------------------------------------------
ACTION: list-plans (Stage 6C)
--------------------------------------------------------------------------------
*/
if (action === "list-plans") {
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
ACTION: update-plan (Stage 6C)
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

  const storedUpdatedTime = new Date(existingPlan.updated_at).getTime();
  const expectedUpdatedTime = new Date(expectedUpdatedAt).getTime();
  if (Math.abs(storedUpdatedTime - expectedUpdatedTime) > 1000) {
    return new Response(
      JSON.stringify({ error: "stale" }),
      { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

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
ACTION: create-plan (Stage 6C)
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
    is_active: false,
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
ACTION: list-payments (Stage 6C)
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

  let periodStartIso: string | null = null;
  if (filterPeriod === "today") {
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
ACTION: payments-summary (Stage 6C)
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

// =============================================================================
// STAGE 6D ACTIONS: DELETE TOOLS
// =============================================================================

/*
--------------------------------------------------------------------------------
ACTION: delete-preview (Stage 6D)
--------------------------------------------------------------------------------
*/
if (action === "delete-preview") {
  let targetLeadId = cleanString(body?.lead_id);
  if (!targetLeadId || !UUID_REGEX.test(targetLeadId)) {
    return new Response(
      JSON.stringify({ error: "Invalid lead ID." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Load lead
  let { data: lead, error: leadErr } = await supabase
    .from("leads")
    .select("id, full_name")
    .eq("id", targetLeadId)
    .maybeSingle();

  // If not found directly, check if targetLeadId is actually a profile_id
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
        .select("id, full_name")
        .eq("id", targetLeadId)
        .maybeSingle();
      lead = leadRefound;
    }
  }

  if (!lead) {
    return new Response(
      JSON.stringify({ error: "Person not found." }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const firstName = lead.full_name?.trim().split(/\s+/)[0] || "Member";

  // 1. Profiles
  const { data: profs } = await supabase
    .from("profiles")
    .select("id, payment_id")
    .eq("lead_id", targetLeadId);

  const profilesCount = profs?.length || 0;
  const profileIds = (profs || []).map((p: any) => p.id);

  // 2. Payments
  const { data: pays } = await supabase
    .from("payments")
    .select("id, status")
    .eq("lead_id", targetLeadId);

  const paymentsCount = pays?.length || 0;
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
  let photosCount = 0;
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
      .in("profile_id", profileIds);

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

    const { count: r2 } = await supabase
      .from("introduction_reports")
      .select("id", { count: "exact", head: true })
      .in("reported_profile_id", profileIds);

    reportsCount = (r1 || 0) + (r2 || 0);
  }

  // 6. Match Pairs & in_released_pair
  let matchPairsCount = 0;
  let inReleasedPair = false;
  if (profileIds.length > 0) {
    const { data: mpA } = await supabase
      .from("match_pairs")
      .select("id, status")
      .in("a_profile_id", profileIds);

    const { data: mpB } = await supabase
      .from("match_pairs")
      .select("id, status")
      .in("b_profile_id", profileIds);

    const allMp = Array.from(
      new Map([...(mpA || []), ...(mpB || [])].map((m: any) => [m.id, m])).values()
    );

    matchPairsCount = allMp.length;
    inReleasedPair = allMp.some((m: any) => m.status !== "ready");
  }

  // 7. Followups
  const { count: fCount } = await supabase
    .from("lead_followups")
    .select("id", { count: "exact", head: true })
    .eq("lead_id", targetLeadId);

  const followupsCount = fCount || 0;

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
      .in("profile_id", profileIds);
    const { count: c2 } = await supabase
      .from("introductions")
      .select("id", { count: "exact", head: true })
      .in("candidate_profile_id", profileIds);
    introsCount = (c1 || 0) + (c2 || 0);

    const { count: r1 } = await supabase
      .from("introduction_reports")
      .select("id", { count: "exact", head: true })
      .in("reporter_profile_id", profileIds);
    const { count: r2 } = await supabase
      .from("introduction_reports")
      .select("id", { count: "exact", head: true })
      .in("reported_profile_id", profileIds);
    reportsCount = (r1 || 0) + (r2 || 0);

    const { data: mpA } = await supabase
      .from("match_pairs")
      .select("id")
      .in("a_profile_id", profileIds);
    const { data: mpB } = await supabase
      .from("match_pairs")
      .select("id")
      .in("b_profile_id", profileIds);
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
