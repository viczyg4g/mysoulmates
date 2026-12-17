import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Camera, Check, Loader2 } from 'lucide-react';
import { useMemberSession } from '../../lib/memberSession';
import { queryClient } from '../../lib/queryClient';
import {
  createMemberProfile,
  fetchMyProfile,
  uploadMemberPhoto,
} from '../../services/memberProfile';
import { storageService } from '../../services/storage';
import {
  EDUCATION_OPTIONS,
  GENOTYPE_OPTIONS,
  NIGERIAN_STATES,
  RELIGION_OPTIONS,
} from '../../constants/profileOptions';
import { validateAndNormalizeNigerianPhone } from '../../utils/phone';
import { compressPhotoForUpload, photoErrorMessage } from '../../utils/image';
import { ContactPreferenceCards } from '../../components/member/ContactPreferenceCards';
import { IntentionPicker } from '../../components/member/IntentionPicker';
import { useIntentionOptions } from '../../services/intentions';
import type { ContactPreference } from '../../services/interests';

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
  consent_truthful: boolean;
  consent_sharing: boolean;
  contact_preference: ContactPreference;
}

const EMPTY: FormState = {
  full_name: '',
  gender: 'woman',
  age: '',
  state_of_origin: '',
  state_of_residence: '',
  country_of_residence: 'Nigeria',
  genotype: '',
  religion: '',
  denomination: '',
  education: '',
  occupation: '',
  bio: '',
  whatsapp: '',
  consent_truthful: false,
  consent_sharing: false,
  contact_preference: 'interest_first',
};

const inputClass =
  'h-12 w-full rounded-md border border-hairline-strong bg-raised px-4 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none';
const labelClass = 'mb-2 block text-[0.75rem] font-semibold text-ink';

