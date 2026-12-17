import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Heart,
  Lock,
  AlertCircle,
  MessageCircle,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Upload,
  X,
  FileText,
  User,
  Sparkles,
  HelpCircle,
  Image as ImageIcon,
  ShieldCheck,
  RefreshCw,
  Info,
  Send
} from 'lucide-react';
import { MemberMatchesSection } from '../../components/MemberMatchesSection';
import { MemberLoginCard } from '../../components/MemberLoginCard';
import { getWhatsAppSupportUrl, SUPPORT_WHATSAPP, SUPPORT_EMAIL, TELEGRAM_COMMUNITY_URL } from '../../config';
import {
  fetchProfileStatus,
  requestUploadUrls,
  uploadPhotoToSignedPath,
  submitProfileData,
  ProfileStatusResult
} from '../../services/profile';
import { processImageFile, ProcessedPhoto } from '../../utils/image';
import { trackMetaEvent } from '../../lib/metaPixel';
import {
  NIGERIAN_STATES,
  RESIDENCE_OPTIONS,
  GENOTYPE_OPTIONS,
  RELIGION_OPTIONS,
  EDUCATION_OPTIONS,
  LOCATION_PREFERENCES,
  RELIGION_PREFERENCES
} from '../../constants/profileOptions';
import { ProfileFormData } from '../../types';

const DRAFT_STORAGE_KEY = 'mysoulmates_profile_draft_v1';

const INITIAL_FORM_DATA: ProfileFormData = {
  full_name: '',
  gender: '',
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
  partner_preferences: {
    age_min: '',
    age_max: '',
    religion_pref: 'same',
    genotype_compatibility_required: true,
    location_pref: 'anywhere in Nigeria',
    notes: ''
  },
  consent_truthful: false,
  consent_sharing: false
};

