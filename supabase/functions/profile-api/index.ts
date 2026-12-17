import { createClient } from "npm:@supabase/supabase-js@2";

const SHOW_FULL_NAME = true;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno",
  "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT Abuja", "Gombe",
  "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos",
  "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto",
  "Taraba", "Yobe", "Zamfara"
];

const ALLOWED_GENOTYPES = ["AA", "AS", "SS", "AC", "SC", "Not sure yet"];
const ALLOWED_RELIGIONS = ["Christian", "Muslim", "Other"];
const ALLOWED_EDUCATIONS = ["Secondary", "OND-NCE", "HND-Bachelor's", "Master's", "Doctorate"];
const ALLOWED_LOCATION_PREFS = ["anywhere in Nigeria", "same state", "abroad is fine"];
const ALLOWED_REPORT_REASONS = [
  "fake_profile",
  "inappropriate",
  "already_married",
  "asked_for_money",
  "other"
];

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
  // Strip control characters except standard line breaks and tabs
  return val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
}

/**
 * Membership-active rule helper:
 * Payment status 'paid' and (plan.duration_days is null or now < payment.paid_at + duration_days days).
 */
async function checkMembershipActive(supabase: any, payment: any): Promise<boolean> {
  if (!payment || payment.status !== "paid") {
    return false;
  }

  if (!payment.plan_id) {
    return true;
  }

  const { data: plan } = await supabase
    .from("plans")
    .select("duration_days")
    .eq("id", payment.plan_id)
    .maybeSingle();

  if (!plan || plan.duration_days === null || typeof plan.duration_days === "undefined") {
    return true;
  }

  const durationDays = Number(plan.duration_days);
  if (isNaN(durationDays) || durationDays <= 0) {
    return true;
  }

  const startsAt = payment.paid_at
    ? new Date(payment.paid_at).getTime()
    : new Date(payment.created_at || Date.now()).getTime();

  const expiresAt = startsAt + durationDays * 24 * 60 * 60 * 1000;
  return Date.now() < expiresAt;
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

    const { action, token } = body || {};

    // Common security validation on token
    if (!token || typeof token !== "string" || token.trim().length === 0 || token.length > 256) {
      return new Response(
        JSON.stringify({ error: "invalid_token" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = getSupabaseAdmin();

    // Look up payment by token where status = 'paid'
    const { data: payment, error: payErr } = await supabase
      .from("payments")
      .select("id, lead_id, plan_id, plan_name, amount_ngn, status, paid_at, created_at")
      .eq("access_token", token.trim())
      .eq("status", "paid")
      .maybeSingle();

    if (payErr) {
      console.error("Database error looking up payment:", payErr);
      return new Response(
        JSON.stringify({ error: "Database error." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!payment) {
      return new Response(
        JSON.stringify({ error: "invalid_token" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 1: "status"
    // -------------------------------------------------------------
    if (action === "status") {
      // Check if profile exists and get its status
      const { data: profile } = await supabase
        .from("profiles")
        .select("id, status")
        .eq("payment_id", payment.id)
        .maybeSingle();

      const membershipActive = await checkMembershipActive(supabase, payment);

      let genderHint: "woman" | "man" | null = null;
      let firstName = "Member";

      if (payment.lead_id) {
        const { data: lead } = await supabase
          .from("leads")
          .select("full_name, seeking_gender")
          .eq("id", payment.lead_id)
          .maybeSingle();

        if (lead) {
          if (lead.seeking_gender === "husband") {
            genderHint = "woman";
          } else if (lead.seeking_gender === "wife") {
            genderHint = "man";
          }

          if (lead.full_name) {
            const parts = lead.full_name.trim().split(/\s+/);
            if (parts[0]) {
              firstName = parts[0];
            }
          }
        }
      }

      return new Response(
        JSON.stringify({
          valid: true,
          first_name: firstName,
          plan_name: payment.plan_name || "Matchmaking Membership",
          gender_hint: genderHint,
          profile_submitted: !!profile,
          profile_status: profile ? profile.status : null,
          membership_active: membershipActive,
          // The confirmation page fires the Purchase pixel once per payment.
          amount_paid: Number(payment.amount_ngn || 0),
          paid_at: payment.paid_at || null,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 2: "upload-urls"
    // -------------------------------------------------------------
    if (action === "upload-urls") {
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .eq("payment_id", payment.id)
        .maybeSingle();

      if (existingProfile) {
        return new Response(
          JSON.stringify({ error: "already_submitted" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const count = Number(body.count);
      if (!Number.isInteger(count) || count < 1 || count > 3) {
        return new Response(
          JSON.stringify({ error: "Upload count must be an integer between 1 and 3." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: existingFiles, error: listErr } = await supabase.storage
        .from("profile-photos")
        .list(payment.id);

      if (listErr) {
        console.error("Storage list error:", listErr);
      } else if (existingFiles && existingFiles.length >= 8) {
        return new Response(
          JSON.stringify({ error: "upload_limit_exceeded" }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const uploads: { path: string; token: string }[] = [];

      for (let i = 0; i < count; i++) {
        const filePath = `${payment.id}/${crypto.randomUUID()}`;
        const { data: uploadData, error: uploadErr } = await supabase.storage
          .from("profile-photos")
          .createSignedUploadUrl(filePath);

        if (uploadErr || !uploadData || !uploadData.token) {
          console.error("Failed to create signed upload URL:", uploadErr);
          return new Response(
            JSON.stringify({ error: "Failed to generate photo upload credentials." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        uploads.push({
          path: filePath,
          token: uploadData.token,
        });
      }

      return new Response(
        JSON.stringify({ uploads }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 3: "submit"
    // -------------------------------------------------------------
    if (action === "submit") {
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .eq("payment_id", payment.id)
        .maybeSingle();

      if (existingProfile) {
        return new Response(
          JSON.stringify({ error: "already_submitted" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const p = body.profile || {};
      const photoPaths = Array.isArray(body.photo_paths) ? body.photo_paths : [];
      const fields: Record<string, string> = {};

      const fullName = cleanString(p.full_name);
      if (fullName.length < 2 || fullName.length > 100) {
        fields.full_name = "Full name must be between 2 and 100 characters.";
      }

      const age = Number(p.age);
      if (!Number.isInteger(age) || age < 21 || age > 70) {
        fields.age = "Age must be an integer between 21 and 70.";
      }

      const gender = cleanString(p.gender);
      if (gender !== "woman" && gender !== "man") {
        fields.gender = "Please select 'woman' or 'man'.";
      }

      const stateOfOrigin = cleanString(p.state_of_origin);
      if (!NIGERIAN_STATES.includes(stateOfOrigin)) {
        fields.state_of_origin = "State of origin must be one of Nigeria's 36 states or FCT Abuja.";
      }

      const stateOfResidence = cleanString(p.state_of_residence);
      const isOutsideNigeria = stateOfResidence === "Outside Nigeria";
      if (!isOutsideNigeria && !NIGERIAN_STATES.includes(stateOfResidence)) {
        fields.state_of_residence = "State of residence must be a Nigerian state, FCT Abuja, or 'Outside Nigeria'.";
      }

      let countryOfResidence = "Nigeria";
      if (isOutsideNigeria) {
        const country = cleanString(p.country_of_residence);
        if (country.length < 2 || country.length > 100) {
          fields.country_of_residence = "Please specify your country of residence (2-100 characters).";
        } else {
          countryOfResidence = country;
        }
      }

      const genotype = cleanString(p.genotype);
      if (!ALLOWED_GENOTYPES.includes(genotype)) {
        fields.genotype = "Please select a valid genotype option.";
      }

      const religion = cleanString(p.religion);
      if (!ALLOWED_RELIGIONS.includes(religion)) {
        fields.religion = "Please select your religion.";
      }

      const denomination = cleanString(p.denomination);
      if (denomination.length > 60) {
        fields.denomination = "Denomination cannot exceed 60 characters.";
      }

      const education = cleanString(p.education);
      if (!ALLOWED_EDUCATIONS.includes(education)) {
        fields.education = "Please select your highest level of education.";
      }

      const occupation = cleanString(p.occupation);
      if (occupation.length < 2 || occupation.length > 100) {
        fields.occupation = "Occupation must be between 2 and 100 characters.";
      }

      const bio = cleanString(p.bio);
      if (bio.length < 50 || bio.length > 600) {
        fields.bio = "Bio must be between 50 and 600 characters.";
      }

      const pref = p.partner_preferences || {};
      const ageMin = Number(pref.age_min);
      const ageMax = Number(pref.age_max);

      if (!Number.isInteger(ageMin) || ageMin < 21 || ageMin > 70) {
        fields.partner_age_min = "Minimum preferred age must be between 21 and 70.";
      }
      if (!Number.isInteger(ageMax) || ageMax < 21 || ageMax > 70) {
        fields.partner_age_max = "Maximum preferred age must be between 21 and 70.";
      }
      if (Number.isInteger(ageMin) && Number.isInteger(ageMax) && ageMin > ageMax) {
        fields.partner_age_range = "Minimum age cannot be greater than maximum age.";
      }

      const religionPref = cleanString(pref.religion_pref);
      if (religionPref !== "same" && religionPref !== "any") {
        fields.partner_religion_pref = "Please specify religion preference ('same' or 'any').";
      }

      if (typeof pref.genotype_compatibility_required !== "boolean") {
        fields.partner_genotype = "Please select genotype compatibility requirement.";
      }

      const locationPref = cleanString(pref.location_pref);
      if (!ALLOWED_LOCATION_PREFS.includes(locationPref)) {
        fields.partner_location_pref = "Please select a valid location preference.";
      }

      const partnerNotes = cleanString(pref.notes);
      if (partnerNotes.length > 300) {
        fields.partner_notes = "Additional partner notes cannot exceed 300 characters.";
      }

      if (p.consent_truthful !== true) {
        fields.consent_truthful = "You must confirm that your provided details are true.";
      }
      if (p.consent_sharing !== true) {
        fields.consent_sharing = "You must consent to confidential matchmaking review.";
      }

      if (!Array.isArray(photoPaths) || photoPaths.length < 1 || photoPaths.length > 3) {
        fields.photo_paths = "Please provide 1 to 3 photos.";
      } else {
        for (const pp of photoPaths) {
          if (typeof pp !== "string" || !pp.startsWith(`${payment.id}/`) || pp.includes("..")) {
            fields.photo_paths = "Invalid photo path format.";
            break;
          }
        }

        if (!fields.photo_paths) {
          const { data: bucketFiles, error: listFilesErr } = await supabase.storage
            .from("profile-photos")
            .list(payment.id);

          if (listFilesErr || !bucketFiles) {
            console.error("Failed to inspect photo bucket folder:", listFilesErr);
            fields.photo_paths = "Unable to verify photo uploads.";
          } else {
            const existingFileNames = new Set(bucketFiles.map((f: any) => f.name));
            for (const pp of photoPaths) {
              const fileName = pp.substring(payment.id.length + 1);
              if (!existingFileNames.has(fileName)) {
                fields.photo_paths = "One or more uploaded photo files could not be confirmed in storage.";
                break;
              }
            }
          }
        }
      }

      if (Object.keys(fields).length > 0) {
        return new Response(
          JSON.stringify({ error: "validation", fields }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const partnerPreferencesData = {
        age_min: ageMin,
        age_max: ageMax,
        religion_pref: religionPref,
        genotype_compatibility_required: Boolean(pref.genotype_compatibility_required),
        location_pref: locationPref,
        notes: partnerNotes || null,
      };

      const profileRecord = {
        payment_id: payment.id,
        lead_id: payment.lead_id,
        full_name: fullName,
        gender,
        age,
        state_of_origin: stateOfOrigin,
        state_of_residence: stateOfResidence,
        country_of_residence: countryOfResidence,
        genotype,
        religion,
        denomination: denomination || null,
        education,
        occupation,
        bio,
        partner_preferences: partnerPreferencesData,
        photo_paths: photoPaths,
        consent_truthful: true,
        consent_sharing: true,
        status: "submitted",
        submitted_at: new Date().toISOString(),
      };

      const { error: insertErr } = await supabase.from("profiles").insert(profileRecord);

      if (insertErr) {
        console.error("Profile insert error:", insertErr);
        if (insertErr.code === "23505") {
          return new Response(
            JSON.stringify({ error: "already_submitted" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({ error: "An unexpected error occurred while saving your profile." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (payment.lead_id) {
        await supabase
          .from("leads")
          .update({ status: "profile_submitted" })
          .eq("id", payment.lead_id);
      }

      return new Response(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 4: "my-matches" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "my-matches") {
      const { data: memberProfile, error: profErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("payment_id", payment.id)
        .maybeSingle();

      if (profErr) {
        console.error("Error looking up member profile:", profErr);
        return new Response(
          JSON.stringify({ error: "Database error." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!memberProfile) {
        return new Response(
          JSON.stringify({ state: "no_profile" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (memberProfile.status === "submitted") {
        return new Response(
          JSON.stringify({ state: "pending_review" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (memberProfile.status === "needs_changes") {
        return new Response(
          JSON.stringify({ state: "needs_changes" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (memberProfile.status === "rejected") {
        return new Response(
          JSON.stringify({ state: "rejected" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const membershipActive = await checkMembershipActive(supabase, payment);
      if (!membershipActive) {
        return new Response(
          JSON.stringify({ state: "expired" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Member profile is approved and membership is active.
      // Load introductions where member_profile_id = this profile and status in ('shown','interested','declined')
      const { data: introsData, error: introsErr } = await supabase
        .from("introductions")
        .select("id, candidate_profile_id, status, desk_status, shown_at, seen_at")
        .eq("member_profile_id", memberProfile.id)
        .in("status", ["shown", "interested", "declined"])
        .order("shown_at", { ascending: false });

      if (introsErr) {
        console.error("Error fetching introductions:", introsErr);
        return new Response(
          JSON.stringify({ error: "Failed to load matches." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const intros = introsData || [];
      const candIds = Array.from(new Set(intros.map((i: any) => i.candidate_profile_id).filter(Boolean)));

      const candMap = new Map<string, any>();
      const allPhotoPaths: string[] = [];

      if (candIds.length > 0) {
        // Only load candidate profiles that still have status 'approved'
        const { data: approvedCandidates } = await supabase
          .from("profiles")
          .select("id, full_name, age, state_of_residence, country_of_residence, religion, denomination, education, occupation, genotype, bio, photo_paths, status")
          .in("id", candIds)
          .eq("status", "approved");

        if (approvedCandidates) {
          for (const cand of approvedCandidates) {
            candMap.set(cand.id, cand);
            const paths = Array.isArray(cand.photo_paths) ? cand.photo_paths.slice(0, 3) : [];
            for (const p of paths) {
              if (p) allPhotoPaths.push(p);
            }
          }
        }
      }

      // Create signed URLs for photos in ONE batch call (valid 300 seconds)
      const photoUrlMap = new Map<string, string>();
      if (allPhotoPaths.length > 0) {
        const { data: signedUrlsData, error: signErr } = await supabase.storage
          .from("profile-photos")
          .createSignedUrls(allPhotoPaths, 300);

        if (signErr) {
          console.error("Error signing candidate photos:", signErr);
        } else if (signedUrlsData) {
          for (const item of signedUrlsData) {
            if (item.path && item.signedUrl) {
              photoUrlMap.set(item.path, item.signedUrl);
            }
          }
        }
      }

      const items: any[] = [];
      const unseenIntroIds: string[] = [];

      for (const intro of intros) {
        const cand = candMap.get(intro.candidate_profile_id);
        if (!cand) {
          // Candidate profile is no longer approved or not found; skip
          continue;
        }

        if (!intro.seen_at) {
          unseenIntroIds.push(intro.id);
        }

        const candidateName = SHOW_FULL_NAME
          ? cand.full_name
          : cand.full_name.trim().split(/\s+/)[0];

        const candPhotoPaths = Array.isArray(cand.photo_paths) ? cand.photo_paths.slice(0, 3) : [];
        const photoUrls = candPhotoPaths
          .map((p: string) => photoUrlMap.get(p))
          .filter(Boolean);

        items.push({
          id: intro.id,
          status: intro.status,
          desk_locked: (intro.desk_status || "pending") !== "pending",
          shown_at: intro.shown_at,
          candidate: {
            full_name: candidateName,
            age: cand.age,
            state_of_residence: cand.state_of_residence,
            country_of_residence: cand.country_of_residence || "Nigeria",
            religion: cand.religion,
            denomination: cand.denomination || null,
            education: cand.education,
            occupation: cand.occupation,
            genotype: cand.genotype,
            bio: cand.bio,
            photo_urls: photoUrls,
          },
        });
      }

      // Batch update seen_at = now for returned items whose seen_at is null
      if (unseenIntroIds.length > 0) {
        const nowIso = new Date().toISOString();
        await supabase
          .from("introductions")
          .update({ seen_at: nowIso })
          .in("id", unseenIntroIds);
      }

      const memberFirstName = memberProfile.full_name
        ? memberProfile.full_name.trim().split(/\s+/)[0]
        : "Member";

      return new Response(
        JSON.stringify({
          state: "ok",
          first_name: memberFirstName,
          items,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 5: "respond" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "respond") {
      const introductionId = cleanString(body.introduction_id);
      const responseValue = cleanString(body.response);

      if (!introductionId || !UUID_REGEX.test(introductionId)) {
        return new Response(
          JSON.stringify({ error: "Invalid introduction identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (responseValue !== "interested" && responseValue !== "declined") {
        return new Response(
          JSON.stringify({ error: "Response must be 'interested' or 'declined'." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Find member profile
      const { data: memberProfile } = await supabase
        .from("profiles")
        .select("id, status")
        .eq("payment_id", payment.id)
        .maybeSingle();

      if (!memberProfile) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Load introduction
      const { data: intro, error: introErr } = await supabase
        .from("introductions")
        .select("id, member_profile_id, status, desk_status")
        .eq("id", introductionId)
        .maybeSingle();

      if (introErr || !intro || intro.member_profile_id !== memberProfile.id) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // If status is withdrawn
      if (intro.status === "withdrawn") {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Check membership active
      const membershipActive = await checkMembershipActive(supabase, payment);
      if (!membershipActive) {
        return new Response(
          JSON.stringify({ error: "expired" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Profile must be approved
      if (memberProfile.status !== "approved") {
        return new Response(
          JSON.stringify({ error: "not_approved" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // If desk_status <> 'pending' return 409 locked
      if ((intro.desk_status || "pending") !== "pending") {
        return new Response(
          JSON.stringify({ error: "locked" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Update status and responded_at = now
      const nowIso = new Date().toISOString();
      const { error: updateErr } = await supabase
        .from("introductions")
        .update({
          status: responseValue,
          responded_at: nowIso,
        })
        .eq("id", intro.id);

      if (updateErr) {
        console.error("Error updating introduction response:", updateErr);
        return new Response(
          JSON.stringify({ error: "Failed to record response." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ ok: true, status: responseValue }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------
    // ACTION 6: "report" (STAGE 8B)
    // -------------------------------------------------------------
    if (action === "report") {
      const introductionId = cleanString(body.introduction_id);
      const reason = cleanString(body.reason);
      const details = cleanString(body.details).slice(0, 500);

      if (!introductionId || !UUID_REGEX.test(introductionId)) {
        return new Response(
          JSON.stringify({ error: "Invalid introduction identifier." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!ALLOWED_REPORT_REASONS.includes(reason)) {
        return new Response(
          JSON.stringify({ error: "Invalid report reason." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Find member profile
      const { data: memberProfile } = await supabase
        .from("profiles")
        .select("id, status")
        .eq("payment_id", payment.id)
        .maybeSingle();

      if (!memberProfile) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Verify introduction ownership
      const { data: intro, error: introErr } = await supabase
        .from("introductions")
        .select("id, member_profile_id")
        .eq("id", introductionId)
        .maybeSingle();

      if (introErr || !intro || intro.member_profile_id !== memberProfile.id) {
        return new Response(
          JSON.stringify({ error: "not_found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Insert report
      const { error: insertErr } = await supabase
        .from("introduction_reports")
        .insert({
          introduction_id: intro.id,
          reporter_profile_id: memberProfile.id,
          reason,
          details: details || null,
          status: "open",
        });

      if (insertErr) {
        if (insertErr.code === "23505") {
          return new Response(
            JSON.stringify({ error: "already_reported" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        console.error("Error inserting report:", insertErr);
        return new Response(
          JSON.stringify({ error: "Failed to submit report." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: "Unknown action." }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("Unexpected error in profile-api:", err?.message || err);
    return new Response(
      JSON.stringify({ error: "Internal server error." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