export const MemberProfileSetupPage: React.FC = () => {
  const navigate = useNavigate();
  const { loading, session } = useMemberSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [checkingProfile, setCheckingProfile] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  const [photoPending, setPhotoPending] = useState(false);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const intentions = useIntentionOptions();
  const [intentionId, setIntentionId] = useState<string | null>(null);

  // Seeking a husband means the member is a woman, and vice versa. Members who
  // arrive without a quiz can still set their gender on the form.
  const [form, setForm] = useState<FormState>(() => ({
    ...EMPTY,
    gender: storageService.getSeekingGender() === 'husband' ? 'woman' : 'man',
  }));

  useEffect(() => {
    document.title = 'Complete your profile | MySoulmates';
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      navigate('/login?next=/profile-setup', { replace: true });
      return;
    }

    let active = true;
    fetchMyProfile(session.user.id).then(({ profile }) => {
      if (!active) return;
      if (profile) {
        navigate('/dashboard', { replace: true });
        return;
      }
      const firstName = storageService.getFirstName();
      if (firstName) setForm((current) => ({ ...current, full_name: firstName }));
      setCheckingProfile(false);
    });

    return () => {
      active = false;
    };
  }, [loading, session, navigate]);

  useEffect(() => {
    if (!photo) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const validate = (): string | null => {
    if (!form.full_name.trim()) return 'Please enter your full name.';
    const age = Number(form.age);
    if (!age || age < 21) return 'You must be at least 21 to join.';
    const phone = validateAndNormalizeNigerianPhone(form.whatsapp);
    if (!phone.isValid) return phone.error || 'Please enter a valid WhatsApp number.';
    if (!form.state_of_origin) return 'Please choose your state of origin.';
    if (!form.state_of_residence) return 'Please choose your state of residence.';
    if (!form.genotype) return 'Please choose your genotype.';
    if (!form.religion) return 'Please choose your religion.';
    if (!form.education) return 'Please choose your highest education.';
    if (!form.occupation.trim()) return 'Please enter your occupation.';
    if (form.bio.trim().length < 50) return 'Write at least a sentence or two about yourself (50+ characters).';
    if (intentions.enabled && intentions.options.length > 0 && !intentionId) {
      return 'Please choose what you are looking for.';
    }
    // A photo is strongly encouraged, but it must never stop an account from
    // being created: the member can add it from My Profile.
    if (!form.consent_truthful) return 'Please confirm your details are truthful.';
    if (!form.consent_sharing) return 'Please accept that your profile may be shown to matched members.';
    return null;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!session) return;

    setSubmitting(true);
    setPhotoNotice(null);
    let photoPath: string | null = null;

    // UPLOAD IS BEST EFFORT. The account and profile are created whether or
    // not the photo reaches storage; the member is then asked, in plain
    // English, to add it from My Profile.
    if (photo) {
      setProgress('Preparing your photo…');
      const upload = await uploadMemberPhoto(session.user.id, photo);
      if (upload.path) {
        photoPath = upload.path;
      } else {
        setPhotoNotice(
          `${upload.error || 'Your photo could not be uploaded.'} Your account will still be created — you can add a photo from My Profile.`
        );
      }
    }

    setProgress('Saving your profile…');
    const lead = storageService.getLead();
    const result = await createMemberProfile({
      full_name: form.full_name.trim(),
      gender: form.gender,
      age: Number(form.age),
      state_of_origin: form.state_of_origin,
      state_of_residence: form.state_of_residence,
      country_of_residence: form.country_of_residence || 'Nigeria',
      genotype: form.genotype,
      religion: form.religion,
      denomination: form.denomination || null,
      education: form.education,
      occupation: form.occupation.trim(),
      bio: form.bio.trim(),
      whatsapp: validateAndNormalizeNigerianPhone(form.whatsapp).normalized,
      lead_id: lead?.id ?? null,
      consent_truthful: true,
      consent_sharing: true,
      photo_paths: photoPath ? [photoPath] : [],
      contact_preference: form.contact_preference,
      contact_preference_set: true,
      intention_id: intentions.enabled ? intentionId : null,
    });

    setSubmitting(false);
    setProgress('');

    if (!result.ok) {
      setError(result.error || 'Could not save your profile. Please try again.');
      return;
    }

    // The access gate last asked before this row existed and cached
    // "no_profile", which would bounce the member straight back here. Drop
    // the member caches so /dashboard reads the profile that now exists.
    await queryClient.invalidateQueries({ queryKey: ['member', 'access'] });
    await queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });

    if (!photoPath) {
      // Keep the member on a clear next step instead of dropping them into a
      // dashboard that shows a photo-less profile without explanation.
      try {
        localStorage.setItem('msm_needs_photo', '1');
      } catch {
        /* private mode */
      }
      setPhotoPending(true);
      return;
    }

    navigate('/dashboard', { replace: true });
  };

  if (loading || checkingProfile) {
    return (
      <div className="app-shell items-center justify-center bg-ivory">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
      </div>
    );
  }

  if (photoPending) {
    return (
      <div className="app-shell items-center justify-center bg-ivory px-5 py-16 sm:px-6">
        <div className="mx-auto w-full max-w-md rounded-xl border border-hairline bg-raised p-6 shadow-raise">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-md bg-trust-soft text-trust">
            <Check className="h-5 w-5" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-ink">Account created!</h1>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
            Add your photo from My Profile to start getting matches. Your profile is saved and
            your account is ready — only the photo is still missing.
          </p>
          <button
            type="button"
            onClick={() => navigate('/me', { replace: true })}
            className="btn-primary mt-6 w-full"
          >
            Add my photo
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard', { replace: true })}
            className="mt-3 w-full text-center text-[0.75rem] font-semibold text-ink-muted"
          >
            Later — take me to Discover
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell bg-ivory">
      <main className="flex-1 px-5 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-center justify-between">
            <p className="eyebrow">Step 3 of 3 · Free</p>
            <span className="flex items-center gap-2 rounded-full bg-trust-soft px-3 py-1 text-[0.75rem] font-semibold text-trust">
              <Check className="h-3 w-3" /> No payment needed
            </span>
          </div>

          <h1 className="mt-2 font-display text-[clamp(1.7rem,5vw,2.15rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Your profile
          </h1>
          <p className="mt-2 max-w-lg text-[0.875rem] leading-relaxed text-ink-muted">
            This is what matched members see. It stays inside MySoulmates — never on a public
            directory, never searchable.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-6" noValidate>
            {photoNotice && (
              <p role="status" className="rounded-sm bg-gold-soft px-3 py-2 text-[0.75rem] text-gold">
                {photoNotice}
              </p>
            )}
            {/* Photo */}
            <section className="rounded-lg border border-hairline bg-raised p-4">
              <p className="label-caps mb-3 text-ink-faint">Your photo</p>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-sunken ring-1 ring-hairline"
                >
                  {photoPreview ? (
                    <img src={photoPreview} alt="Your photo" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-ink-faint">
                      <Camera className="h-5 w-5" />
                    </span>
                  )}
                </button>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={preparingPhoto}
                    className="btn-secondary !min-h-[38px] !px-3 !text-[0.75rem] disabled:opacity-60"
                  >
                    {preparingPhoto ? 'Preparing…' : photo ? 'Change photo' : 'Upload photo'}
                  </button>
                  <p className="mt-2 text-[0.75rem] leading-snug text-ink-faint">
                    A clear, recent photo of your face. Any size — we optimise it for you.
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    if (file.size > 20 * 1024 * 1024) {
                      setError('That photo is larger than 20MB. Please choose a smaller one.');
                      return;
                    }
                    setError(null);
                    // Convert now, not at submit: the member sees exactly the
                    // image that will be uploaded (HEIC included) and a format
                    // we can never store fails immediately, not after filling
                    // in the whole form.
                    setPreparingPhoto(true);
                    try {
                      const prepared = await compressPhotoForUpload(file);
                      setPhoto(prepared);
                    } catch (prepareError) {
                      setPhoto(null);
                      setError(photoErrorMessage(prepareError));
                    } finally {
                      setPreparingPhoto(false);
                      event.target.value = '';
                    }
                  }}
                />
              </div>
            </section>

            {/* Intention: required while the feature is on. */}
            {intentions.enabled && intentions.options.length > 0 && (
              <section className="rounded-lg border border-hairline bg-raised p-4">
                <h2 className="font-display text-[1.05rem] font-semibold leading-tight text-ink">
                  What are you looking for?
                </h2>
                <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                  Pick one. It shows as a small tag on your profile, and you can change it
                  anytime in My Profile.
                </p>
                <div className="mt-3">
                  <IntentionPicker
                    options={intentions.options}
                    value={intentionId}
                    onChange={setIntentionId}
                    name="intention-setup"
                  />
                </div>
              </section>
            )}

            {/* Basics */}
            <section className="space-y-4">
              <div>
                <label htmlFor="full_name" className={labelClass}>
                  Full name
                </label>
                <input
                  id="full_name"
                  value={form.full_name}
                  onChange={(event) => set('full_name', event.target.value)}
                  placeholder="Chinaza Okafor"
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
                    value={form.age}
                    onChange={(event) => set('age', event.target.value)}
                    placeholder="29"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="gender" className={labelClass}>
                    I am a
                  </label>
                  <select
                    id="gender"
                    value={form.gender}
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
                  value={form.whatsapp}
                  onChange={(event) => set('whatsapp', event.target.value)}
                  placeholder="0803 123 4567"
                  className={inputClass}
                />
                <p className="mt-1 text-[0.75rem] text-ink-faint">
                  Only members whose profile you unlock can connect with you here.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="origin" className={labelClass}>
                    State of origin
                  </label>
                  <select
                    id="origin"
                    value={form.state_of_origin}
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
                    value={form.state_of_residence}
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
                    value={form.genotype}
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
                    value={form.religion}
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
                    value={form.education}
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
                    value={form.occupation}
                    onChange={(event) => set('occupation', event.target.value)}
                    placeholder="Product designer"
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
                  value={form.bio}
                  onChange={(event) => set('bio', event.target.value)}
                  placeholder="Your values, your family, what you are building, and what you are looking for."
                  className="w-full rounded-md border border-hairline-strong bg-raised px-4 py-3 text-[0.875rem] leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
                />
                <p className="mt-1 text-[0.75rem] text-ink-faint">
                  {form.bio.trim().length} characters · 50 minimum
                </p>
              </div>
            </section>

            <section className="space-y-3 rounded-lg border border-hairline bg-raised p-4">
              <div>
                <h2 className="font-display text-[1.05rem] font-semibold leading-tight text-ink">
                  How should people interested in you reach you?
                </h2>
                <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                  Your WhatsApp number is never shown on your profile. You choose who gets it.
                </p>
              </div>
              <ContactPreferenceCards
                value={form.contact_preference}
                onChange={(value) => set('contact_preference', value)}
                name="contact-preference-setup"
              />
              <p className="text-[0.75rem] text-ink-faint">
                You can change this anytime in My Profile.
              </p>
            </section>

            <section className="space-y-3 rounded-lg border border-hairline bg-raised p-4">
              <label className="flex items-start gap-3 text-[0.75rem] leading-relaxed text-ink-muted">
                <input
                  type="checkbox"
                  checked={form.consent_truthful}
                  onChange={(event) => set('consent_truthful', event.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--color-brand)]"
                />
                I confirm every detail above is true and mine.
              </label>
              <label className="flex items-start gap-3 text-[0.75rem] leading-relaxed text-ink-muted">
                <input
                  type="checkbox"
                  checked={form.consent_sharing}
                  onChange={(event) => set('consent_sharing', event.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--color-brand)]"
                />
                I understand my profile and photo may be shown to matched members inside
                MySoulmates.
              </label>
            </section>

            {error && (
              <p role="alert" className="rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || preparingPhoto}
              className="btn-primary w-full disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> {progress || 'Saving your profile…'}
                </>
              ) : (
                <>
                  Finish and see my matches
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
