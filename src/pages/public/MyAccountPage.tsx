import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Briefcase,
  Camera,
  Check,
  ChevronRight,
  Dna,
  GraduationCap,
  HeartHandshake,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Sparkles,
  Bell,
  Trash2,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { VerifiedBadgeSheet } from '../../components/member/VerifiedBadgeSheet';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { BackButton } from '../../components/BackButton';
import { clearMemberCaches, useMemberIdentity } from '../../hooks/useMemberData';
import { useBadgeStatus, useBadgeName } from '../../hooks/useBadge';
import { supabaseMember } from '../../lib/supabaseMember';
import {
  fetchMembershipStatus,
  fetchMyProfile,
  invalidateProfileCache,
  signedPhotoUrl,
  updateMyProfile,
  uploadMemberPhoto,
  deleteMemberPhoto,
  type MemberProfile,
} from '../../services/memberProfile';
import { IntentionPicker } from '../../components/member/IntentionPicker';
import { setMyIntention, useIntentionOptions } from '../../services/intentions';
import {
  EDUCATION_OPTIONS,
  GENOTYPE_OPTIONS,
  NIGERIAN_STATES,
  RELIGION_OPTIONS,
} from '../../constants/profileOptions';
import { validateAndNormalizeNigerianPhone } from '../../utils/phone';
import { deleteMemberAccount } from '../../services/memberAccount';
import { fetchPlans } from '../../services/plans';
import { ContactPreferenceCards } from '../../components/member/ContactPreferenceCards';
import {
  updateContactPreference,
  type ContactPreference,
} from '../../services/interests';
import {
  disablePush,
  enablePush,
  pushPermission,
  pushSupported,
  setSoundPreference,
} from '../../services/notifications';

interface FormState {
  full_name: string;
  gender: 'woman' | 'man';
  age: string;
  state_of_origin: string;
  state_of_residence: string;
  country_of_residence: string;
  genotype: string;
  religion: string;
  denomination: string;
  education: string;
  occupation: string;
  bio: string;
  whatsapp: string;
}

const inputClass =
  'h-12 w-full rounded-md border border-hairline-strong bg-raised px-4 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none';
const labelClass = 'mb-2 block text-[0.75rem] font-semibold text-ink';

function formFromProfile(profile: MemberProfile): FormState {
  return {
    full_name: profile.full_name ?? '',
    gender: profile.gender === 'man' ? 'man' : 'woman',
    age: profile.age ? String(profile.age) : '',
    state_of_origin: profile.state_of_origin ?? '',
    state_of_residence: profile.state_of_residence ?? '',
    country_of_residence: profile.country_of_residence ?? 'Nigeria',
    genotype: profile.genotype ?? '',
    religion: profile.religion ?? '',
    denomination: profile.denomination ?? '',
    education: profile.education ?? '',
    occupation: profile.occupation ?? '',
    bio: profile.bio ?? '',
    whatsapp: profile.whatsapp ?? '',
  };
}

function DetailRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string | null;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-1 text-ink-faint">{icon}</span>
      <div className="min-w-0">
        <p className="text-[0.75rem] uppercase tracking-[0.08em] text-ink-faint">{label}</p>
        <p className="text-[0.875rem] leading-snug text-ink">{value || '—'}</p>
      </div>
    </div>
  );
}

interface BadgeBoxProps {
  status: any;
  badgeName: string;
  plans: any[];
  onRenew: () => void;
}

