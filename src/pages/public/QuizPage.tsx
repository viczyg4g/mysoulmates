import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Lock,
  Heart,
  AlertCircle,
  Clock,
  Sparkles,
  Shield,
  RotateCcw
} from 'lucide-react';
import { storageService } from '../../services/storage';
import { submitLead } from '../../services/leadService';
import { supabaseConfigError } from '../../lib/supabase';
import { validateAndNormalizeNigerianPhone } from '../../utils/phone';
import { QuizAnswers } from '../../types';
import { SUPPORT_EMAIL, TELEGRAM_COMMUNITY_URL } from '../../config';

type QuizStep =
  | 'q1_age'
  | 'q2_marital'
  | 'q3_timeline'
  | 'q4_tried'
  | 'q5_hardest'
  | 'q6_priorities'
  | 'q7_invest'
  | 'screen_married'
  | 'screen_exploring'
  | 'screen_not_invest'
  | 'lead_capture'
  | 'summary';

const VALID_STEPS: QuizStep[] = [
  'q1_age',
  'q2_marital',
  'q3_timeline',
  'q4_tried',
  'q5_hardest',
  'q6_priorities',
  'q7_invest',
  'screen_married',
  'screen_exploring',
  'screen_not_invest',
  'lead_capture',
  'summary'
];

