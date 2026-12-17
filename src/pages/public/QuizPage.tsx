import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Heart,
  AlertCircle,
  Clock,
  Shield,
  RotateCcw
} from 'lucide-react';
import { storageService } from '../../services/storage';
import { supabaseConfigError } from '../../lib/supabase';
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
  | 'screen_not_invest';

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
  'screen_not_invest'
];

/* ---------------------------------------------------------------------------
   Small presentational pieces. Every one of them reads tokens, so the quiz
   cannot drift from the rest of the product.
   ------------------------------------------------------------------------- */

const QuestionHeading: React.FC<{
  index: number;
  title: string;
  hint: string;
  meta?: React.ReactNode;
}> = ({ index, title, hint, meta }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <p className="eyebrow">Question {index} of 7</p>
      {meta}
    </div>
    <h1 className="font-display text-[clamp(1.55rem,4.8vw,2.05rem)] font-semibold leading-[1.15] tracking-[-0.02em] text-ink">
      {title}
    </h1>
    <p className="measure text-[0.875rem] leading-relaxed text-ink-muted">{hint}</p>
  </div>
);

const OptionRow: React.FC<{
  label: string;
  selected: boolean;
  onClick: () => void;
}> = ({ label, selected, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-md border px-4 py-4 text-left text-[0.875rem] font-semibold transition-[background-color,border-color,transform] duration-200 active:scale-[0.995] ${
      selected
        ? 'border-brand bg-brand text-white shadow-raise'
        : 'border-hairline bg-raised text-ink hover:border-hairline-strong hover:bg-ivory'
    }`}
  >
    <span>{label}</span>
    <ArrowRight
      className={`h-4 w-4 shrink-0 ${selected ? 'text-gold-soft' : 'text-ink-faint'}`}
    />
  </button>
);

const MultiRow: React.FC<{
  label: string;
  selected: boolean;
  onClick: () => void;
}> = ({ label, selected, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-md border px-4 py-4 text-left text-[0.875rem] font-medium transition-[background-color,border-color,transform] duration-200 active:scale-[0.995] ${
      selected
        ? 'border-brand bg-brand text-white shadow-raise'
        : 'border-hairline bg-raised text-ink hover:border-hairline-strong hover:bg-ivory'
    }`}
  >
    <span>{label}</span>
    <span
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-xs border transition-colors ${
        selected ? 'border-white bg-white text-brand' : 'border-hairline-strong bg-sunken'
      }`}
    >
      {selected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
    </span>
  </button>
);

const FieldError: React.FC<{ message?: string }> = ({ message }) =>
  message ? <p className="mt-2 text-[0.75rem] font-medium text-brand">{message}</p> : null;

const InlineNotice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p
    role="alert"
    className="flex items-start gap-2 rounded-sm bg-brand-soft px-3 py-3 text-[0.75rem] font-medium leading-relaxed text-brand"
  >
    <AlertCircle className="mt-px h-4 w-4 shrink-0" />
    <span>{children}</span>
  </p>
);

const PauseScreen: React.FC<{
  icon: React.ReactNode;
  kicker: string;
  title: string;
  body: string;
  onChange: () => void;
  onHome: () => void;
}> = ({ icon, kicker, title, body, onChange, onHome }) => (
  <div className="surface animate-settle space-y-6 p-6 text-center sm:p-8">
    <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gold-soft text-gold">
      {icon}
    </span>

    <div className="space-y-3">
      <p className="label-caps text-gold">{kicker}</p>
      <h2 className="font-display text-[1.6rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
        {title}
      </h2>
    </div>

    <p className="mx-auto max-w-md text-[0.875rem] leading-relaxed text-ink-muted">{body}</p>

    <div className="space-y-3 pt-1">
      <button type="button" onClick={onChange} className="btn-primary w-full">
        Change my answer
      </button>
      <button type="button" onClick={onHome} className="btn-secondary w-full">
        Return to homepage
      </button>
    </div>
  </div>
);

/* Skip affordances. Both stay deliberately quiet next to the primary action:
   a skipped answer is simply left empty and can be filled in later from the
   member profile. */
const SkipButton: React.FC<{ onClick: () => void; label?: string }> = ({ onClick, label = 'Skip' }) => (
  <button
    type="button"
    onClick={onClick}
    className="shrink-0 text-[0.75rem] font-medium text-ink-faint transition-colors hover:text-ink-muted"
  >
    {label}
  </button>
);

const SkipAllLink: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <div className="pt-1 text-center">
    <button
      type="button"
      onClick={onClick}
      className="text-[0.75rem] font-medium text-ink-faint underline decoration-hairline-strong underline-offset-4 transition-colors hover:text-ink-muted"
    >
      Skip all questions
    </button>
  </div>
);

const inputClass = (invalid?: boolean) =>
  `h-12 w-full rounded-md border bg-raised px-4 text-[0.875rem] text-ink placeholder:text-ink-faint transition-colors focus:border-brand focus:outline-none ${
    invalid ? 'border-brand' : 'border-hairline-strong'
  }`;

const labelClass = 'mb-2 block text-[0.75rem] font-semibold text-ink';

export const QuizPage: React.FC = () => {
  const navigate = useNavigate();

  // Route guard: check seekingGender
  const seekingGender = storageService.getSeekingGender();

  useEffect(() => {
    if (!seekingGender) {
      navigate('/', { replace: true });
    }
  }, [seekingGender, navigate]);

  const [step, setStep] = useState<QuizStep>(() => {
    const savedStep = storageService.getCurrentStep();
    if (savedStep && VALID_STEPS.includes(savedStep as QuizStep)) {
      return savedStep as QuizStep;
    }
    return 'q1_age';
  });

  const [answers, setAnswers] = useState<QuizAnswers>(() => storageService.getQuizAnswers());

  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  // Sync state to storage
  useEffect(() => {
    storageService.saveQuizAnswers(answers);
    storageService.saveCurrentStep(step);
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
    setErrors({});
    setStep('q1_age');
  };

  const handleBack = () => {
    setErrors({});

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

  // Q7: Ready to invest. The contact form and the summary screen are gone:
  // the quiz is followed by the plans, with a free route beside them.
  const handleSelectInvest = (val: string) => {
    setAnswers(prev => ({ ...prev, readiness: val }));
    if (val === 'Not yet') {
      setStep('screen_not_invest');
    } else {
      navigate('/plans');
    }
  };

  // The step that follows each question when it is skipped. Skipping never
  // branches on an answer, so a skipped question just advances to the next one.
  const SKIP_NEXT: Partial<Record<QuizStep, QuizStep>> = {
    q1_age: 'q2_marital',
    q2_marital: 'q3_timeline',
    q3_timeline: 'q4_tried',
    q4_tried: 'q5_hardest',
    q5_hardest: 'q6_priorities',
    q6_priorities: 'q7_invest'
  };

  /** Skip one question: move on with the answer left empty. */
  const handleSkipQuestion = () => {
    setErrors({});
    const next = SKIP_NEXT[step];
    if (next) {
      setStep(next);
    } else {
      // The last question (q7) ends the quiz the same way an answer does.
      navigate('/plans');
    }
  };

  /** Skip everything: go straight to the sign-up page, answers left empty. */
  const handleSkipAll = () => {
    setErrors({});
    navigate('/signup');
  };

  const seekingLabel = seekingGender === 'husband' ? 'husband' : 'wife';
  const progressPercent = Math.round((getCurrentStepIndex() / 7) * 100);

  // If Supabase credentials are missing, render developer alert
  if (supabaseConfigError) {
    return (
      <div className="app-shell items-center justify-center bg-ivory px-5 py-16 sm:px-6">
        <div className="mx-auto w-full max-w-md space-y-4 rounded-lg border border-brand-line bg-raised p-6 text-left shadow-raise">
          <span className="flex h-11 w-11 items-center justify-center rounded-md bg-brand-soft text-brand">
            <AlertCircle className="h-5 w-5" />
          </span>
          <h1 className="font-display text-xl font-semibold text-ink">Supabase configuration required</h1>
          <p className="text-[0.875rem] leading-relaxed text-ink-muted">{supabaseConfigError}</p>
          <div className="space-y-1 rounded-sm border border-hairline bg-sunken p-3 font-mono text-[0.75rem] text-ink-soft">
            <p>VITE_SUPABASE_URL</p>
            <p>VITE_SUPABASE_ANON_KEY</p>
          </div>
          <p className="text-[0.75rem] text-ink-faint">
            Add these to your environment variables or local <code>.env</code> file.
          </p>
        </div>
      </div>
    );
  }

  const isScreen = step.startsWith('screen_');

  return (
    <div className="app-shell bg-ivory paper">
      <header className="app-bar">
        <div className="mx-auto flex h-16 w-full max-w-2xl items-center justify-between gap-3 px-5 sm:px-6">
          <button
            type="button"
            onClick={handleBack}
            className="btn-quiet -ml-2 px-2"
            aria-label="Previous step"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>

          <Link to="/" className="flex items-center gap-2" aria-label="MySoulmates home">
            <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-brand text-gold-soft">
              <Heart className="h-3.5 w-3.5 fill-current stroke-none" />
            </span>
            <span className="font-display text-[1.1rem] font-semibold tracking-[-0.02em] text-ink">
              MySoulmates
            </span>
          </Link>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleStartOver}
              className="btn-quiet"
              title="Clear progress and restart quiz"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Start over</span>
            </button>
            <span className="label-caps hidden tabular-nums text-ink-faint sm:inline">
              {!isScreen ? `${getCurrentStepIndex()}/7` : 'Matchmaking'}
            </span>
          </div>
        </div>

        {!isScreen && (
          <div className="h-[3px] w-full bg-hairline">
            <div
              className="h-full bg-brand transition-[width] duration-500 ease-out"
              style={{ width: `${progressPercent}%` }}
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        )}
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-8 sm:px-6 sm:py-12">
        <div key={step} className="animate-settle">
          {/* Q1: AGE RANGE */}
          {step === 'q1_age' && (
            <div className="space-y-6">
              <QuestionHeading
                index={1}
                title="What is your age range?"
                hint={`This helps us calibrate compatible age brackets for your prospective ${seekingLabel}.`}
              />
              <div className="space-y-3">
                {['21-25', '26-30', '31-35', '36-40', '41+'].map(option => (
                  <OptionRow
                    key={option}
                    label={`${option} years old`}
                    selected={answers.age_range === option}
                    onClick={() => handleSelectAge(option)}
                  />
                ))}
              </div>
              <div className="flex items-center justify-end">
                <SkipButton onClick={handleSkipQuestion} label="Skip this question" />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* Q2: MARITAL STATUS */}
          {step === 'q2_marital' && (
            <div className="space-y-6">
              <QuestionHeading
                index={2}
                title="What is your current marital status?"
                hint="We maintain an intentional community built on total transparency."
              />
              <div className="space-y-3">
                {['Single (never married)', 'Divorced', 'Widowed', 'Married'].map(option => (
                  <OptionRow
                    key={option}
                    label={option}
                    selected={answers.marital_status === option}
                    onClick={() => handleSelectMarital(option)}
                  />
                ))}
              </div>
              <div className="flex items-center justify-end">
                <SkipButton onClick={handleSkipQuestion} label="Skip this question" />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* SCREEN: MARRIED */}
          {step === 'screen_married' && (
            <PauseScreen
              icon={<Shield className="h-6 w-6" />}
              kicker="Service standards"
              title="MySoulmates is for unmarried members only"
              body="Our service is built exclusively for individuals who are single, divorced, or widowed and seeking marriage. We do not accommodate currently married individuals. No lead data has been recorded."
              onChange={() => setStep('q2_marital')}
              onHome={() => navigate('/')}
            />
          )}

          {/* Q3: TIMELINE */}
          {step === 'q3_timeline' && (
            <div className="space-y-6">
              <QuestionHeading
                index={3}
                title="How soon do you want to be married?"
                hint="Timeline alignment ensures both individuals are ready for matrimonial commitment."
              />
              <div className="space-y-3">
                {['Within 6 months', '6 to 12 months', '12 to 18 months', 'Just exploring'].map(
                  option => (
                    <OptionRow
                      key={option}
                      label={option}
                      selected={answers.timeline === option}
                      onClick={() => handleSelectTimeline(option)}
                    />
                  )
                )}
              </div>
              <div className="flex items-center justify-end">
                <SkipButton onClick={handleSkipQuestion} label="Skip this question" />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* SCREEN: JUST EXPLORING */}
          {step === 'screen_exploring' && (
            <PauseScreen
              icon={<Clock className="h-6 w-6" />}
              kicker="Timing matters"
              title="MySoulmates is built for people ready within 18 months"
              body="Our members invest their resources because they are prepared to settle down within 6 to 18 months. You are warmly welcome to return when the timing is right for you. No lead data has been saved."
              onChange={() => setStep('q3_timeline')}
              onHome={() => navigate('/')}
            />
          )}

          {/* Q4: WHAT HAVE YOU TRIED SO FAR */}
          {step === 'q4_tried' && (
            <div className="space-y-6">
              <QuestionHeading
                index={4}
                title="What have you tried so far?"
                hint="Select all that apply to help us understand your experience."
                meta={
                  <span className="font-mono text-[0.75rem] tabular-nums text-ink-faint">
                    {(answers.tried || []).length} selected
                  </span>
                }
              />
              {errors.tried && <InlineNotice>{errors.tried}</InlineNotice>}
              <div className="space-y-3">
                {[
                  'Church or family introductions',
                  'Friends',
                  'Dating apps',
                  'Social media',
                  'Nothing yet'
                ].map(option => (
                  <MultiRow
                    key={option}
                    label={option}
                    selected={(answers.tried || []).includes(option)}
                    onClick={() => toggleTriedMethod(option)}
                  />
                ))}
              </div>
              <div className="flex items-center gap-4">
                <button type="button" onClick={handleNextTried} className="btn-primary flex-1">
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </button>
                <SkipButton onClick={handleSkipQuestion} />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* Q5: WHAT HAS BEEN HARDEST */}
          {step === 'q5_hardest' && (
            <div className="space-y-6">
              <QuestionHeading
                index={5}
                title="What has been hardest in your search?"
                hint="Choose the primary challenge you want us to help solve."
              />
              <div className="space-y-3">
                {[
                  'People who are not serious',
                  'Fear of choosing the wrong person',
                  'No time',
                  'Pressure from family or age',
                  'Fear of scams'
                ].map(option => (
                  <OptionRow
                    key={option}
                    label={option}
                    selected={answers.hardest === option}
                    onClick={() => handleSelectHardest(option)}
                  />
                ))}
              </div>
              <div className="flex items-center justify-end">
                <SkipButton onClick={handleSkipQuestion} label="Skip this question" />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* Q6: PARTNER PRIORITIES */}
          {step === 'q6_priorities' && (
            <div className="space-y-6">
              <QuestionHeading
                index={6}
                title="What matters most in a partner?"
                hint="Select up to 3 core priorities for your partner search."
                meta={
                  <span className="rounded-xs bg-gold-soft px-2 py-1 font-mono text-[0.75rem] font-semibold tabular-nums text-gold">
                    {(answers.partner_priorities || []).length}/3
                  </span>
                }
              />
              {errors.priorities && <InlineNotice>{errors.priorities}</InlineNotice>}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  'Faith',
                  'Genotype compatibility',
                  'Character',
                  'Financial stability',
                  'Family values',
                  'Location'
                ].map(option => (
                  <MultiRow
                    key={option}
                    label={option}
                    selected={(answers.partner_priorities || []).includes(option)}
                    onClick={() => togglePriority(option)}
                  />
                ))}
              </div>
              <div className="flex items-center gap-4">
                <button type="button" onClick={handleNextPriorities} className="btn-primary flex-1">
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </button>
                <SkipButton onClick={handleSkipQuestion} />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* Q7: READY TO INVEST */}
          {step === 'q7_invest' && (
            <div className="space-y-6">
              <QuestionHeading
                index={7}
                title="Are you ready to invest in finding a spouse?"
                hint="Paid membership shows commitment and filters out non-serious applicants."
              />
              <div className="space-y-3">
                {['Yes, I am ready now', 'I want to see the plans first', 'Not yet'].map(option => (
                  <OptionRow
                    key={option}
                    label={option}
                    selected={answers.readiness === option}
                    onClick={() => handleSelectInvest(option)}
                  />
                ))}
              </div>
              <div className="flex items-center justify-end">
                <SkipButton onClick={handleSkipQuestion} label="Skip this question" />
              </div>
              <SkipAllLink onClick={handleSkipAll} />
            </div>
          )}

          {/* SCREEN: NOT YET */}
          {step === 'screen_not_invest' && (
            <PauseScreen
              icon={<Clock className="h-6 w-6" />}
              kicker="We understand"
              title="Take your time to prepare"
              body="Matchmaking is an intentional investment. When you feel ready to take this step toward marriage, our doors will be open. You are welcome to return anytime. No lead data has been recorded."
              onChange={() => setStep('q7_invest')}
              onHome={() => navigate('/')}
            />
          )}

        </div>
      </main>

      <footer className="border-t border-hairline bg-raised/70 py-4">
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-between gap-2 px-5 sm:px-6 text-[0.75rem] text-ink-faint sm:flex-row">
          <span>MySoulmates.com.ng · Confidential matchmaking</span>
          <div className="flex items-center gap-3">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink">
              {SUPPORT_EMAIL}
            </a>
            <span>·</span>
            <a
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ink"
            >
              Telegram
            </a>
            <span>·</span>
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-ink">
              Privacy
            </Link>
            <span>·</span>
            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-ink">
              Terms
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