const BadgeBox: React.FC<BadgeBoxProps> = ({ status, badgeName, plans, onRenew }) => {
  const hasBadge = !!status?.has_badge;
  const daysLeft = status?.days_left ?? null;
  const totalDays = status?.total_days ?? null;
  const planName = status?.plan_name ?? null;
  const endsAt = status?.ends_at ?? null;
  const startsAt = status?.starts_at ?? null;
  const hasPaidPlan = !!status?.has_paid_plan;
  const name = status?.badge_name || badgeName || 'Badge';
  const color = status?.badge_color || '#3B82F6';
  const check = status?.badge_check_color || '#FFFFFF';
  const gradient = color.startsWith('linear-gradient');
  const tint = gradient ? '#F5B5441a' : `${color}14`;
  const line = gradient ? '#F5B54455' : `${color}55`;

  const endingSoon =
    hasBadge &&
    daysLeft != null &&
    (totalDays != null && totalDays <= 3 ? daysLeft <= 1 : daysLeft <= 2);

  const price = planName ? (plans.find((p: any) => p.name === planName)?.price_ngn ?? null) : null;

  let pct = 100;
  if (hasBadge) {
    if (startsAt && endsAt) {
      const s = new Date(startsAt).getTime();
      const e = new Date(endsAt).getTime();
      const now = Date.now();
      if (e > s) pct = Math.min(100, Math.max(0, ((now - s) / (e - s)) * 100));
    } else if (totalDays && daysLeft != null) {
      pct = Math.min(100, Math.max(0, ((totalDays - daysLeft) / totalDays) * 100));
    }
  }

  const endsDateStr = endsAt
    ? new Date(endsAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  if (!hasBadge) {
    return (
      <div className="mt-3 rounded-md border border-hairline bg-sunken px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink-faint/20">
            <BadgeCheck size={14} color="#9CA3AF" checkColor="#FFFFFF" glow={false} />
          </span>
          <p className="text-[0.75rem] font-semibold text-ink">
            {hasPaidPlan ? 'Badge ended' : 'Get a badge with any plan'}
          </p>
        </div>
        <button type="button" onClick={onRenew} className="btn-secondary mt-2 w-full !min-h-[36px] text-[0.75rem]">
          See plans
        </button>
      </div>
    );
  }

  if (endingSoon) {
    return (
      <div className="mt-3 rounded-md border border-gold-line bg-gold-soft px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-[0.75rem] font-semibold text-ink">
            <BadgeCheck size={14} color={color} checkColor={check} />
            {name}
          </p>
          <p className="text-[0.75rem] font-semibold text-gold">
            {daysLeft === 0 ? 'Ends today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}
          </p>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gold/20">
          <div className="h-full rounded-full bg-gold" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-[0.75rem] text-ink-soft">
          Your badge and {planName || 'plan'} end {daysLeft === 0 ? 'today' : endsDateStr || `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}. Renew to keep your badge and connections.
        </p>
        <button type="button" onClick={onRenew} className="btn-primary mt-2 w-full !min-h-[36px] text-[0.75rem]">
          Renew {planName ? `${planName}` : 'plan'}
          {price != null ? ` · ₦${price.toLocaleString()}` : ''}
        </button>
      </div>
    );
  }

  return (
    <div
      className="mt-3 rounded-md px-4 py-3"
      style={{ backgroundColor: tint, border: `1px solid ${line}` }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[0.75rem] font-semibold text-ink">
          <BadgeCheck size={15} color={color} checkColor={check} />
          {name}
        </p>
        {daysLeft != null && (
          <p className="text-[0.75rem] font-semibold" style={{ color: gradient ? '#B45309' : color }}>
            {daysLeft} day{daysLeft === 1 ? '' : 's'} left
          </p>
        )}
      </div>
      {daysLeft != null && totalDays != null && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: line }}>
          <div
            className="h-full rounded-full"
            style={{
              width: `${pct}%`,
              backgroundColor: gradient ? '#F5B544' : color,
            }}
          />
        </div>
      )}
      <p className="mt-2 text-[0.75rem] text-ink-soft">
        Active with your {planName || 'paid'} plan
        {endsDateStr ? ` until ${endsDateStr}.` : '.'} Members see your badge on your profile.
      </p>
    </div>
  );
};

export const MyAccountPage: React.FC = () => {
  const navigate = useNavigate();
  const identity = useMemberIdentity();
  const session = identity.session;
  const badgeStatus = useBadgeStatus(identity.userId);
  const { data: badgeName } = useBadgeName();
  const loading = identity.loading;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** Hydrate the editable copy once per member; later saves own the state. */
  const hydratedFor = useRef<string | null>(null);

  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [badgeSheetOpen, setBadgeSheetOpen] = useState(false);
  const planLabel = identity.planLabel;
  const [busy, setBusy] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [preference, setPreference] = useState<ContactPreference>('interest_first');
  const [savingPreference, setSavingPreference] = useState(false);
  const [settingsNote, setSettingsNote] = useState<string | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const [soundOn, setSoundOn] = useState(true);

  const intentions = useIntentionOptions();
  const [intentionSheet, setIntentionSheet] = useState(false);
  const [intentionDraft, setIntentionDraft] = useState<string | null>(null);
  const [intentionSaving, setIntentionSaving] = useState(false);
  const [intentionError, setIntentionError] = useState<string | null>(null);
  const [intentionNote, setIntentionNote] = useState<string | null>(null);

  const currentIntention =
    profile?.intention ??
    intentions.options.find((option) => option.id === profile?.intention_id) ??
    intentions.mine ??
    null;

  const openIntentionSheet = () => {
    setIntentionDraft(currentIntention?.id ?? null);
    setIntentionError(null);
    setIntentionSheet(true);
  };

  const saveIntention = async () => {
    if (!intentionDraft || intentionSaving) return;
    setIntentionSaving(true);
    setIntentionError(null);

    const result = await setMyIntention(intentionDraft);
    setIntentionSaving(false);

    if (!result.ok || !result.intention) {
      setIntentionError(result.error || 'Your intention could not be saved. Please try again.');
      return;
    }

    const saved = result.intention;
    setProfile((previous) =>
      previous ? { ...previous, intention_id: saved.id, intention: saved } : previous
    );
    invalidateProfileCache();
    identity.refresh();
    setIntentionSheet(false);
    setIntentionNote('Your intention is updated.');
    window.setTimeout(() => setIntentionNote(null), 4000);
  };

  useEffect(() => {
    document.title = 'My profile | MySoulmates';
  }, []);

  useEffect(() => {
    fetchPlans().then((r) => setPlans(r.data || []));
  }, []);

  // Everything here already lives in the shared member cache, so opening this
  // page is a render, not a reload: no photo signature and no plan request.
  useEffect(() => {
    if (identity.loading) return;
    if (!identity.userId) {
      navigate('/login?next=/me', { replace: true });
      return;
    }
    if (identity.needsProfileSetup) {
      navigate('/profile-setup', { replace: true });
      return;
    }

    const mine = identity.profile;
    if (!mine) {
      // A failed read is not a missing profile: show the error and keep the page.
      if (identity.error) setPageError('Your profile could not load. Please try again.');
      setBusy(false);
      return;
    }

    if (hydratedFor.current !== identity.userId) {
      hydratedFor.current = identity.userId;
      setProfile(mine);
      setPageError(null);
      setPreference(mine.contact_preference ?? 'interest_first');
      setSoundOn(mine.notify_sound !== false);
      setSoundPreference(mine.notify_sound !== false);
      setPushOn(Boolean(mine.notify_push) && pushPermission() === 'granted');
      setPhotoUrl(identity.photoUrl);
    }

    setBusy(false);
  }, [
    identity.loading,
    identity.userId,
    identity.profile,
    identity.photoUrl,
    identity.error,
    identity.needsProfileSetup,
    navigate,
  ]);

  // A pull-to-refresh (or a plan change elsewhere) updates the printed profile
  // without ever overwriting a form the member is editing.
  useEffect(() => {
    if (editing || !identity.profile) return;
    if (hydratedFor.current !== identity.userId) return;
    setProfile(identity.profile);
    setPhotoUrl(identity.photoUrl);
  }, [editing, identity.profile, identity.photoUrl, identity.userId]);

  useEffect(() => {
    if (!photo) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const startEditing = () => {
    if (!profile) return;
    setForm(formFromProfile(profile));
    setPhoto(null);
    setError(null);
    setSaved(false);
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setForm(null);
    setPhoto(null);
    setError(null);
  };

  const handleDeleteAccount = async () => {
    if (!session) return;

    setDeleting(true);
    setDeleteError(null);

    const result = await deleteMemberAccount();

    if (!result.ok) {
      setDeleting(false);
      setDeleteError(result.message || 'We could not delete your account right now.');
      return;
    }

    try {
      await supabaseMember?.auth.signOut({ scope: 'local' });
    } catch {
      // The login is already gone; clearing the local session is best effort.
    }
    clearMemberCaches();
    navigate('/', { replace: true });
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));

  const validate = (values: FormState): string | null => {
    if (!values.full_name.trim()) return 'Please enter your full name.';
    const age = Number(values.age);
    if (!age || age < 21) return 'You must be at least 21 to stay on MySoulmates.';
    const phone = validateAndNormalizeNigerianPhone(values.whatsapp);
    if (!phone.isValid) return phone.error || 'Please enter a valid WhatsApp number.';
    if (!values.state_of_origin) return 'Please choose your state of origin.';
    if (!values.state_of_residence) return 'Please choose your state of residence.';
    if (!values.genotype) return 'Please choose your genotype.';
    if (!values.religion) return 'Please choose your religion.';
    if (!values.education) return 'Please choose your highest education.';
    if (!values.occupation.trim()) return 'Please enter your occupation.';
    if (values.bio.trim().length < 50)
      return 'Write at least a sentence or two about yourself (50+ characters).';
    return null;
  };

  const choosePreference = async (value: ContactPreference) => {
    if (!profile) return;
    const previous = preference;
    setPreference(value);
    setSavingPreference(true);
    setSettingsNote(null);
    const result = await updateContactPreference(value);
    setSavingPreference(false);
    if (!result.ok) {
      setPreference(previous);
      setSettingsNote('We could not save that just now. Please try again.');
      return;
    }
    setProfile((current) =>
      current ? { ...current, contact_preference: value, contact_preference_set: true } : current
    );
    setSettingsNote('Your contact preference is updated.');
  };

  const toggleSound = async (enabled: boolean) => {
    if (!session) return;
    setSoundOn(enabled);
    setSoundPreference(enabled);
    await updateMyProfile(session.user.id, { notify_sound: enabled });
    setProfile((current) => (current ? { ...current, notify_sound: enabled } : current));
  };

  const togglePush = async (enabled: boolean) => {
    if (!session) return;
    setSettingsNote(null);

    if (!enabled) {
      setPushOn(false);
      await disablePush();
      await updateMyProfile(session.user.id, { notify_push: false });
      setProfile((current) => (current ? { ...current, notify_push: false } : current));
      return;
    }

    const result = await enablePush(session.user.id);
    if (!result.ok) {
      setPushOn(false);
      setSettingsNote(
        result.error === 'denied'
          ? 'Your browser blocked notifications. Allow them in your browser settings, then try again.'
          : result.error === 'not_configured'
            ? 'Push notifications are not configured yet.'
            : 'We could not turn on push notifications on this device.'
      );
      return;
    }
    setPushOn(true);
    await updateMyProfile(session.user.id, { notify_push: true });
    setProfile((current) => (current ? { ...current, notify_push: true } : current));
    setSettingsNote('Push notifications are on for this device.');
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || !profile || !session) return;

    setError(null);
    const validationError = validate(form);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);

    let nextPhotoUrl = photoUrl;
    let uploadedPath: string | null = null;
    const previousPhotoPath = profile.photo_paths?.[0] ?? null;

    if (photo) {
      const upload = await uploadMemberPhoto(session.user.id, photo);
      if (upload.error || !upload.path) {
        setSaving(false);
        setError(`Photo upload failed: ${upload.error || 'unknown error'}`);
        return;
      }
      uploadedPath = upload.path;
      nextPhotoUrl = await signedPhotoUrl(upload.path);
    }

    const patch = {
      full_name: form.full_name.trim(),
      gender: form.gender,
      age: Number(form.age),
      state_of_origin: form.state_of_origin,
      state_of_residence: form.state_of_residence,
      country_of_residence: form.country_of_residence || 'Nigeria',
      genotype: form.genotype,
      religion: form.religion,
      denomination: form.denomination.trim() || null,
      education: form.education,
      occupation: form.occupation.trim(),
      bio: form.bio.trim(),
      whatsapp: validateAndNormalizeNigerianPhone(form.whatsapp).normalized,
      ...(uploadedPath ? { photo_paths: [uploadedPath] } : {}),
    };

    const result = await updateMyProfile(session.user.id, patch);

    setSaving(false);

    if (!result.ok) {
      setError(result.error || 'Could not save your profile. Please try again.');
      return;
    }

    // The replaced file is no longer referenced by any row, so drop it instead
    // of letting it sit in the bucket forever.
    if (uploadedPath && previousPhotoPath && previousPhotoPath !== uploadedPath) {
      await deleteMemberPhoto(previousPhotoPath);
    }

    setProfile((current) =>
      current
        ? {
            ...current,
            ...patch,
            photo_paths: uploadedPath ? [uploadedPath] : current.photo_paths,
          }
        : current
    );
    if (photo) setPhotoUrl(nextPhotoUrl);
    setPhoto(null);
    setEditing(false);
    setForm(null);
    setSaved(true);
  };

  if (loading || busy) {
    return (
      <MemberShell planLabel={planLabel ?? undefined} active="discover">
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      </MemberShell>
    );
  }

  if (!profile) {
    return (
      <MemberShell planLabel={planLabel ?? undefined} active="discover">
        <div className="shell py-16 text-center">
          <h1 className="font-display text-lg font-semibold text-ink">Profile unavailable</h1>
          <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
            {pageError || 'We could not load your profile right now.'}
          </p>
          <Link to="/dashboard" className="btn-secondary mt-4">
            Back to matches
          </Link>
        </div>
      </MemberShell>
    );
  }

  const displayPhoto = photoPreview || photoUrl;

  return (
    <MemberShell
      displayName={profile.full_name}
      avatarUrl={photoUrl}
      planLabel={planLabel}
      active="discover"
    >
      <PullToRefresh>
      <div className="shell py-6 sm:py-8">
        <BackButton label="Back to matches" fallback="/dashboard" className="mb-4" />

        <div className="mx-auto max-w-2xl">
          {/* Verification moved out of the bottom nav and into the profile. */}
          <Link
            to="/verified"
            className="mb-4 flex items-center gap-3 rounded-lg border border-hairline bg-raised p-4 shadow-raise transition-colors hover:border-hairline-strong"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft">
              <BadgeCheck
                size={22}
                color={badgeStatus.data?.has_badge ? badgeStatus.data.badge_color || '#3B82F6' : '#3B82F6'}
                checkColor={
                  badgeStatus.data?.has_badge ? badgeStatus.data.badge_check_color || '#FFFFFF' : '#FFFFFF'
                }
                title={badgeStatus.data?.badge_name || badgeName || 'Verified'}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.875rem] font-semibold text-ink">
                {badgeStatus.data?.has_badge ? 'Your verified badge' : 'Get verified'}
              </span>
              <span className="mt-1 block text-[0.75rem] leading-snug text-ink-muted">
                {badgeStatus.data?.has_badge
                  ? 'See your badge, its colour and how long it lasts.'
                  : 'Add a verified badge so members trust you faster.'}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" />
          </Link>

          <div className="overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise">
            <div className="relative aspect-[4/5] bg-sunken sm:aspect-[16/10]">
              {displayPhoto ? (
                <img
                  src={displayPhoto}
                  alt={profile.full_name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-ink-faint">
                  <UserRound className="h-10 w-10" />
                </div>
              )}
              {editing && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full bg-raised/95 px-3 py-2 text-[0.75rem] font-semibold text-ink shadow-raise"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {photo ? 'Photo selected' : 'Change photo'}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 12 * 1024 * 1024) {
                    setError('That photo is larger than 12MB. Please choose a smaller one.');
                    return;
                  }
                  setError(null);
                  setPhoto(file);
                }}
              />
            </div>

            <div className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">Your profile</p>
                  <h1 className="mt-1 flex items-center gap-2 font-display text-[clamp(1.4rem,4.5vw,1.85rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
                    {profile.full_name}
                    {profile.age ? <span className="text-ink-muted">, {profile.age}</span> : null}
                    {badgeStatus.data?.has_badge && (
                      <BadgeCheck
                        size={20}
                        asButton
                        onClick={() => setBadgeSheetOpen(true)}
                        color={badgeStatus.data?.badge_color || '#3B82F6'}
                        checkColor={badgeStatus.data?.badge_check_color || '#FFFFFF'}
                        title={badgeStatus.data?.badge_name || badgeName || 'Badge'}
                      />
                    )}
                  </h1>
                  <p className="mt-1 text-[0.875rem] text-ink-muted">
                    {[profile.occupation, profile.state_of_residence].filter(Boolean).join(' · ')}
                  </p>
                </div>

                {!editing && (
                  <button type="button" onClick={startEditing} className="btn-secondary !min-h-[40px]">
                    <Pencil className="h-3.5 w-3.5" />
                    Edit profile
                  </button>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-3 py-1 text-[0.75rem] font-medium text-ink-muted">
                  <Sparkles className="h-3 w-3" />
                  {planLabel || 'Free member'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-3 py-1 text-[0.75rem] font-medium text-ink-muted">
                  {profile.status === 'approved' ? (
                    <>
                      <Check className="h-3 w-3 text-trust" /> Approved profile
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" /> Pending review
                    </>
                  )}
                </span>
              </div>

              {!editing && (
                <BadgeBox
                  status={badgeStatus.data}
                  badgeName={badgeName || 'Verified member'}
                  plans={plans}
                  onRenew={() => navigate('/plans')}
                />
              )}

              {saved && !editing && (
                <p className="mt-3 flex items-center gap-2 rounded-sm bg-trust-soft px-3 py-2 text-[0.75rem] text-trust">
                  <Check className="h-3.5 w-3.5" /> Your profile is updated.
                </p>
              )}

              {!editing ? (
                <>
                  {profile.bio && (
                    <div className="mt-6">
                      <p className="label-caps text-ink-faint">About you</p>
                      <p className="mt-2 whitespace-pre-line text-[0.875rem] leading-relaxed text-ink-soft">
                        {profile.bio}
                      </p>
                    </div>
                  )}

                  <div className="mt-6 grid grid-cols-1 gap-3 rounded-md bg-sunken p-4 sm:grid-cols-2">
                    <DetailRow
                      icon={<MapPin className="h-4 w-4" />}
                      label="Lives in"
                      value={[profile.state_of_residence, profile.country_of_residence]
                        .filter(Boolean)
                        .join(', ')}
                    />
                    <DetailRow
                      icon={<MapPin className="h-4 w-4" />}
                      label="From"
                      value={profile.state_of_origin}
                    />
                    <DetailRow
                      icon={<Briefcase className="h-4 w-4" />}
                      label="Occupation"
                      value={profile.occupation}
                    />
                    <DetailRow
                      icon={<GraduationCap className="h-4 w-4" />}
                      label="Education"
                      value={profile.education}
                    />
                    <DetailRow
                      icon={<HeartHandshake className="h-4 w-4" />}
                      label="Faith"
                      value={[profile.religion, profile.denomination].filter(Boolean).join(' · ')}
                    />
                    <DetailRow
                      icon={<Dna className="h-4 w-4" />}
                      label="Genotype"
                      value={profile.genotype}
                    />
                    <DetailRow
                      icon={<MessageCircle className="h-4 w-4" />}
                      label="WhatsApp"
                      value={profile.whatsapp}
                    />
                    <DetailRow
                      icon={<Mail className="h-4 w-4" />}
                      label="Seeking"
                      value={profile.gender === 'man' ? 'A woman' : 'A man'}
                    />
                  </div>

                  <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-faint">
                    Members whose profile you unlock see your photo, details and WhatsApp number.
                    Locked profiles never see your contact.
                  </p>
                </>
              ) : (
                <form onSubmit={handleSave} className="mt-6 space-y-4" noValidate>
                  <div>
                    <label htmlFor="full_name" className={labelClass}>
                      Full name
                    </label>
                    <input
                      id="full_name"
                      value={form?.full_name ?? ''}
                      onChange={(event) => set('full_name', event.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="age" className={labelClass}>
                        Age
                      </label>
                      <input
                        id="age"
                        type="number"
                        inputMode="numeric"
                        min={21}
                        max={90}
                        value={form?.age ?? ''}
                        onChange={(event) => set('age', event.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="gender" className={labelClass}>
                        I am a
                      </label>
                      <select
                        id="gender"
                        value={form?.gender ?? 'woman'}
                        onChange={(event) => set('gender', event.target.value as 'woman' | 'man')}
                        className={inputClass}
                      >
                        <option value="woman">Woman seeking a man</option>
                        <option value="man">Man seeking a woman</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="whatsapp" className={labelClass}>
                      WhatsApp number
                    </label>
                    <input
                      id="whatsapp"
                      type="tel"
                      inputMode="tel"
                      value={form?.whatsapp ?? ''}
                      onChange={(event) => set('whatsapp', event.target.value)}
                      placeholder="0803 123 4567"
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="origin" className={labelClass}>
                        State of origin
                      </label>
                      <select
                        id="origin"
                        value={form?.state_of_origin ?? ''}
                        onChange={(event) => set('state_of_origin', event.target.value)}
                        className={inputClass}
                      >
                        <option value="">Select state</option>
                        {NIGERIAN_STATES.map((state) => (
                          <option key={state} value={state}>
                            {state}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="residence" className={labelClass}>
                        State of residence
                      </label>
                      <select
                        id="residence"
                        value={form?.state_of_residence ?? ''}
                        onChange={(event) => set('state_of_residence', event.target.value)}
                        className={inputClass}
                      >
                        <option value="">Select state</option>
                        {NIGERIAN_STATES.map((state) => (
                          <option key={state} value={state}>
                            {state}
                          </option>
                        ))}
                        <option value="Outside Nigeria">Outside Nigeria</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="genotype" className={labelClass}>
                        Genotype
                      </label>
                      <select
                        id="genotype"
                        value={form?.genotype ?? ''}
                        onChange={(event) => set('genotype', event.target.value)}
                        className={inputClass}
                      >
                        <option value="">Select genotype</option>
                        {GENOTYPE_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="religion" className={labelClass}>
                        Religion
                      </label>
                      <select
                        id="religion"
                        value={form?.religion ?? ''}
                        onChange={(event) => set('religion', event.target.value)}
                        className={inputClass}
                      >
                        <option value="">Select religion</option>
                        {RELIGION_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="education" className={labelClass}>
                        Highest education
                      </label>
                      <select
                        id="education"
                        value={form?.education ?? ''}
                        onChange={(event) => set('education', event.target.value)}
                        className={inputClass}
                      >
                        <option value="">Select education</option>
                        {EDUCATION_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="occupation" className={labelClass}>
                        Occupation
                      </label>
                      <input
                        id="occupation"
                        value={form?.occupation ?? ''}
                        onChange={(event) => set('occupation', event.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="bio" className={labelClass}>
                      About you
                    </label>
                    <textarea
                      id="bio"
                      rows={4}
                      value={form?.bio ?? ''}
                      onChange={(event) => set('bio', event.target.value)}
                      className="w-full rounded-md border border-hairline-strong bg-raised px-4 py-3 text-[0.875rem] leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
                    />
                    <p className="mt-1 text-[0.75rem] text-ink-faint">
                      {(form?.bio ?? '').trim().length} characters · 50 minimum
                    </p>
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand"
                    >
                      {error}
                    </p>
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="submit"
                      disabled={saving}
                      className="btn-primary flex-1 disabled:opacity-60"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                        </>
                      ) : (
                        <>
                          <Check className="h-4 w-4" /> Save changes
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEditing}
                      disabled={saving}
                      className="btn-quiet sm:w-auto"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          {!editing && intentions.enabled && (
            <div
              data-testid="my-intention"
              className="mt-4 rounded-lg border border-hairline bg-raised p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">Your intention</p>
                  <h2 className="mt-1 font-display text-[1rem] font-semibold leading-tight text-ink">
                    What you are looking for
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={openIntentionSheet}
                  className="btn-secondary shrink-0 !min-h-[36px] !px-3 !text-[0.75rem]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
              </div>

              <div className="mt-3">
                {currentIntention ? (
                  <span className="inline-flex items-center gap-2 rounded-full border border-brand-line bg-brand-soft px-3 py-1 text-[0.75rem] font-semibold text-brand">
                    <span aria-hidden className="text-[0.875rem] leading-none">
                      {currentIntention.emoji}
                    </span>
                    {currentIntention.label}
                  </span>
                ) : (
                  <p className="text-[0.75rem] leading-relaxed text-ink-muted">
                    No tag yet. Choose one so members know what you want.
                  </p>
                )}
              </div>

              <p className="mt-2 text-[0.75rem] text-ink-faint">
                It shows as a small tag on your profile and on your card in Discover.
              </p>

              {intentionNote && (
                <p className="mt-2 rounded-sm bg-trust-soft px-3 py-2 text-[0.75rem] text-trust">
                  {intentionNote}
                </p>
              )}
            </div>
          )}

          {!editing && (
            <div className="mt-4 rounded-lg border border-hairline bg-raised p-4">
              <h2 className="font-display text-[1rem] font-semibold leading-tight text-ink">
                Privacy &amp; contact
              </h2>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                Choose how people interested in you reach you. Changing it takes effect
                immediately.
              </p>

              <div className="mt-3">
                <ContactPreferenceCards
                  value={preference}
                  onChange={choosePreference}
                  disabled={savingPreference}
                  name="contact-preference-account"
                />
              </div>
              <p className="mt-2 text-[0.75rem] text-ink-faint">
                You can change this anytime. Your WhatsApp number is never shown on your profile.
              </p>

              <div className="mt-4 space-y-2 border-t border-hairline pt-3">
                <label className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-[0.75rem] font-medium text-ink">
                    <Volume2 className="h-4 w-4 text-ink-faint" /> Notification sound
                  </span>
                  <input
                    type="checkbox"
                    checked={soundOn}
                    onChange={(event) => void toggleSound(event.target.checked)}
                    className="h-4 w-4 accent-[color:var(--color-brand)]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-[0.75rem] font-medium text-ink">
                    <Bell className="h-4 w-4 text-ink-faint" /> Push notifications
                    {!pushSupported() && (
                      <span className="text-[0.75rem] font-normal text-ink-faint">
                        (not supported here)
                      </span>
                    )}
                  </span>
                  <input
                    type="checkbox"
                    checked={pushOn}
                    disabled={!pushSupported()}
                    onChange={(event) => void togglePush(event.target.checked)}
                    className="h-4 w-4 accent-[color:var(--color-brand)] disabled:opacity-50"
                  />
                </label>
              </div>

              {settingsNote && (
                <p className="mt-3 rounded-sm bg-trust-soft px-3 py-2 text-[0.75rem] text-trust">
                  {settingsNote}
                </p>
              )}
            </div>
          )}

          {!editing && (
            <div className="mt-4 rounded-lg border border-hairline bg-raised px-4 py-3">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(true);
                    setDeleteError(null);
                  }}
                  className="inline-flex items-center gap-2 text-[0.75rem] font-medium text-ink-faint transition-colors hover:text-brand"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete my account
                </button>
              ) : (
                <div>
                  <p className="text-[0.875rem] font-semibold text-ink">Delete your account?</p>
                  <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                    You are about to delete your account. Your profile, photos and matches will be
                    permanently deleted and cannot be restored — you can only come back by
                    registering again.
                  </p>

                  {deleteError && (
                    <p
                      role="alert"
                      className="mt-2 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand"
                    >
                      {deleteError}
                    </p>
                  )}

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <button
                      type="button"
                      onClick={handleDeleteAccount}
                      disabled={deleting}
                      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-brand px-4 text-[0.75rem] font-semibold text-white transition-colors hover:bg-brand-deep disabled:opacity-60"
                    >
                      {deleting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Deleting…
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-3.5 w-3.5" /> Yes, delete permanently
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleting}
                      className="btn-quiet"
                    >
                      Keep my account
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </PullToRefresh>
      {intentionSheet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose your intention"
          className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
        >
          <button
            type="button"
            aria-label="Close intention editor"
            onClick={() => setIntentionSheet(false)}
            className="absolute inset-0 cursor-default bg-scrim/55 backdrop-blur-[2px]"
          />

          <div className="relative max-h-[88dvh] w-full max-w-md animate-settle overflow-y-auto overscroll-contain rounded-t-[24px] border border-hairline bg-raised p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-lift sm:rounded-[26px] sm:pb-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eyebrow">Your intention</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  What are you looking for?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIntentionSheet(false)}
                aria-label="Close intention editor"
                className="tap-target rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4">
              <IntentionPicker
                options={intentions.options}
                value={intentionDraft}
                onChange={setIntentionDraft}
                name="intention-account"
                disabled={intentionSaving}
              />
            </div>

            {intentionError && (
              <p role="alert" className="mt-3 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                {intentionError}
              </p>
            )}

            <button
              type="button"
              onClick={() => void saveIntention()}
              disabled={!intentionDraft || intentionSaving}
              className="btn-primary mt-4 w-full disabled:opacity-60"
            >
              {intentionSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> Save intention
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <VerifiedBadgeSheet
        open={badgeSheetOpen}
        onClose={() => setBadgeSheetOpen(false)}
        kind="profile"
        firstName={profile?.full_name?.split(' ')[0]}
        status={badgeStatus.data}
        badgeName={badgeStatus.data?.badge_name}
        badgeColor={badgeStatus.data?.badge_color}
        badgeCheckColor={badgeStatus.data?.badge_check_color}
        planName={badgeStatus.data?.plan_name}
      />
    </MemberShell>
  );
};
