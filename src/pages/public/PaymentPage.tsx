import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Heart,
  Check,
  MessageCircle,
  Mail,
  ChevronDown,
  Lock,
  ArrowRight,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Info
} from 'lucide-react';
import { storageService } from '../../services/storage';
import { fetchPlans, clearPlansCache } from '../../services/plans';
import { startCheckout } from '../../services/checkout';
import { Plan } from '../../types';
import { getWhatsAppSupportUrl, SUPPORT_EMAIL, TELEGRAM_COMMUNITY_URL } from '../../config';

export const PaymentPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const wasCancelled = searchParams.get('cancelled') === 'true';

  // Route guard: requires a saved lead from the quiz
  const isSaved = storageService.isLeadSaved();
  const lead = storageService.getLead();
  const firstName = storageService.getFirstName() || lead?.full_name?.split(' ')[0] || '';

  useEffect(() => {
    if (!isSaved || !lead || !firstName) {
      navigate('/quiz', { replace: true });
    }
  }, [isSaved, lead, firstName, navigate]);

  // Plans data state
  const [plans, setPlans] = useState<Plan[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // User selection & checkout state
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(() => {
    return storageService.getFunnelState().selectedPlanId || null;
  });
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // FAQ accordion state
  const [openFaq, setOpenFaq] = useState<string | null>(null);

  // Load plans on mount
  const loadPlans = async () => {
    setIsLoading(true);
    setFetchError(null);
    const res = await fetchPlans();
    if (res.error) {
      setFetchError(res.error);
      setPlans([]);
    } else {
      setPlans(res.data);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadPlans();
  }, []);

  const handleRetry = () => {
    clearPlansCache();
    loadPlans();
  };

  const handleSelectPlan = (planId: string) => {
    setSelectedPlanId(planId);
    setCheckoutError(null);
    storageService.saveFunnelState({ selectedPlanId: planId });
  };

  const handleProceedToPayment = async () => {
    if (!selectedPlanId || isCheckingOut) return;

    setIsCheckingOut(true);
    setCheckoutError(null);

    try {
      // Security rule: Only planId is ever sent, never prices or amounts
      const result = await startCheckout({ planId: selectedPlanId });

      if (result.status === 'error') {
        if (result.redirectUrl) {
          navigate(result.redirectUrl);
        } else {
          setCheckoutError(result.message || 'Unable to proceed to payment. Please try again.');
        }
      }
      // If status === 'redirect', window.location.assign was already called in checkout service
    } catch (err) {
      setCheckoutError('A network error occurred. Please check your connection and try again.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  const formatNaira = (amount: number): string => {
    try {
      return new Intl.NumberFormat('en-NG', {
        style: 'currency',
        currency: 'NGN',
        maximumFractionDigits: 0
      }).format(amount);
    } catch (e) {
      return `₦${amount.toLocaleString()}`;
    }
  };

  const selectedPlan = plans.find(p => p.id === selectedPlanId);

  if (!isSaved || !lead) {
    return null;
  }

  const ctaDisabled = !selectedPlanId || isCheckingOut;

  return (
    <div className="app-shell bg-ivory">
      <header className="app-bar">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-gold-soft">
              <Heart className="h-4 w-4 fill-current stroke-none" />
            </span>
            <span className="font-display text-[1.25rem] font-semibold tracking-[-0.02em] text-ink">
              MySoulmates
            </span>
          </Link>

          <a
            href={getWhatsAppSupportUrl(
              'Hello MySoulmates Team, I have a question about the membership plans.'
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-quiet"
          >
            <MessageCircle className="h-3.5 w-3.5 text-trust" />
            <span>Need help?</span>
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {wasCancelled && (
          <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-md border border-hairline bg-sunken p-4">
            <Info className="mt-1 h-4 w-4 shrink-0 text-ink-faint" />
            <div className="space-y-1 text-[0.75rem]">
              <p className="font-semibold text-ink">Checkout was cancelled</p>
              <p className="leading-relaxed text-ink-muted">
                No charges were made. You can choose a plan whenever you are ready to continue.
              </p>
            </div>
          </div>
        )}

        <div className="mx-auto mb-8 max-w-2xl space-y-3 text-center sm:mb-12">
          <p className="eyebrow">Step 3 of 4 · Membership</p>
          <h1 className="font-display text-[clamp(1.9rem,5.4vw,2.6rem)] font-semibold leading-[1.1] tracking-[-0.025em] text-ink">
            {firstName}, choose your membership
          </h1>
          <p className="mx-auto max-w-lg text-[0.875rem] leading-relaxed text-ink-muted">
            Pick the plan that fits your journey. Your confidential profile form opens right after
            your payment is confirmed.
          </p>
        </div>

        {/* LOADING */}
        {isLoading && (
          <div className="mb-12 grid animate-pulse grid-cols-1 gap-6 md:grid-cols-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="surface space-y-4 p-6">
                <div className="h-4 w-1/3 rounded-xs bg-sunken" />
                <div className="h-7 w-2/3 rounded-xs bg-sunken" />
                <div className="h-3 w-full rounded-xs bg-sunken" />
                <div className="mt-4 h-9 w-1/2 rounded-xs bg-sunken" />
                <div className="space-y-2 border-t border-hairline pt-4">
                  <div className="h-3 w-4/5 rounded-xs bg-sunken" />
                  <div className="h-3 w-3/4 rounded-xs bg-sunken" />
                  <div className="h-3 w-5/6 rounded-xs bg-sunken" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ERROR */}
        {!isLoading && fetchError && (
          <div className="surface mx-auto my-12 max-w-md space-y-4 p-8 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
              <AlertCircle className="h-5 w-5" />
            </span>
            <h3 className="font-display text-xl font-semibold text-ink">Unable to load plans</h3>
            <p className="text-[0.875rem] leading-relaxed text-ink-muted">{fetchError}</p>
            <button
              type="button"
              onClick={handleRetry}
              className="btn-primary mx-auto"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        )}

        {/* EMPTY */}
        {!isLoading && !fetchError && plans.length === 0 && (
          <div className="surface mx-auto my-12 max-w-md space-y-6 p-8 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gold-soft text-gold">
              <Sparkles className="h-5 w-5" />
            </span>
            <h3 className="font-display text-xl font-semibold text-ink">Plans being updated</h3>
            <p className="text-[0.875rem] leading-relaxed text-ink-muted">
              Membership plans are being updated. Please check back shortly.
            </p>
            <a
              href={getWhatsAppSupportUrl(
                "Hello MySoulmates Team, I'm waiting on membership plans to open."
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary mx-auto"
            >
              <MessageCircle className="h-4 w-4 text-trust" />
              Chat on WhatsApp
            </a>
          </div>
        )}

        {/* PLANS */}
        {!isLoading && !fetchError && plans.length > 0 && (
          <div className="space-y-8">
            <div
              role="radiogroup"
              aria-label="Membership Plans"
              className={`grid gap-6 ${
                plans.length === 1
                  ? 'mx-auto max-w-md grid-cols-1'
                  : plans.length === 2
                    ? 'mx-auto max-w-3xl grid-cols-1 md:grid-cols-2'
                    : plans.length === 4
                      ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4'
                      : 'grid-cols-1 md:grid-cols-3'
              }`}
            >
              {plans.map(plan => {
                const isSelected = selectedPlanId === plan.id;
                const durationText =
                  plan.duration_days !== null
                    ? `${plan.duration_days}-day access`
                    : 'No fixed end date';

                return (
                  <div
                    key={plan.id}
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={0}
                    onClick={() => handleSelectPlan(plan.id)}
                    onKeyDown={e => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        handleSelectPlan(plan.id);
                      }
                    }}
                    className={`relative flex cursor-pointer flex-col justify-between rounded-lg border bg-raised p-6 transition-[border-color,box-shadow,transform] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-ivory ${
                      isSelected
                        ? 'border-brand shadow-lift ring-1 ring-brand'
                        : plan.is_featured
                          ? 'border-gold-line shadow-raise hover:border-brand-line'
                          : 'border-hairline shadow-raise hover:border-hairline-strong'
                    }`}
                  >
                    <div className="mb-4 flex min-h-[22px] items-center justify-between gap-2">
                      {plan.badge ? (
                        <span className="label-caps rounded-xs bg-gold-soft px-2 py-1 text-gold">
                          {plan.badge}
                        </span>
                      ) : (
                        <span />
                      )}

                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
                          isSelected ? 'border-brand bg-brand' : 'border-hairline-strong bg-raised'
                        }`}
                      >
                        {isSelected && <span className="h-2 w-2 rounded-full bg-white" />}
                      </span>
                    </div>

                    <div className="mb-6 space-y-2">
                      <h3 className="font-display text-[1.35rem] font-semibold leading-tight tracking-[-0.015em] text-ink">
                        {plan.name}
                      </h3>
                      {plan.tagline && (
                        <p className="text-[0.75rem] font-semibold text-brand">{plan.tagline}</p>
                      )}
                      {plan.headline && (
                        <p className="text-[0.75rem] leading-snug text-ink-muted">{plan.headline}</p>
                      )}
                    </div>

                    <div className="mb-6 space-y-1 border-y border-hairline py-4">
                      <p className="font-display text-[2rem] font-semibold leading-none tabular-nums tracking-[-0.02em] text-ink">
                        {formatNaira(plan.price_ngn)}
                      </p>
                      <p className="text-[0.75rem] font-medium text-ink-muted">{durationText}</p>
                    </div>

                    <div className="mb-6 flex-1 space-y-3">
                      <p className="label-caps text-ink-faint">What&apos;s included</p>
                      <ul className="space-y-3 text-[0.75rem] text-ink-soft">
                        {plan.features.map((feature, idx) => (
                          <li key={idx} className="flex items-start gap-3">
                            <span className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                              <Check className="h-2.5 w-2.5 stroke-[3]" />
                            </span>
                            <span className="leading-snug">{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {plan.fine_print && (
                      <p className="border-t border-hairline pt-2 text-[0.75rem] leading-tight text-ink-faint">
                        {plan.fine_print}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="pt-1 text-center text-[0.75rem] text-ink-faint">
              By continuing you agree to the{' '}
              <Link
                to="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-hairline-strong underline-offset-2 hover:text-ink"
              >
                Terms
              </Link>{' '}
              and{' '}
              <Link
                to="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-hairline-strong underline-offset-2 hover:text-ink"
              >
                Privacy Policy
              </Link>
            </p>

            {checkoutError && (
              <div className="flex mx-auto max-w-md items-start gap-3 rounded-md border border-brand-line bg-brand-soft p-4">
                <AlertCircle className="mt-1 h-4 w-4 shrink-0 text-brand" />
                <div className="space-y-1 text-[0.75rem]">
                  <p className="font-semibold text-brand">Unable to proceed</p>
                  <p className="leading-relaxed text-ink-soft">{checkoutError}</p>
                </div>
              </div>
            )}

            <div className="mx-auto hidden max-w-md flex-col items-center space-y-3 pt-2 sm:flex">
              <button
                type="button"
                disabled={ctaDisabled}
                onClick={handleProceedToPayment}
                className={`w-full ${ctaDisabled ? 'btn-secondary cursor-not-allowed opacity-60' : 'btn-primary'}`}
              >
                {isCheckingOut ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Connecting to Bachs checkout…
                  </>
                ) : (
                  <>
                    {selectedPlan
                      ? `Continue with ${selectedPlan.name} (${formatNaira(selectedPlan.price_ngn)})`
                      : 'Select a plan to continue'}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <p className="flex items-center gap-2 text-[0.75rem] text-ink-faint">
                <Lock className="h-3 w-3 text-trust" />
                Encrypted checkout via Bachs · profile access after confirmation
              </p>
            </div>
          </div>
        )}

        {/* HOW IT WORKS */}
        <section className="mt-16 border-t border-hairline pt-12 sm:mt-24">
          <div className="mx-auto mb-8 max-w-xl space-y-2 text-center">
            <p className="eyebrow">Simple &amp; transparent</p>
            <h2 className="font-display text-[clamp(1.5rem,4vw,1.9rem)] font-semibold tracking-[-0.02em] text-ink">
              How it works
            </h2>
          </div>

          <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 md:grid-cols-3">
            {[
              {
                n: '01',
                title: 'Choose a plan and pay securely',
                body: 'Paid membership filters for genuine commitment so everyone you meet is invested in finding a spouse.'
              },
              {
                n: '02',
                title: 'Complete your confidential profile',
                body: 'Fill in your detailed background, genotype, values, partner preferences, and clear photograph.'
              },
              {
                n: '03',
                title: 'Receive your matches',
                body: 'Our human matchmaking desk evaluates compatible members and arranges mutual introductions directly on WhatsApp.'
              }
            ].map(item => (
              <div key={item.n} className="surface-flat space-y-3 p-6">
                <span className="flex h-8 w-8 items-center justify-center rounded-sm bg-sunken font-mono text-[0.75rem] font-bold text-ink-soft">
                  {item.n}
                </span>
                <h3 className="text-[0.875rem] font-semibold text-ink">{item.title}</h3>
                <p className="text-[0.75rem] leading-relaxed text-ink-muted">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto mt-12 max-w-2xl space-y-3">
          <h3 className="mb-6 text-center font-display text-xl font-semibold tracking-[-0.02em] text-ink">
            Frequently asked questions
          </h3>

          {[
            {
              id: 'faq-pay',
              q: 'What happens after I pay?',
              a: 'Once your payment is confirmed, your private Profile Form opens immediately. You provide your full details, genotype, partner preferences, and upload your photo. The form link is also sent to your WhatsApp in case you need to complete it later.'
            },
            {
              id: 'faq-public',
              q: 'Is my profile public?',
              a: 'No. Profiles are not listed in a public directory or searchable on the web. Your details and pictures remain strictly confidential with our human matchmakers and are only shared reciprocally when a mutual match is proposed.'
            },
            {
              id: 'faq-questions',
              q: 'Can I ask a question before paying?',
              a: 'Yes. You are welcome to chat with our concierge team directly on WhatsApp before completing your membership.'
            }
          ].map(item => {
            const isOpen = openFaq === item.id;
            return (
              <div key={item.id} className="surface-flat overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : item.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[0.875rem] font-semibold text-ink"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180 text-brand' : 'text-ink-faint'
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="border-t border-hairline px-5 pb-6 pt-3 text-[0.75rem] leading-relaxed text-ink-muted">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </main>

      {/* MOBILE ACTION DOCK */}
      <div className="mobile-dock sm:hidden">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[0.75rem] text-ink-faint">
              {selectedPlan ? selectedPlan.name : 'No plan selected'}
            </p>
            <p className="font-display text-[1.05rem] font-semibold tabular-nums text-ink">
              {selectedPlan ? formatNaira(selectedPlan.price_ngn) : '—'}
            </p>
          </div>

          <button
            type="button"
            disabled={ctaDisabled}
            onClick={handleProceedToPayment}
            className={`shrink-0 ${ctaDisabled ? 'btn-secondary cursor-not-allowed opacity-60' : 'btn-primary'}`}
          >
            {isCheckingOut ? (
              'Connecting…'
            ) : (
              <>
                Continue
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      <footer className="border-t border-hairline bg-night pb-8 pt-8 text-night-ink/70">
        <div className="mx-auto w-full max-w-5xl space-y-6 px-4 text-[0.75rem] sm:px-6">
          <div className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-brand text-gold-soft">
                <Heart className="h-3.5 w-3.5 fill-current stroke-none" />
              </span>
              <span className="font-display text-[1.05rem] font-semibold text-night-ink">MySoulmates</span>
            </div>

            <div className="flex items-center gap-4">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="flex items-center gap-2 transition-colors hover:text-night-ink"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>{SUPPORT_EMAIL}</span>
              </a>
              <span>·</span>
              <a
                href={getWhatsAppSupportUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 transition-colors hover:text-night-ink"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>WhatsApp desk</span>
              </a>
            </div>
          </div>

          <div className="flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-4 text-night-ink/45 sm:flex-row">
            <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
            <div className="flex items-center gap-3">
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-night-ink"
              >
                Telegram
              </a>
              <span>·</span>
              <Link to="/privacy" className="transition-colors hover:text-night-ink">
                Privacy Policy
              </Link>
              <span>·</span>
              <Link to="/terms" className="transition-colors hover:text-night-ink">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