export const QuizPage: React.FC = () => {
  const navigate = useNavigate();

  // Route guard: check seekingGender
  const seekingGender = storageService.getSeekingGender();

  useEffect(() => {
    if (!seekingGender) {
      navigate('/', { replace: true });
    }
  }, [seekingGender, navigate]);

  // Requirement 3: Never jump to summary by mistake.
  // Only render summary if leadSaved AND leadId AND firstName are present.
  const [step, setStep] = useState<QuizStep>(() => {
    if (storageService.isLeadSaved()) {
      return 'summary';
    }
    const savedStep = storageService.getCurrentStep();
    if (savedStep && savedStep !== 'summary' && VALID_STEPS.includes(savedStep as QuizStep)) {
      return savedStep as QuizStep;
    }
    return 'q1_age';
  });

  const [answers, setAnswers] = useState<QuizAnswers>(() => {
    if (storageService.isLeadSaved()) return {};
    return storageService.getQuizAnswers();
  });

  // Lead capture form state
  const [fullName, setFullName] = useState(() => storageService.getLead()?.full_name || '');
  const [whatsapp, setWhatsapp] = useState(() => storageService.getLead()?.whatsapp || '');
  const [email, setEmail] = useState(() => storageService.getLead()?.email || '');
  const [consent, setConsent] = useState(() => storageService.getLead()?.consent ?? false);

  // Form errors & submission states
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Sync state to storage
  useEffect(() => {
    if (!storageService.isLeadSaved()) {
      storageService.saveQuizAnswers(answers);
      storageService.saveCurrentStep(step);
    }
  }, [answers, step]);

  // Handle browser back button
  useEffect(() => {
    const handlePopState = () => {
      handleBack();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [step]);

  const getCurrentStepIndex = (): number => {
    switch (step) {
      case 'q1_age':
        return 1;
      case 'q2_marital':
        return 2;
      case 'q3_timeline':
        return 3;
      case 'q4_tried':
        return 4;
      case 'q5_hardest':
        return 5;
      case 'q6_priorities':
        return 6;
      case 'q7_invest':
        return 7;
      case 'lead_capture':
        return 8;
      case 'summary':
        return 8;
      default:
        return 1;
    }
  };

  /**
   * Requirement 7: Start Over
   * Clears quiz progress and returns to Question 1.
   */
  const handleStartOver = () => {
    if (seekingGender) {
      storageService.startFreshQuiz(seekingGender);
    }
    setAnswers({});
    setFullName('');
    setWhatsapp('');
    setEmail('');
    setConsent(false);
    setErrors({});
    setServerError(null);
    setStep('q1_age');
  };

  /**
   * Requirement 8: Back button behavior
   * From summary screen, it must return to landing page (not quiz form).
   */
  const handleBack = () => {
    setServerError(null);
    setErrors({});

    if (step === 'summary') {
      navigate('/');
      return;
    }

    switch (step) {
      case 'q1_age':
        navigate('/');
        break;
      case 'q2_marital':
        setStep('q1_age');
        break;
      case 'q3_timeline':
        setStep('q2_marital');
        break;
      case 'q4_tried':
        setStep('q3_timeline');
        break;
      case 'q5_hardest':
        setStep('q4_tried');
        break;
      case 'q6_priorities':
        setStep('q5_hardest');
        break;
      case 'q7_invest':
        setStep('q6_priorities');
        break;
      case 'screen_married':
        setStep('q2_marital');
        break;
      case 'screen_exploring':
        setStep('q3_timeline');
        break;
      case 'screen_not_invest':
        setStep('q7_invest');
        break;
      case 'lead_capture':
        setStep('q7_invest');
        break;
      default:
        navigate('/');
    }
  };

  // Q1: Age range
  const handleSelectAge = (val: string) => {
    setAnswers(prev => ({ ...prev, age_range: val }));
    setStep('q2_marital');
  };

  // Q2: Marital status
  const handleSelectMarital = (val: string) => {
    setAnswers(prev => ({ ...prev, marital_status: val }));
    if (val === 'Married') {
      setStep('screen_married');
    } else {
      setStep('q3_timeline');
    }
  };

  // Q3: Timeline
  const handleSelectTimeline = (val: string) => {
    setAnswers(prev => ({ ...prev, timeline: val }));
    if (val === 'Just exploring') {
      setStep('screen_exploring');
    } else {
      setStep('q4_tried');
    }
  };

  // Q4: What have you tried so far (multi-select)
  const toggleTriedMethod = (val: string) => {
    const current = answers.tried || [];
    let updated: string[];
    if (val === 'Nothing yet') {
      updated = current.includes('Nothing yet') ? [] : ['Nothing yet'];
    } else {
      const filtered = current.filter(item => item !== 'Nothing yet');
      if (filtered.includes(val)) {
        updated = filtered.filter(item => item !== val);
      } else {
        updated = [...filtered, val];
      }
    }
    setAnswers(prev => ({ ...prev, tried: updated }));
  };

  const handleNextTried = () => {
    if (!answers.tried || answers.tried.length === 0) {
      setErrors({ tried: 'Please select at least one option to continue.' });
      return;
    }
    setErrors({});
    setStep('q5_hardest');
  };

  // Q5: What has been hardest (single select, auto-advance)
  const handleSelectHardest = (val: string) => {
    setAnswers(prev => ({ ...prev, hardest: val }));
    setStep('q6_priorities');
  };

  // Q6: Partner priorities (multi-select, max 3)
  const togglePriority = (val: string) => {
    const current = answers.partner_priorities || [];
    let updated: string[];
    if (current.includes(val)) {
      updated = current.filter(item => item !== val);
      setErrors({});
    } else {
      if (current.length >= 3) {
        setErrors({ priorities: 'You can select a maximum of 3 priorities.' });
        return;
      }
      updated = [...current, val];
      setErrors({});
    }
    setAnswers(prev => ({ ...prev, partner_priorities: updated }));
  };

  const handleNextPriorities = () => {
    const current = answers.partner_priorities || [];
    if (current.length === 0) {
      setErrors({ priorities: 'Please select at least 1 priority (up to 3).' });
      return;
    }
    setErrors({});
    setStep('q7_invest');
  };

  // Q7: Ready to invest
  const handleSelectInvest = (val: string) => {
    setAnswers(prev => ({ ...prev, readiness: val }));
    if (val === 'Not yet') {
      setStep('screen_not_invest');
    } else {
      setStep('lead_capture');
    }
  };

  // Lead Submission
  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    // Requirement 4: Prevent duplicate submission
    if (isSubmitting || storageService.isLeadSaved()) {
      setStep('summary');
      return;
    }

    const newErrors: { [key: string]: string } = {};

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      newErrors.fullName = 'Please enter your full name.';
    } else if (trimmedName.length < 2) {
      newErrors.fullName = 'Full name must be at least 2 characters.';
    } else if (trimmedName.length > 100) {
      newErrors.fullName = 'Full name must not exceed 100 characters.';
    }

    const phoneValidation = validateAndNormalizeNigerianPhone(whatsapp);
    if (!phoneValidation.isValid) {
      newErrors.whatsapp = phoneValidation.error || 'Please enter a valid Nigerian WhatsApp number.';
    }

    if (email && email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        newErrors.email = 'Please enter a valid email address.';
      }
    }

    if (!consent) {
      newErrors.consent = 'You must agree to be contacted on WhatsApp and acknowledge the Privacy Policy.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const utm = storageService.getUtm();
      const res = await submitLead({
        fullName: trimmedName,
        whatsapp: phoneValidation.normalized,
        email: email ? email.trim() : null,
        consent: true,
        seekingGender: seekingGender || 'husband',
        quizAnswers: answers,
        utm
      });

      if (res.success) {
        setStep('summary');
      } else {
        setServerError(res.error || 'Could not save your details securely. Please try again.');
      }
    } catch (err: any) {
      setServerError('An unexpected network error occurred. Please tap to retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleContinueToPayment = () => {
    navigate('/payment');
  };

  const seekingLabel = seekingGender === 'husband' ? 'husband' : 'wife';
  const progressPercent = Math.round((getCurrentStepIndex() / 8) * 100);

  // If Supabase credentials are missing, render developer alert
  if (supabaseConfigError) {
    return (
      <div className="min-h-screen bg-[#FAF7F5] flex flex-col items-center justify-center p-6 text-stone-900">
        <div className="max-w-md w-full bg-white rounded-2xl p-6 sm:p-8 border border-rose-300 shadow-lg space-y-4 text-left">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-800 flex items-center justify-center">
            <AlertCircle className="w-6 h-6 text-rose-700" />
          </div>
          <h1 className="font-serif text-xl font-bold text-stone-950">
            Supabase Configuration Required
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            {supabaseConfigError}
          </p>
          <div className="bg-stone-50 p-3 rounded-lg border border-stone-200 text-xs font-mono text-stone-700 space-y-1">
            <p>VITE_SUPABASE_URL</p>
            <p>VITE_SUPABASE_ANON_KEY</p>
          </div>
          <p className="text-xs text-stone-500">
            Please add these to your environment variables or local <code>.env</code> file.
          </p>
        </div>
      </div>
    );
  }

  // Determine real first name for greeting
  const resolvedFirstName =
    storageService.getFirstName() ||
    (fullName.trim() ? fullName.trim().split(' ')[0] : 'there');

  const resolvedTimeline =
    storageService.getSummaryData()?.timeline || answers.timeline || 'Within 6 to 18 months';

  const resolvedHardest =
    storageService.getSummaryData()?.hardest || answers.hardest || 'Finding serious individuals';

  return (
    <div className="min-h-screen bg-[#FAF7F5] flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      {/* Top Bar for Quiz */}
      <header className="sticky top-0 z-30 bg-[#FAF7F5]/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-2xl mx-auto px-4 h-14 sm:h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-900 py-1.5 px-2 rounded-lg hover:bg-stone-200/50 transition-colors cursor-pointer"
            aria-label="Previous step"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <Link to="/" className="flex items-center gap-1.5">
            <div className="w-6 h-6 rounded-md bg-rose-900 flex items-center justify-center text-amber-200">
              <Heart className="w-3.5 h-3.5 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-serif text-lg font-bold text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans ml-0.5">.com.ng</span>
            </span>
          </Link>

          <div className="flex items-center gap-3">
            {/* Requirement 7: Start over text link on every quiz screen */}
            <button
              type="button"
              onClick={handleStartOver}
              className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-rose-900 transition-colors cursor-pointer"
              title="Clear progress and restart quiz"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Start over</span>
            </button>

            <div className="text-xs font-mono font-medium text-stone-500 tabular-nums">
              {step !== 'summary' && !step.startsWith('screen_')
                ? `${getCurrentStepIndex()}/8`
                : 'Matchmaking'}
            </div>
          </div>
        </div>

        {/* Linear Progress Bar */}
        {step !== 'summary' && !step.startsWith('screen_') && (
          <div className="w-full bg-stone-200 h-1">
            <div
              className="bg-rose-900 h-1 transition-all duration-300 ease-out"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </header>

      {/* Main Interactive Quiz Form */}
      <main className="flex-1 max-w-xl mx-auto w-full px-4 py-6 sm:py-10 flex flex-col justify-center">
        {/* ========================================================================= */}
        {/* Q1: AGE RANGE */}
        {/* ========================================================================= */}
        {step === 'q1_age' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Question 1 of 7
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                What is your age range?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                This helps us calibrate compatible age brackets for your prospective {seekingLabel}.
              </p>
            </div>

            <div className="space-y-3">
              {['21-25', '26-30', '31-35', '36-40', '41+'].map(option => (
                <button
                  key={option}
                  type="button"
                  onClick={() => handleSelectAge(option)}
                  className={`w-full p-4 rounded-xl text-left font-semibold text-base flex items-center justify-between border transition-all cursor-pointer ${
                    answers.age_range === option
                      ? 'bg-rose-900 text-white border-rose-950 shadow-md'
                      : 'bg-white hover:bg-stone-50 text-stone-900 border-stone-200 shadow-sm hover:border-stone-300 active:scale-[0.99]'
                  }`}
                >
                  <span>{option} years old</span>
                  <ArrowRight
                    className={`w-5 h-5 ${
                      answers.age_range === option ? 'text-amber-300' : 'text-stone-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Q2: MARITAL STATUS */}
        {/* ========================================================================= */}
        {step === 'q2_marital' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Question 2 of 7
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                What is your current marital status?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                We maintain an intentional community built on total transparency.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { label: 'Single (never married)', val: 'Single (never married)' },
                { label: 'Divorced', val: 'Divorced' },
                { label: 'Widowed', val: 'Widowed' },
                { label: 'Married', val: 'Married' }
              ].map(item => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => handleSelectMarital(item.val)}
                  className={`w-full p-4 rounded-xl text-left font-semibold text-base flex items-center justify-between border transition-all cursor-pointer ${
                    answers.marital_status === item.val
                      ? 'bg-rose-900 text-white border-rose-950 shadow-md'
                      : 'bg-white hover:bg-stone-50 text-stone-900 border-stone-200 shadow-sm hover:border-stone-300 active:scale-[0.99]'
                  }`}
                >
                  <span>{item.label}</span>
                  <ArrowRight
                    className={`w-5 h-5 ${
                      answers.marital_status === item.val ? 'text-amber-300' : 'text-stone-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* POLITE DISQUALIFICATION SCREEN: MARRIED */}
        {step === 'screen_married' && (
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-5 text-center">
            <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-800 mx-auto flex items-center justify-center">
              <Shield className="w-7 h-7 text-amber-700" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-mono font-bold text-amber-800 uppercase tracking-wider">
                Service Standards
              </span>
              <h2 className="font-serif text-2xl font-bold text-stone-950">
                MySoulmates is for unmarried members only
              </h2>
            </div>

            <p className="text-sm text-stone-600 leading-relaxed max-w-md mx-auto">
              Our service is built exclusively for individuals who are single, divorced, or widowed
              and seeking marriage. We do not accommodate currently married individuals. No lead data
              has been recorded.
            </p>

            <div className="pt-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setStep('q2_marital')}
                className="w-full py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-sm shadow transition-colors cursor-pointer"
              >
                Change my answer
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="w-full py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold text-xs transition-colors cursor-pointer"
              >
                Return to homepage
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Q3: TIMELINE */}
        {/* ========================================================================= */}
        {step === 'q3_timeline' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Question 3 of 7
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                How soon do you want to be married?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                Timeline alignment ensures both individuals are ready for matrimonial commitment.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { label: 'Within 6 months', val: 'Within 6 months' },
                { label: '6 to 12 months', val: '6 to 12 months' },
                { label: '12 to 18 months', val: '12 to 18 months' },
                { label: 'Just exploring', val: 'Just exploring' }
              ].map(item => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => handleSelectTimeline(item.val)}
                  className={`w-full p-4 rounded-xl text-left font-semibold text-base flex items-center justify-between border transition-all cursor-pointer ${
                    answers.timeline === item.val
                      ? 'bg-rose-900 text-white border-rose-950 shadow-md'
                      : 'bg-white hover:bg-stone-50 text-stone-900 border-stone-200 shadow-sm hover:border-stone-300 active:scale-[0.99]'
                  }`}
                >
                  <span>{item.label}</span>
                  <ArrowRight
                    className={`w-5 h-5 ${
                      answers.timeline === item.val ? 'text-amber-300' : 'text-stone-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FRIENDLY PAUSE SCREEN: JUST EXPLORING */}
        {step === 'screen_exploring' && (
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-5 text-center">
            <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-700 mx-auto flex items-center justify-center">
              <Clock className="w-7 h-7 text-amber-700" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-mono font-bold text-amber-800 uppercase tracking-wider">
                Timing Matters
              </span>
              <h2 className="font-serif text-2xl font-bold text-stone-950">
                MySoulmates is built for people ready within 18 months
              </h2>
            </div>

            <p className="text-sm text-stone-600 leading-relaxed max-w-md mx-auto">
              Our members invest their resources because they are prepared to settle down within 6 to 18 months.
              You are warmly welcome to return when the timing is right for you. No lead data has been saved.
            </p>

            <div className="pt-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setStep('q3_timeline')}
                className="w-full py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-sm shadow transition-colors cursor-pointer"
              >
                Change my answer
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="w-full py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold text-xs transition-colors cursor-pointer"
              >
                Return to homepage
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Q4: WHAT HAVE YOU TRIED SO FAR (MULTI-SELECT) */}
        {/* ========================================================================= */}
        {step === 'q4_tried' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Question 4 of 7
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                What have you tried so far?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                Select all that apply to help us understand your experience.
              </p>
            </div>

            {errors.tried && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{errors.tried}</span>
              </div>
            )}

            <div className="space-y-2.5">
              {[
                'Church or family introductions',
                'Friends',
                'Dating apps',
                'Social media',
                'Nothing yet'
              ].map(opt => {
                const isSelected = (answers.tried || []).includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleTriedMethod(opt)}
                    className={`w-full p-4 rounded-xl text-left font-medium text-sm sm:text-base flex items-center justify-between border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-rose-900 text-white border-rose-950 shadow-sm'
                        : 'bg-white hover:bg-stone-50 text-stone-800 border-stone-200'
                    }`}
                  >
                    <span>{opt}</span>
                    <div
                      className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                        isSelected
                          ? 'bg-amber-300 border-amber-300 text-rose-950'
                          : 'border-stone-300 bg-stone-50'
                      }`}
                    >
                      {isSelected && <CheckCircle2 className="w-4 h-4 stroke-[3]" />}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleNextTried}
              className="w-full py-3.5 px-5 rounded-xl bg-stone-950 hover:bg-stone-900 text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4 text-amber-300" />
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Q5: WHAT HAS BEEN HARDEST (SINGLE SELECT, AUTO-ADVANCE) */}
        {/* ========================================================================= */}
        {step === 'q5_hardest' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Question 5 of 7
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                What has been hardest in your search?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                Choose the primary challenge you want us to help solve.
              </p>
            </div>

            <div className="space-y-3">
              {[
                'People who are not serious',
                'Fear of choosing the wrong person',
                'No time',
                'Pressure from family or age',
                'Fear of scams'
              ].map(opt => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleSelectHardest(opt)}
                  className={`w-full p-4 rounded-xl text-left font-semibold text-sm sm:text-base flex items-center justify-between border transition-all cursor-pointer ${
                    answers.hardest === opt
                      ? 'bg-rose-900 text-white border-rose-950 shadow-md'
                      : 'bg-white hover:bg-stone-50 text-stone-900 border-stone-200 shadow-sm hover:border-stone-300 active:scale-[0.99]'
                  }`}
                >
                  <span>{opt}</span>
                  <ArrowRight
                    className={`w-5 h-5 ${
                      answers.hardest === opt ? 'text-amber-300' : 'text-stone-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Q6: PARTNER PRIORITIES (MULTI-SELECT, MAX 3) */}
        {/* ========================================================================= */}
        {step === 'q6_priorities' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                  Question 6 of 7
                </span>
                <span className="text-xs font-mono font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
                  Selected: {(answers.partner_priorities || []).length}/3
                </span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                What matters most in a partner?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                Select up to 3 core priorities for your partner search.
              </p>
            </div>

            {errors.priorities && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{errors.priorities}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                'Faith',
                'Genotype compatibility',
                'Character',
                'Financial stability',
                'Family values',
                'Location'
              ].map(opt => {
                const isSelected = (answers.partner_priorities || []).includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => togglePriority(opt)}
                    className={`p-3.5 rounded-xl text-left font-medium text-sm flex items-center justify-between border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-rose-900 text-white border-rose-950 shadow-sm'
                        : 'bg-white hover:bg-stone-50 text-stone-800 border-stone-200'
                    }`}
                  >
                    <span>{opt}</span>
                    <div
                      className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                        isSelected
                          ? 'bg-amber-300 border-amber-300 text-rose-950'
                          : 'border-stone-300 bg-stone-50'
                      }`}
                    >
                      {isSelected && <CheckCircle2 className="w-4 h-4 stroke-[3]" />}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleNextPriorities}
              className="w-full py-3.5 px-5 rounded-xl bg-stone-950 hover:bg-stone-900 text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4 text-amber-300" />
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* Q7: ARE YOU READY TO INVEST */}
        {/* ========================================================================= */}
        {step === 'q7_invest' && (
          <div className="space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Question 7 of 7
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 leading-tight">
                Are you ready to invest in finding a spouse?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                Paid membership shows commitment and filters out non-serious applicants.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { label: 'Yes, I am ready now', val: 'Yes, I am ready now' },
                { label: 'I want to see the plans first', val: 'I want to see the plans first' },
                { label: 'Not yet', val: 'Not yet' }
              ].map(item => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => handleSelectInvest(item.val)}
                  className={`w-full p-4 rounded-xl text-left font-semibold text-base flex items-center justify-between border transition-all cursor-pointer ${
                    answers.readiness === item.val
                      ? 'bg-rose-900 text-white border-rose-950 shadow-md'
                      : 'bg-white hover:bg-stone-50 text-stone-900 border-stone-200 shadow-sm hover:border-stone-300 active:scale-[0.99]'
                  }`}
                >
                  <span>{item.label}</span>
                  <ArrowRight
                    className={`w-5 h-5 ${
                      answers.readiness === item.val ? 'text-amber-300' : 'text-stone-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FRIENDLY PAUSE SCREEN: NOT YET */}
        {step === 'screen_not_invest' && (
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-5 text-center">
            <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-700 mx-auto flex items-center justify-center">
              <Clock className="w-7 h-7 text-amber-700" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-mono font-bold text-amber-800 uppercase tracking-wider">
                We Understand
              </span>
              <h2 className="font-serif text-2xl font-bold text-stone-950">
                Take your time to prepare
              </h2>
            </div>

            <p className="text-sm text-stone-600 leading-relaxed max-w-md mx-auto">
              Matchmaking is an intentional investment. When you feel ready to take this step toward marriage,
              our doors will be open. You are welcome to return anytime. No lead data has been recorded.
            </p>

            <div className="pt-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setStep('q7_invest')}
                className="w-full py-3 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-sm shadow transition-colors cursor-pointer"
              >
                Change my answer
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="w-full py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold text-xs transition-colors cursor-pointer"
              >
                Return to homepage
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* LEAD CAPTURE SCREEN */}
        {/* ========================================================================= */}
        {step === 'lead_capture' && (
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-6">
            <div className="space-y-2 text-left">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-900 uppercase tracking-widest">
                <Lock className="w-3.5 h-3.5" />
                <span>Confidential Member Registration</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
                Where should we send your updates?
              </h1>
              <p className="text-xs sm:text-sm text-stone-600">
                We use WhatsApp for private communications. Your details are never published on an
                open directory.
              </p>
            </div>

            {serverError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-900 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p>{serverError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleLeadSubmit} className="space-y-4 text-left">
              {/* Full Name */}
              <div>
                <label
                  htmlFor="fullName"
                  className="block text-xs font-semibold text-stone-800 uppercase tracking-wider mb-1.5"
                >
                  Full Name <span className="text-rose-700">*</span>
                </label>
                <input
                  id="fullName"
                  type="text"
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  placeholder="e.g. Victor Okafor"
                  className={`w-full px-4 py-3 rounded-xl border text-sm sm:text-base text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 transition-all ${
                    errors.fullName
                      ? 'border-rose-400 focus:ring-rose-200'
                      : 'border-stone-300 focus:border-rose-900 focus:ring-rose-100'
                  }`}
                  disabled={isSubmitting}
                />
                {errors.fullName && (
                  <p className="text-xs text-rose-700 mt-1 font-medium">{errors.fullName}</p>
                )}
              </div>

              {/* WhatsApp Number */}
              <div>
                <label
                  htmlFor="whatsapp"
                  className="block text-xs font-semibold text-stone-800 uppercase tracking-wider mb-1.5"
                >
                  WhatsApp Number <span className="text-rose-700">*</span>
                </label>
                <input
                  id="whatsapp"
                  type="tel"
                  value={whatsapp}
                  onChange={e => setWhatsapp(e.target.value)}
                  placeholder="0803 123 4567 or +234 803 123 4567"
                  className={`w-full px-4 py-3 rounded-xl border text-sm sm:text-base text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 transition-all ${
                    errors.whatsapp
                      ? 'border-rose-400 focus:ring-rose-200'
                      : 'border-stone-300 focus:border-rose-900 focus:ring-rose-100'
                  }`}
                  disabled={isSubmitting}
                />
                <p className="text-[11px] text-stone-500 mt-1">
                  Accepts 0803..., +234803..., 234803... (normalized to 234XXXXXXXXXX).
                </p>
                {errors.whatsapp && (
                  <p className="text-xs text-rose-700 mt-1 font-medium">{errors.whatsapp}</p>
                )}
              </div>

              {/* Email Address (Optional) */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="email"
                    className="block text-xs font-semibold text-stone-800 uppercase tracking-wider"
                  >
                    Email Address <span className="text-stone-400 font-normal lowercase">(optional)</span>
                  </label>
                </div>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className={`w-full px-4 py-3 rounded-xl border text-sm sm:text-base text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 transition-all ${
                    errors.email
                      ? 'border-rose-400 focus:ring-rose-200'
                      : 'border-stone-300 focus:border-rose-900 focus:ring-rose-100'
                  }`}
                  disabled={isSubmitting}
                />
                {errors.email && (
                  <p className="text-xs text-rose-700 mt-1 font-medium">{errors.email}</p>
                )}
              </div>

              {/* Required Consent Checkbox */}
              <div className="pt-2">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={e => setConsent(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded border-stone-300 text-rose-900 focus:ring-rose-800"
                    disabled={isSubmitting}
                  />
                  <span className="text-xs text-stone-700 leading-relaxed">
                    I agree to be contacted on WhatsApp about my membership and I have read the{' '}
                    <Link
                      to="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-stone-400 text-rose-950 font-medium hover:text-rose-900"
                    >
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
                {errors.consent && (
                  <p className="text-xs text-rose-700 mt-1 font-medium">{errors.consent}</p>
                )}
              </div>

              {/* Submit CTA */}
              <div className="pt-3">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`w-full py-4 px-6 rounded-xl font-semibold text-sm sm:text-base flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer ${
                    isSubmitting
                      ? 'bg-rose-950/70 text-rose-200 cursor-not-allowed'
                      : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-[0.99]'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                      <span>Saving your profile safely...</span>
                    </>
                  ) : (
                    <>
                      <span>Submit & View Summary</span>
                      <ArrowRight className="w-4 h-4 text-amber-300" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ========================================================================= */}
        {/* PERSONALIZED SUMMARY SCREEN (ONLY REAL ANSWERS - NO FAKE URGENCY) */}
        {/* ========================================================================= */}
        {step === 'summary' && (
          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-md space-y-6">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
                Readiness Profile Complete
              </span>
              {/* Requirement 6: Real first name only, never Friend */}
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
                Welcome, {resolvedFirstName}
              </h1>
              <p className="text-xs sm:text-sm text-stone-600 max-w-sm mx-auto">
                Here is a summary of your profile criteria based exclusively on the answers you provided.
              </p>
            </div>

            {/* Requirement 6: Short summary built ONLY from timeline and hardest */}
            <div className="space-y-2.5 text-left text-xs sm:text-sm">
              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
                <span className="text-stone-500">Target Timeline:</span>
                <span className="font-semibold text-stone-900">{resolvedTimeline}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex flex-col gap-1">
                <span className="text-stone-500">Key Area We Will Help Solve:</span>
                <span className="font-semibold text-stone-900">
                  Overcoming &ldquo;{resolvedHardest}&rdquo;
                </span>
              </div>
            </div>

            {/* Requirement 6: Exact honest persuasion text */}
            <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200/80 text-left text-xs text-amber-950 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <Sparkles className="w-4 h-4 text-amber-700" />
                <span>Next: Membership Activation</span>
              </div>
              <p className="leading-relaxed text-stone-700">
                Membership shows you are serious about finding a spouse. Choose a plan to continue.
              </p>
            </div>

            <button
              type="button"
              onClick={handleContinueToPayment}
              className="w-full py-4 px-6 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-sm sm:text-base shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              <span>See membership plans</span>
              <ArrowRight className="w-4 h-4 text-amber-300" />
            </button>
          </div>
        )}
      </main>

      {/* Public footer */}
      <footer className="py-4 text-center text-xs text-stone-500 border-t border-stone-200/80 bg-stone-50/50">
        <div className="max-w-4xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>MySoulmates.com.ng · Confidential Matchmaking</span>
          <div className="flex items-center gap-3 text-[11px]">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-stone-800">
              {SUPPORT_EMAIL}
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-stone-800"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-stone-800">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-stone-800">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