export const ProfileFormPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();

  // Token & status state
  const [isVerifying, setIsVerifying] = useState<boolean>(true);
  const [isValidToken, setIsValidToken] = useState<boolean>(false);
  const [isProfileSubmitted, setIsProfileSubmitted] = useState<boolean>(false);
  const [statusData, setStatusData] = useState<ProfileStatusResult | null>(null);

  // Form step state: 1 = About You, 2 = Life & Story, 3 = Partner & Photos
  const [currentStep, setCurrentStep] = useState<number>(1);

  // Form values
  const [formData, setFormData] = useState<ProfileFormData>(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...INITIAL_FORM_DATA,
          ...parsed,
          partner_preferences: {
            ...INITIAL_FORM_DATA.partner_preferences,
            ...(parsed.partner_preferences || {})
          }
        };
      }
    } catch {
      // Ignore sessionStorage read issues
    }
    return INITIAL_FORM_DATA;
  });

  // Photos state
  const [photos, setPhotos] = useState<ProcessedPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Validation errors map: fieldName -> error message
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Submission / upload status state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uploadProgressText, setUploadProgressText] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 1. Check token on mount
  useEffect(() => {
    let isMounted = true;

    async function checkToken() {
      if (!token || token.trim().length === 0) {
        if (isMounted) {
          setIsVerifying(false);
          setIsValidToken(false);
        }
        return;
      }

      setIsVerifying(true);
      const res = await fetchProfileStatus(token);

      if (isMounted) {
        setIsVerifying(false);
        if (res.valid) {
          setIsValidToken(true);
          setStatusData(res);

          // Confirm the purchase once per payment, on this confirmed page. The
          // guard key means a refresh or a second tab never counts it twice.
          if (res.membership_active && Number(res.amount_paid || 0) > 0) {
            const guardKey = `mysoulmates-purchase-${token}`;
            let alreadyFired = false;
            try {
              alreadyFired = window.localStorage.getItem(guardKey) === '1';
            } catch {
              alreadyFired = false;
            }
            if (!alreadyFired) {
              trackMetaEvent('Purchase', {
                value: Number(res.amount_paid),
                currency: 'NGN',
              });
              try {
                window.localStorage.setItem(guardKey, '1');
              } catch {
                // best effort: the payment reference still guards the server
              }
            }
          }

          if (res.profile_submitted) {
            setIsProfileSubmitted(true);
          } else {
            // Apply gender hint if not already chosen in draft
            setFormData(prev => {
              if (!prev.gender && res.gender_hint) {
                return { ...prev, gender: res.gender_hint };
              }
              return prev;
            });
          }
        } else {
          setIsValidToken(false);
        }
      }
    }

    checkToken();

    return () => {
      isMounted = false;
    };
  }, [token]);

  // 2. Persist typed draft to sessionStorage
  useEffect(() => {
    if (!isProfileSubmitted && isValidToken) {
      try {
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(formData));
      } catch {
        // Ignore quota issues
      }
    }
  }, [formData, isProfileSubmitted, isValidToken]);

  // Field change handler
  const handleInputChange = (field: keyof ProfileFormData, value: any) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
    if (errors[field]) {
      setErrors(prev => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handlePartnerPrefChange = (
    field: keyof ProfileFormData['partner_preferences'],
    value: any
  ) => {
    setFormData(prev => ({
      ...prev,
      partner_preferences: {
        ...prev.partner_preferences,
        [field]: value
      }
    }));
    const errKey = `partner_${field}`;
    if (errors[errKey] || errors.partner_age_range) {
      setErrors(prev => {
        const next = { ...prev };
        delete next[errKey];
        delete next.partner_age_range;
        return next;
      });
    }
  };

  // Photo handlers
  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setPhotoError(null);
    setIsProcessingPhoto(true);

    const availableSlots = 3 - photos.length;
    if (availableSlots <= 0) {
      setPhotoError('You can upload a maximum of 3 photos.');
      setIsProcessingPhoto(false);
      return;
    }

    const filesToProcess = Array.from(files).slice(0, availableSlots);

    try {
      const processedList: ProcessedPhoto[] = [];
      for (const file of filesToProcess) {
        const processed = await processImageFile(file);
        processedList.push(processed);
      }

      setPhotos(prev => [...prev, ...processedList]);
      if (errors.photos) {
        setErrors(prev => {
          const next = { ...prev };
          delete next.photos;
          return next;
        });
      }
    } catch (err: any) {
      setPhotoError(err.message || 'Unable to process selected photo.');
    } finally {
      setIsProcessingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos(prev => {
      const target = prev.find(p => p.id === id);
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // Ignore
        }
      }
      return prev.filter(p => p.id !== id);
    });
    setPhotoError(null);
  };

  // Step-by-step validations
  const validateStep1 = (): boolean => {
    const newErrors: Record<string, string> = {};

    const fullNameTrim = formData.full_name.trim();
    if (fullNameTrim.length < 2 || fullNameTrim.length > 100) {
      newErrors.full_name = 'Please enter your full legal or customary name (2-100 characters).';
    }

    const ageNum = Number(formData.age);
    if (!formData.age || !Number.isInteger(ageNum) || ageNum < 21 || ageNum > 70) {
      newErrors.age = 'You must be between 21 and 70 years old to register.';
    }

    if (!formData.gender) {
      newErrors.gender = 'Please select your gender.';
    }

    if (!formData.state_of_origin) {
      newErrors.state_of_origin = 'Please select your state of origin.';
    }

    if (!formData.state_of_residence) {
      newErrors.state_of_residence = 'Please select your state of residence.';
    }

    if (
      formData.state_of_residence === 'Outside Nigeria' &&
      (!formData.country_of_residence || formData.country_of_residence.trim().length < 2)
    ) {
      newErrors.country_of_residence = 'Please specify your country of residence.';
    }

    if (!formData.genotype) {
      newErrors.genotype = 'Please select your genotype.';
    }

    if (!formData.religion) {
      newErrors.religion = 'Please select your religion.';
    }

    if (formData.denomination && formData.denomination.length > 60) {
      newErrors.denomination = 'Denomination cannot exceed 60 characters.';
    }

    setErrors(prev => ({ ...prev, ...newErrors }));
    return Object.keys(newErrors).length === 0;
  };

  const validateStep2 = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.education) {
      newErrors.education = 'Please select your highest level of education.';
    }

    const occupationTrim = formData.occupation.trim();
    if (occupationTrim.length < 2 || occupationTrim.length > 100) {
      newErrors.occupation = 'Please describe your occupation (2-100 characters).';
    }

    const bioTrim = formData.bio.trim();
    if (bioTrim.length < 50 || bioTrim.length > 600) {
      newErrors.bio = `Bio must be between 50 and 600 characters. Currently: ${bioTrim.length} characters.`;
    }

    setErrors(prev => ({ ...prev, ...newErrors }));
    return Object.keys(newErrors).length === 0;
  };

  const validateStep3 = (): boolean => {
    const newErrors: Record<string, string> = {};
    const pref = formData.partner_preferences;

    const minAge = Number(pref.age_min);
    const maxAge = Number(pref.age_max);

    if (!pref.age_min || !Number.isInteger(minAge) || minAge < 21 || minAge > 70) {
      newErrors.partner_age_min = 'Minimum preferred age must be between 21 and 70.';
    }

    if (!pref.age_max || !Number.isInteger(maxAge) || maxAge < 21 || maxAge > 70) {
      newErrors.partner_age_max = 'Maximum preferred age must be between 21 and 70.';
    }

    if (
      pref.age_min &&
      pref.age_max &&
      Number.isInteger(minAge) &&
      Number.isInteger(maxAge) &&
      minAge > maxAge
    ) {
      newErrors.partner_age_range = 'Minimum age cannot be greater than maximum age.';
    }

    if (!pref.religion_pref) {
      newErrors.partner_religion_pref = 'Please specify your faith preference.';
    }

    if (!pref.location_pref) {
      newErrors.partner_location_pref = 'Please specify your location preference.';
    }

    if (pref.notes && pref.notes.length > 300) {
      newErrors.partner_notes = 'Additional notes cannot exceed 300 characters.';
    }

    if (photos.length < 1) {
      newErrors.photos = 'Please upload at least 1 clear, recent photograph.';
    }

    if (!formData.consent_truthful) {
      newErrors.consent_truthful = 'You must confirm that your details are truthful.';
    }

    if (!formData.consent_sharing) {
      newErrors.consent_sharing = 'You must consent to confidential profile review.';
    }

    setErrors(prev => ({ ...prev, ...newErrors }));
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (currentStep === 1) {
      if (validateStep1()) {
        setCurrentStep(2);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else if (currentStep === 2) {
      if (validateStep2()) {
        setCurrentStep(3);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Full submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);

    // Validate all steps
    const step1Valid = validateStep1();
    const step2Valid = validateStep2();
    const step3Valid = validateStep3();

    if (!step1Valid) {
      setCurrentStep(1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!step2Valid) {
      setCurrentStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!step3Valid) {
      setCurrentStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (!token) return;

    setIsSubmitting(true);
    setUploadProgressText('Requesting secure photo upload credentials…');

    try {
      // 1. Request upload URLs from profile-api
      const urlRes = await requestUploadUrls(token, photos.length);

      if (urlRes.error) {
        if (urlRes.status === 409) {
          setIsProfileSubmitted(true);
          sessionStorage.removeItem(DRAFT_STORAGE_KEY);
          return;
        }
        setSubmitError(urlRes.error);
        setIsSubmitting(false);
        return;
      }

      const uploads = urlRes.uploads || [];
      if (uploads.length < photos.length) {
        setSubmitError('Failed to prepare photo storage slots. Please retry.');
        setIsSubmitting(false);
        return;
      }

      // 2. Upload each photo to signed URL
      const uploadedPaths: string[] = [];
      for (let i = 0; i < photos.length; i++) {
        setUploadProgressText(`Uploading photo ${i + 1} of ${photos.length}…`);
        const targetSlot = uploads[i];
        const photoItem = photos[i];

        const uploadRes = await uploadPhotoToSignedPath(
          targetSlot.path,
          targetSlot.token,
          photoItem.blob
        );

        if (uploadRes.error) {
          setSubmitError(`Photo ${i + 1} upload failed: ${uploadRes.error}. Please retry.`);
          setIsSubmitting(false);
          return;
        }

        uploadedPaths.push(targetSlot.path);
      }

      // 3. Submit complete profile
      setUploadProgressText('Saving your confidential profile…');
      const submitRes = await submitProfileData(token, formData, uploadedPaths);

      if (submitRes.alreadySubmitted) {
        setIsProfileSubmitted(true);
        sessionStorage.removeItem(DRAFT_STORAGE_KEY);
        return;
      }

      if (submitRes.error === 'validation' && submitRes.fields) {
        setErrors(submitRes.fields);

        // Jump to step containing the first invalid field
        const invalidKeys = Object.keys(submitRes.fields);
        const step1Keys = [
          'full_name',
          'age',
          'gender',
          'state_of_origin',
          'state_of_residence',
          'country_of_residence',
          'genotype',
          'religion',
          'denomination'
        ];
        const step2Keys = ['education', 'occupation', 'bio'];

        if (invalidKeys.some(k => step1Keys.includes(k))) {
          setCurrentStep(1);
        } else if (invalidKeys.some(k => step2Keys.includes(k))) {
          setCurrentStep(2);
        } else {
          setCurrentStep(3);
        }

        setSubmitError('Please correct the highlighted fields and resubmit.');
        setIsSubmitting(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (!submitRes.ok) {
        setSubmitError(submitRes.error || 'Failed to save profile. Please try again.');
        setIsSubmitting(false);
        return;
      }

      // 4. Success! Clear draft and show confirmation
      // The profile (the site's member/contact form) is saved, so count a Lead.
      trackMetaEvent('Lead');
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      setIsProfileSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.error('Submission error:', err);
      setSubmitError('A network error occurred while submitting. Please check your internet and retry.');
    } finally {
      setIsSubmitting(false);
      setUploadProgressText('');
    }
  };

  // -------------------------------------------------------------
  // VIEW 1: LOADING STATE
  // -------------------------------------------------------------
  if (isVerifying) {
    return (
      <div className="min-h-svh bg-ivory flex flex-col justify-center items-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl p-8 border border-stone-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <h2 className="font-display text-xl font-bold text-stone-900">
            Verifying your membership pass…
          </h2>
          <p className="text-xs text-stone-500">
            Checking payment authorization with the matchmaking registry.
          </p>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 2: INVALID TOKEN SCREEN
  // -------------------------------------------------------------
  if (!isValidToken) {
    return (
      <div className="min-h-svh bg-ivory flex flex-col justify-between selection:bg-rose-900 selection:text-white">
        <header className="sticky top-0 z-30 bg-ivory/95 backdrop-blur-md border-b border-stone-200">
          <div className="max-w-4xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
            <Link to="/" className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200">
                <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
              </div>
              <span className="font-display text-xl font-bold text-rose-950">
                MySoulmates<span className="text-amber-700 text-xs font-sans ml-1">.com.ng</span>
              </span>
            </Link>

            <a
              href={getWhatsAppSupportUrl('Hello MySoulmates Team, my member access link showed invalid.')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-stone-700 hover:text-rose-900 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>Concierge Desk</span>
            </a>
          </div>
        </header>

        <main className="max-w-md mx-auto w-full px-5 py-12 sm:px-6 flex-1 flex flex-col justify-center">
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-rose-200 shadow-md space-y-6 text-center">
            <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
              <AlertCircle className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-mono font-bold text-rose-900 uppercase tracking-widest">
                Access Restricted
              </span>
              <h1 className="font-display text-2xl font-bold text-stone-950">
                This link is not valid
              </h1>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                This confidential profile form is protected by confirmed payment records. The link provided is expired, missing, or was not unlocked by confirmed payment.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-left space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-stone-800">
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Strict Pay-First Protection</span>
              </div>
              <p className="text-stone-600 leading-relaxed">
                If you recently completed your payment and received a debit alert from your bank, please contact our concierge team directly on WhatsApp with your payment details.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <a
                href={getWhatsAppSupportUrl(
                  `Hello MySoulmates Team, my profile access link showed invalid. Reference attempted: ${token?.slice(0, 8) || 'none'}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-emerald-300" />
                <span>Message Concierge on WhatsApp</span>
              </a>

              <Link
                to="/"
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-stone-200 text-stone-700 font-semibold text-xs hover:bg-stone-50 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return to Homepage</span>
              </Link>
            </div>
          </div>
        </main>

        <footer className="py-6 text-center text-xs text-stone-400 border-t border-stone-200 bg-white">
          <div className="max-w-4xl mx-auto px-5 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
            <div className="flex items-center gap-3">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-stone-600">
                {SUPPORT_EMAIL}
              </a>
              <span>·</span>
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-stone-600"
              >
                Telegram
              </a>
              <span>·</span>
              <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
                Privacy Policy
              </Link>
              <span>·</span>
              <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
                Terms of Service
              </Link>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 3: PROFILE RECEIVED SCREEN (Honest, Dignified, No Invented Promises)
  // -------------------------------------------------------------
  if (isProfileSubmitted) {
    const memberName = statusData?.first_name || 'Member';
    const planName = statusData?.plan_name || 'Membership';

    return (
      <div className="min-h-svh bg-ivory flex flex-col justify-between selection:bg-rose-900 selection:text-white">
        <header className="sticky top-0 z-30 bg-ivory/95 backdrop-blur-md border-b border-stone-200">
          <div className="max-w-4xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
            <Link to="/" className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200">
                <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
              </div>
              <span className="font-display text-xl font-bold text-rose-950">
                MySoulmates<span className="text-amber-700 text-xs font-sans ml-1">.com.ng</span>
              </span>
            </Link>

            <span className="text-xs font-semibold text-emerald-800 bg-emerald-100/80 px-3 py-1 rounded-full">
              Profile Received
            </span>
          </div>
        </header>

        <main className="max-w-2xl mx-auto w-full px-5 sm:px-6 py-8 sm:py-12 flex-1">
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-6 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-700 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
                Submission Confirmed
              </span>
              <h1 className="font-display text-3xl font-bold text-stone-950">
                Profile Received, {memberName}
              </h1>
              <p className="text-xs sm:text-sm font-medium text-stone-600">
                {planName} Active
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-ivory border border-amber-200/80 text-left space-y-3">
              <div className="flex items-center gap-2 font-semibold text-stone-900 text-sm">
                <ShieldCheck className="w-4 h-4 text-rose-900 shrink-0" />
                <span>Next: Matchmaking Desk Review</span>
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                Your confidential profile, photographs, and partner preferences have been safely received by our team.
              </p>
              <p className="text-xs text-stone-600 leading-relaxed">
                Our matchmaking desk will review your profile. When we have a suitable introduction for you, we will contact you on WhatsApp.
              </p>
              <div className="pt-2 border-t border-amber-200/60 flex items-center gap-2 text-[0.75rem] text-stone-500">
                <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Your information remains strictly private and is never published on any public website.</span>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <a
                href={getWhatsAppSupportUrl(
                  `Hello MySoulmates Team, my name is ${memberName}. I have completed my confidential profile form under the ${planName} plan.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-emerald-300" />
                <span>Chat with the matchmaking desk on WhatsApp</span>
              </a>

              {/* Telegram Community Secondary Button */}
              <div className="space-y-2 pt-1">
                <a
                  href={TELEGRAM_COMMUNITY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-800 font-semibold text-xs transition-colors cursor-pointer shadow-sm"
                >
                  <Send className="w-4 h-4 text-[#229ED9]" />
                  <span>Join our community on Telegram</span>
                </a>
                <p className="text-[0.75rem] text-stone-500 leading-relaxed text-center px-1">
                  Optional. Please never share your phone number, photos or personal details in the group.
                </p>
              </div>

              <Link
                to="/"
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-stone-200 text-stone-700 font-semibold text-xs hover:bg-stone-50 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return to Homepage</span>
              </Link>
            </div>
          </div>

          {/* STAGE 8B: Your introductions section */}
          <MemberMatchesSection
            token={token || ''}
            viewerFirstName={memberName}
          />

          {/* STAGE 10A: Member login card */}
          {token && (
            <div className="mt-8">
              <MemberLoginCard token={token} />
            </div>
          )}
        </main>

        <footer className="py-6 text-center text-xs text-stone-400 border-t border-stone-200 bg-white">
          <div className="max-w-4xl mx-auto px-5 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
            <div className="flex items-center gap-3">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-stone-600">
                {SUPPORT_EMAIL}
              </a>
              <span>·</span>
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-stone-600"
              >
                Telegram
              </a>
              <span>·</span>
              <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
                Privacy Policy
              </Link>
              <span>·</span>
              <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
                Terms of Service
              </Link>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 4: THE 3-STEP PROFILE FORM
  // -------------------------------------------------------------
  const firstName = statusData?.first_name || 'Member';
  const planName = statusData?.plan_name || 'Membership';
  const bioLength = formData.bio.trim().length;

  return (
    <div className="min-h-svh bg-ivory flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-ivory/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-3xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200">
              <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-display text-xl font-bold text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans ml-1">.com.ng</span>
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-block text-xs font-medium text-stone-500">
              {planName}
            </span>
            <a
              href={getWhatsAppSupportUrl('Hello MySoulmates Team, I have a question while filling my profile form.')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-stone-700 hover:text-rose-900 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>Need Help?</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-2xl mx-auto w-full px-5 sm:px-6 py-8 sm:py-12 flex-1">
        {/* Progress Bar & Step Tracker */}
        <div className="mb-8 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-rose-900 uppercase tracking-wider">
              Step {currentStep} of 3:{' '}
              {currentStep === 1
                ? 'About You'
                : currentStep === 2
                ? 'Your Life & Story'
                : 'Partner & Photos'}
            </span>
            <span className="text-stone-400 font-mono">
              {currentStep === 1 ? '33%' : currentStep === 2 ? '66%' : '100%'}
            </span>
          </div>

          <div className="h-2 w-full bg-stone-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-rose-900 transition-all duration-300 ease-out"
              style={{
                width: currentStep === 1 ? '33%' : currentStep === 2 ? '66%' : '100%'
              }}
            />
          </div>
        </div>

        {/* Form Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-sm space-y-6"
        >
          {/* Submission / Overall Error Banner */}
          {submitError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-1" />
              <div className="space-y-1">
                <p className="font-semibold text-rose-950">Notice</p>
                <p className="leading-relaxed">{submitError}</p>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 1: ABOUT YOU */}
          {/* ========================================================================= */}
          {currentStep === 1 && (
            <div className="space-y-6">
              <div className="border-b border-stone-100 pb-4">
                <h2 className="font-display text-2xl font-bold text-stone-950">
                  Welcome, {firstName}
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 mt-1">
                  Tell us your essential details. These help our matchmaking desk understand your background for introductions.
                </p>
              </div>

              {/* Full Name */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Full Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={formData.full_name}
                  onChange={e => handleInputChange('full_name', e.target.value)}
                  placeholder="e.g. Chinelo Adebayo"
                  className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                    errors.full_name ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                  }`}
                />
                {errors.full_name && (
                  <p className="text-xs text-rose-600">{errors.full_name}</p>
                )}
              </div>

              {/* Age and Gender */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Age <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={21}
                    max={70}
                    value={formData.age}
                    onChange={e => handleInputChange('age', e.target.value ? Number(e.target.value) : '')}
                    placeholder="21 - 70"
                    className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                      errors.age ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  />
                  {errors.age && <p className="text-xs text-rose-600">{errors.age}</p>}
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    I am a <span className="text-rose-600">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleInputChange('gender', 'woman')}
                      className={`py-3 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        formData.gender === 'woman'
                          ? 'border-rose-900 bg-rose-900 text-white shadow-sm'
                          : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700'
                      }`}
                    >
                      Woman
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInputChange('gender', 'man')}
                      className={`py-3 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        formData.gender === 'man'
                          ? 'border-rose-900 bg-rose-900 text-white shadow-sm'
                          : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700'
                      }`}
                    >
                      Man
                    </button>
                  </div>
                  {errors.gender && <p className="text-xs text-rose-600">{errors.gender}</p>}
                </div>
              </div>

              {/* State of Origin and State of Residence */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    State of Origin <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.state_of_origin}
                    onChange={e => handleInputChange('state_of_origin', e.target.value)}
                    className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                      errors.state_of_origin ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  >
                    <option value="">Select state of origin</option>
                    {NIGERIAN_STATES.map(st => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  {errors.state_of_origin && (
                    <p className="text-xs text-rose-600">{errors.state_of_origin}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    State of Residence <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.state_of_residence}
                    onChange={e => {
                      const val = e.target.value;
                      handleInputChange('state_of_residence', val);
                      if (val !== 'Outside Nigeria') {
                        handleInputChange('country_of_residence', 'Nigeria');
                      } else {
                        handleInputChange('country_of_residence', '');
                      }
                    }}
                    className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                      errors.state_of_residence ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  >
                    <option value="">Select residence location</option>
                    {RESIDENCE_OPTIONS.map(st => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  {errors.state_of_residence && (
                    <p className="text-xs text-rose-600">{errors.state_of_residence}</p>
                  )}
                </div>
              </div>

              {/* Country of Residence if outside Nigeria */}
              {formData.state_of_residence === 'Outside Nigeria' && (
                <div className="space-y-2 p-4 rounded-xl bg-amber-50/60 border border-amber-200">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Country of Residence <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={formData.country_of_residence}
                    onChange={e => handleInputChange('country_of_residence', e.target.value)}
                    placeholder="e.g. United Kingdom, Canada, United States, UAE"
                    className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                      errors.country_of_residence ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  />
                  {errors.country_of_residence && (
                    <p className="text-xs text-rose-600">{errors.country_of_residence}</p>
                  )}
                </div>
              )}

              {/* Genotype and Religion */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Genotype <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.genotype}
                    onChange={e => handleInputChange('genotype', e.target.value)}
                    className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                      errors.genotype ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  >
                    <option value="">Select genotype</option>
                    {GENOTYPE_OPTIONS.map(gt => (
                      <option key={gt} value={gt}>
                        {gt}
                      </option>
                    ))}
                  </select>
                  {errors.genotype && (
                    <p className="text-xs text-rose-600">{errors.genotype}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Religion <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.religion}
                    onChange={e => handleInputChange('religion', e.target.value)}
                    className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                      errors.religion ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                    }`}
                  >
                    <option value="">Select religion</option>
                    {RELIGION_OPTIONS.map(r => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  {errors.religion && (
                    <p className="text-xs text-rose-600">{errors.religion}</p>
                  )}
                </div>
              </div>

              {/* Denomination (Optional) */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Denomination / Branch{' '}
                  <span className="text-stone-400 font-normal lowercase">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={formData.denomination}
                  onChange={e => handleInputChange('denomination', e.target.value)}
                  placeholder="e.g. Anglican, Catholic, Pentecostal, Sunni, etc."
                  className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                />
                {errors.denomination && (
                  <p className="text-xs text-rose-600">{errors.denomination}</p>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 2: YOUR LIFE & STORY */}
          {/* ========================================================================= */}
          {currentStep === 2 && (
            <div className="space-y-6">
              <div className="border-b border-stone-100 pb-4">
                <h2 className="font-display text-2xl font-bold text-stone-950">
                  Your Life & Story
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 mt-1">
                  Share who you are, what you do, and what you value in life.
                </p>
              </div>

              {/* Education */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Highest Level of Education <span className="text-rose-600">*</span>
                </label>
                <select
                  value={formData.education}
                  onChange={e => handleInputChange('education', e.target.value)}
                  className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                    errors.education ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                  }`}
                >
                  <option value="">Select education</option>
                  {EDUCATION_OPTIONS.map(ed => (
                    <option key={ed} value={ed}>
                      {ed}
                    </option>
                  ))}
                </select>
                {errors.education && (
                  <p className="text-xs text-rose-600">{errors.education}</p>
                )}
              </div>

              {/* Occupation */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Occupation / Career Field <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={formData.occupation}
                  onChange={e => handleInputChange('occupation', e.target.value)}
                  placeholder="e.g. Senior Software Engineer, Pharmacist, Business Owner"
                  className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 ${
                    errors.occupation ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                  }`}
                />
                {errors.occupation && (
                  <p className="text-xs text-rose-600">{errors.occupation}</p>
                )}
              </div>

              {/* Short Bio */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    About You (Short Bio) <span className="text-rose-600">*</span>
                  </label>
                  <span
                    className={`text-xs font-mono ${
                      bioLength < 50 || bioLength > 600
                        ? 'text-rose-700 font-semibold'
                        : 'text-stone-500'
                    }`}
                  >
                    {bioLength} / 600 chars (min 50)
                  </span>
                </div>
                <textarea
                  rows={5}
                  maxLength={600}
                  value={formData.bio}
                  onChange={e => handleInputChange('bio', e.target.value)}
                  placeholder="Introduce yourself, your daily rhythm, personal values, and what a wholesome marriage means to you."
                  className={`w-full px-4 py-3 rounded-xl border text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 leading-relaxed ${
                    errors.bio ? 'border-rose-400 bg-rose-50/30' : 'border-stone-200'
                  }`}
                />
                <div className="flex items-center gap-2 text-[0.75rem] text-stone-500">
                  <Info className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <span>Write in your own words. No phone numbers or social media handles.</span>
                </div>
                {errors.bio && <p className="text-xs text-rose-600">{errors.bio}</p>}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 3: PARTNER PREFERENCES + PHOTOS + CONSENT */}
          {/* ========================================================================= */}
          {currentStep === 3 && (
            <div className="space-y-6">
              <div className="border-b border-stone-100 pb-4">
                <h2 className="font-display text-2xl font-bold text-stone-950">
                  Partner Preferences & Photos
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 mt-1">
                  Specify what you are seeking in a spouse and upload your clear, recent photographs.
                </p>
              </div>

              {/* Partner Age Range */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Preferred Partner Age Range <span className="text-rose-600">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3 items-center">
                  <div>
                    <input
                      type="number"
                      min={21}
                      max={70}
                      value={formData.partner_preferences.age_min}
                      onChange={e =>
                        handlePartnerPrefChange(
                          'age_min',
                          e.target.value ? Number(e.target.value) : ''
                        )
                      }
                      placeholder="Min age (e.g. 25)"
                      className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                    />
                  </div>
                  <div>
                    <input
                      type="number"
                      min={21}
                      max={70}
                      value={formData.partner_preferences.age_max}
                      onChange={e =>
                        handlePartnerPrefChange(
                          'age_max',
                          e.target.value ? Number(e.target.value) : ''
                        )
                      }
                      placeholder="Max age (e.g. 35)"
                      className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                    />
                  </div>
                </div>
                {(errors.partner_age_min ||
                  errors.partner_age_max ||
                  errors.partner_age_range) && (
                  <p className="text-xs text-rose-600">
                    {errors.partner_age_min ||
                      errors.partner_age_max ||
                      errors.partner_age_range}
                  </p>
                )}
              </div>

              {/* Religion Preference and Location Preference */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Faith Preference <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.partner_preferences.religion_pref}
                    onChange={e =>
                      handlePartnerPrefChange(
                        'religion_pref',
                        e.target.value as 'same' | 'any'
                      )
                    }
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                  >
                    {RELIGION_PREFERENCES.map(rp => (
                      <option key={rp.value} value={rp.value}>
                        {rp.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Location Preference <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.partner_preferences.location_pref}
                    onChange={e =>
                      handlePartnerPrefChange(
                        'location_pref',
                        e.target.value as any
                      )
                    }
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                  >
                    {LOCATION_PREFERENCES.map(lp => (
                      <option key={lp.value} value={lp.value}>
                        {lp.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Genotype Compatibility Required */}
              <div className="space-y-2 p-4 rounded-xl bg-stone-50 border border-stone-200">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.partner_preferences.genotype_compatibility_required}
                    onChange={e =>
                      handlePartnerPrefChange(
                        'genotype_compatibility_required',
                        e.target.checked
                      )
                    }
                    className="mt-1 w-4 h-4 rounded text-rose-900 focus:ring-rose-900 border-stone-300"
                  />
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-stone-900">
                      Strict Genotype Medical Compatibility Required
                    </span>
                    <p className="text-[0.75rem] text-stone-500 leading-relaxed">
                      Recommended for genetic safety (e.g. carriers AS/AC only matched with AA to prevent SS).
                    </p>
                  </div>
                </label>
              </div>

              {/* Partner Notes (Optional) */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Additional Partner Qualities{' '}
                  <span className="text-stone-400 font-normal lowercase">(optional, max 300)</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={formData.partner_preferences.notes}
                  onChange={e => handlePartnerPrefChange('notes', e.target.value)}
                  placeholder="e.g. Someone calm, family-oriented, ambitious, or open to relocating."
                  className="w-full px-4 py-3 rounded-xl border border-stone-200 text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                />
                {errors.partner_notes && (
                  <p className="text-xs text-rose-600">{errors.partner_notes}</p>
                )}
              </div>

              {/* Photo Upload Section */}
              <div className="space-y-3 pt-2 border-t border-stone-100">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                      Photographs <span className="text-rose-600">*</span>
                    </label>
                    <p className="text-[0.75rem] text-stone-500">
                      1 required, up to 3. Clear, recent headshot or modest portrait. (Auto-resized for privacy).
                    </p>
                  </div>
                  <span className="text-xs font-mono text-stone-500">
                    {photos.length} / 3
                  </span>
                </div>

                {/* Previews Grid */}
                <div className="grid grid-cols-3 gap-3">
                  {photos.map((photo, index) => (
                    <div
                      key={photo.id}
                      className="relative rounded-xl overflow-hidden border border-stone-200 aspect-square bg-stone-100 group shadow-sm"
                    >
                      <img
                        src={photo.previewUrl}
                        alt={`Photo ${index + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(photo.id)}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-stone-900/80 hover:bg-rose-900 text-white flex items-center justify-center transition-colors shadow-md cursor-pointer"
                        title="Remove photo"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <span className="absolute bottom-1.5 left-1.5 text-[0.75rem] font-medium bg-black/60 text-white px-2 py-1 rounded backdrop-blur-sm">
                        {index === 0 ? 'Primary' : `Photo ${index + 1}`}
                      </span>
                    </div>
                  ))}

                  {/* Add Slot */}
                  {photos.length < 3 && (
                    <button
                      type="button"
                      disabled={isProcessingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl border-2 border-dashed border-stone-200 hover:border-rose-800/60 aspect-square flex flex-col items-center justify-center gap-2 text-stone-500 hover:text-rose-900 hover:bg-stone-50 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-5 h-5" />
                      <span className="text-[0.75rem] font-semibold">
                        {isProcessingPhoto ? 'Optimizing…' : 'Add Photo'}
                      </span>
                    </button>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handlePhotoSelect}
                  className="hidden"
                />

                {photoError && <p className="text-xs text-rose-600">{photoError}</p>}
                {errors.photos && <p className="text-xs text-rose-600">{errors.photos}</p>}
              </div>

              {/* Required Legal and Truthfulness Consents */}
              <div className="space-y-3 pt-3 border-t border-stone-100">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.consent_truthful}
                    onChange={e => handleInputChange('consent_truthful', e.target.checked)}
                    className="mt-1 w-4 h-4 rounded text-rose-900 focus:ring-rose-900 border-stone-300"
                  />
                  <span className="text-xs text-stone-700 leading-snug">
                    I confirm my details are true and I am 21 or older.{' '}
                    <span className="text-rose-600">*</span>
                  </span>
                </label>
                {errors.consent_truthful && (
                  <p className="text-xs text-rose-600 pl-6">{errors.consent_truthful}</p>
                )}

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.consent_sharing}
                    onChange={e => handleInputChange('consent_sharing', e.target.checked)}
                    className="mt-1 w-4 h-4 rounded text-rose-900 focus:ring-rose-900 border-stone-300"
                  />
                  <span className="text-xs text-stone-700 leading-snug">
                    I have read the{' '}
                    <Link
                      to="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-rose-950 font-medium hover:text-rose-800"
                    >
                      Privacy Policy
                    </Link>{' '}
                    and{' '}
                    <Link
                      to="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-rose-950 font-medium hover:text-rose-800"
                    >
                      Terms
                    </Link>
                    , and I consent to MySoulmates reviewing my profile and sharing it with potential matches through the matchmaking desk.{' '}
                    <span className="text-rose-600">*</span>
                  </span>
                </label>
                {errors.consent_sharing && (
                  <p className="text-xs text-rose-600 pl-6">{errors.consent_sharing}</p>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* NAVIGATION BUTTONS */}
          {/* ========================================================================= */}
          <div className="pt-4 border-t border-stone-100 flex items-center justify-between gap-4">
            {currentStep > 1 ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleBack}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <div />
            )}

            {currentStep < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs sm:text-sm transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4 text-amber-300" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={isSubmitting}
                className={`inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl font-semibold text-xs sm:text-sm shadow-md transition-all cursor-pointer ${
                  isSubmitting
                    ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                    : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-95'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                    <span>{uploadProgressText || 'Submitting profile…'}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4 text-amber-300" />
                    <span>Submit Confidential Profile</span>
                  </>
                )}
              </button>
            )}
          </div>
        </form>

        {/* Security & Confidentiality Notice below form */}
        <div className="mt-8 text-center max-w-md mx-auto space-y-2 text-stone-500 text-xs">
          <div className="flex items-center justify-center gap-2 text-stone-700 font-medium">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            <span>Strict End-to-End Matchmaking Privacy</span>
          </div>
          <p className="leading-relaxed text-[0.75rem]">
            Your details are kept strictly offline from public search and are only handled by our human matchmaking team.
          </p>
        </div>

        {/* STAGE 10A: Member login card */}
        {token && (
          <div className="mt-8">
            <MemberLoginCard token={token} />
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="py-6 text-center text-xs text-stone-400 border-t border-stone-200 bg-white">
        <div className="max-w-4xl mx-auto px-5 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
          <div className="flex items-center gap-3">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-stone-600">
              {SUPPORT_EMAIL}
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-stone-600"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-stone-600">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
