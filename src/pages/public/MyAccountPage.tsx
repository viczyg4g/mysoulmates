import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Briefcase,
  Camera,
  Check,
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
} from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { BackButton } from '../../components/BackButton';
import { clearMemberCaches, useMemberIdentity } from '../../hooks/useMemberData';
import { supabaseMember } from '../../lib/supabaseMember';
import {
  fetchMembershipStatus,
  fetchMyProfile,
  signedPhotoUrl,
  updateMyProfile,
  uploadMemberPhoto,
  deleteMemberPhoto,
  FREE_MATE_LIMIT,
  type MemberProfile,
} from '../../services/memberProfile';
import {
  EDUCATION_OPTIONS,
  GENOTYPE_OPTIONS,
  NIGERIAN_STATES,
  RELIGION_OPTIONS,
} from '../../constants/profileOptions';
import { validateAndNormalizeNigerianPhone } from '../../utils/phone';
import { deleteMemberAccount } from '../../services/memberAccount';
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
  'h-12 w-full rounded-md border border-hairline-strong bg-raised px-3.5 text-[0.92rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none';
const labelClass = 'mb-1.5 block text-[0.78rem] font-semibold text-ink';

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
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 text-ink-faint">{icon}</span>
      <div className="min-w-0">
        <p className="text-[0.68rem] uppercase tracking-[0.08em] text-ink-faint">{label}</p>
        <p className="text-[0.86rem] leading-snug text-ink">{value || '—'}</p>
      </div>
    </div>
  );
}

export const MyAccountPage: React.FC = () => {
  const navigate = useNavigate();
  const identity = useMemberIdentity();
  const session = identity.session;
  const loading = identity.loading;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** Hydrate the editable copy once per member; later saves own the state. */
  const hydratedFor = useRef<string | null>(null);

  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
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

  useEffect(() => {
    document.title = 'My profile | MySoulmates';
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
          <h1 className="font-serif text-lg font-semibold text-ink">Profile unavailable</h1>
          <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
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
      <div className="shell py-5 sm:py-8">
        <BackButton label="Back to matches" fallback="/dashboard" className="mb-4" />

        <div className="mx-auto max-w-2xl">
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
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-raised/95 px-3 py-1.5 text-[0.75rem] font-semibold text-ink shadow-raise"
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
                  <h1 className="mt-1 font-serif text-[clamp(1.4rem,4.5vw,1.85rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
                    {profile.full_name}
                    {profile.age ? <span className="text-ink-muted">, {profile.age}</span> : null}
                  </h1>
                  <p className="mt-1 text-[0.88rem] text-ink-muted">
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
                <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-2.5 py-1 text-[0.7rem] font-medium text-ink-muted">
                  <Sparkles className="h-3 w-3" />
                  {planLabel || 'Free member'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-2.5 py-1 text-[0.7rem] font-medium text-ink-muted">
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

              {saved && !editing && (
                <p className="mt-3 flex items-center gap-1.5 rounded-sm bg-trust-soft px-3 py-2 text-[0.78rem] text-trust">
                  <Check className="h-3.5 w-3.5" /> Your profile is updated.
                </p>
              )}

              {!editing ? (
                <>
                  {profile.bio && (
                    <div className="mt-5">
                      <p className="label-caps text-ink-faint">About you</p>
                      <p className="mt-1.5 whitespace-pre-line text-[0.88rem] leading-relaxed text-ink-soft">
                        {profile.bio}
                      </p>
                    </div>
                  )}

                  <div className="mt-5 grid grid-cols-1 gap-3 rounded-md bg-sunken p-4 sm:grid-cols-2">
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

                  <p className="mt-3 text-[0.72rem] leading-relaxed text-ink-faint">
                    Members whose profile you unlock see your photo, details and WhatsApp number.
                    Locked profiles never see your contact.
                  </p>
                </>
              ) : (
                <form onSubmit={handleSave} className="mt-5 space-y-4" noValidate>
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
                      className="w-full rounded-md border border-hairline-strong bg-raised px-3.5 py-3 text-[0.92rem] leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
                    />
                    <p className="mt-1 text-[0.7rem] text-ink-faint">
                      {(form?.bio ?? '').trim().length} characters · 50 minimum
                    </p>
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-sm bg-brand-soft px-3 py-2 text-[0.8rem] text-brand"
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

          {!editing && (
            <div className="mt-4 rounded-lg border border-hairline bg-raised p-4">
              <h2 className="font-serif text-[1.02rem] font-semibold leading-tight text-ink">
                Privacy &amp; contact
              </h2>
              <p className="mt-1 text-[0.76rem] leading-relaxed text-ink-muted">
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
              <p className="mt-2 text-[0.72rem] text-ink-faint">
                You can change this anytime. Your WhatsApp number is never shown on your profile.
              </p>

              <div className="mt-4 space-y-2 border-t border-hairline pt-3">
                <label className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-[0.82rem] font-medium text-ink">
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
                  <span className="flex items-center gap-2 text-[0.82rem] font-medium text-ink">
                    <Bell className="h-4 w-4 text-ink-faint" /> Push notifications
                    {!pushSupported() && (
                      <span className="text-[0.68rem] font-normal text-ink-faint">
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
                <p className="mt-3 rounded-sm bg-trust-soft px-3 py-2 text-[0.76rem] text-trust">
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
                  className="inline-flex items-center gap-1.5 text-[0.78rem] font-medium text-ink-faint transition-colors hover:text-brand"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete my account
                </button>
              ) : (
                <div>
                  <p className="text-[0.86rem] font-semibold text-ink">Delete your account?</p>
                  <p className="mt-1 text-[0.78rem] leading-relaxed text-ink-muted">
                    You are about to delete your account. Your profile, photos and matches will be
                    permanently deleted and cannot be restored — you can only come back by
                    registering again.
                  </p>

                  {deleteError && (
                    <p
                      role="alert"
                      className="mt-2 rounded-sm bg-brand-soft px-3 py-2 text-[0.78rem] text-brand"
                    >
                      {deleteError}
                    </p>
                  )}

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <button
                      type="button"
                      onClick={handleDeleteAccount}
                      disabled={deleting}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md bg-brand px-3.5 text-[0.82rem] font-semibold text-white transition-colors hover:bg-brand-deep disabled:opacity-60"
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
    </MemberShell>
  );
};
