import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Heart,
  Check,
  Shield,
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

  return (
    <div className="min-h-screen bg-[#FAF7F5] flex flex-col justify-between selection:bg-rose-900 selection:text-white">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#FAF7F5]/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 group">
            <div className="w-8 h-8 rounded-lg bg-rose-900 flex items-center justify-center text-amber-200 shadow-sm transition-transform group-hover:scale-105">
              <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
            </div>
            <span className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-rose-950">
              MySoulmates<span className="text-amber-700 text-xs font-sans font-semibold ml-0.5">.com.ng</span>
            </span>
          </Link>

          <a
            href={getWhatsAppSupportUrl("Hello MySoulmates Team, I have a question about the membership plans.")}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 hover:text-rose-900 transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
            <span>Need Help?</span>
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-8 sm:py-14 flex-1">
        {/* Cancelled Checkout Neutral Notice */}
        {wasCancelled && (
          <div className="max-w-2xl mx-auto mb-8 p-4 rounded-xl bg-stone-100 border border-stone-200 flex items-start gap-3 text-stone-700 text-xs sm:text-sm">
            <Info className="w-5 h-5 text-stone-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold text-stone-900">Checkout was cancelled</p>
              <p className="text-stone-600">
                No charges were made. You can choose a plan whenever you are ready to continue.
              </p>
            </div>
          </div>
        )}

        {/* Page Title & Subtitle */}
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14 space-y-3">
          <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
            Step 3 of 4: Membership Selection
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-[2.75rem] font-bold text-stone-950 leading-tight">
            {firstName}, choose your membership
          </h1>
          <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
            Pick the plan that fits your journey. Your confidential profile form opens right after your payment is confirmed.
          </p>
        </div>

        {/* ========================================================================= */}
        {/* LOADING STATE: Skeleton Cards */}
        {/* ========================================================================= */}
        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse mb-12">
            {[1, 2, 3].map(i => (
              <div
                key={i}
                className="bg-white rounded-2xl p-6 border border-stone-200 space-y-4"
              >
                <div className="h-5 bg-stone-200 rounded w-1/3" />
                <div className="h-8 bg-stone-200 rounded w-2/3" />
                <div className="h-4 bg-stone-100 rounded w-full" />
                <div className="h-10 bg-stone-200 rounded w-1/2 mt-4" />
                <div className="space-y-2 pt-4 border-t border-stone-100">
                  <div className="h-4 bg-stone-100 rounded w-4/5" />
                  <div className="h-4 bg-stone-100 rounded w-3/4" />
                  <div className="h-4 bg-stone-100 rounded w-5/6" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ========================================================================= */}
        {/* ERROR STATE: Network failure with Retry button */}
        {/* ========================================================================= */}
        {!isLoading && fetchError && (
          <div className="max-w-md mx-auto my-12 bg-white rounded-2xl p-8 border border-rose-200 shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-700 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-xl font-bold text-stone-900">
              Unable to load plans
            </h3>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              {fetchError}
            </p>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* EMPTY STATE: No active plans */}
        {/* ========================================================================= */}
        {!isLoading && !fetchError && plans.length === 0 && (
          <div className="max-w-md mx-auto my-12 bg-white rounded-2xl p-8 border border-stone-200 shadow-sm text-center space-y-5">
            <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 mx-auto flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-xl font-bold text-stone-900">
              Plans Being Updated
            </h3>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Membership plans are being updated. Please check back shortly.
            </p>
            <a
              href={getWhatsAppSupportUrl("Hello MySoulmates Team, I'm waiting on membership plans to open.")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-950 text-white font-semibold text-xs transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              <span>Chat on WhatsApp</span>
            </a>
          </div>
        )}

        {/* ========================================================================= */}
        {/* DATABASE-DRIVEN PLANS GRID */}
        {/* ========================================================================= */}
        {!isLoading && !fetchError && plans.length > 0 && (
          <div className="space-y-8">
            <div
              role="radiogroup"
              aria-label="Membership Plans"
              className={`grid gap-6 ${
                plans.length === 1
                  ? 'max-w-md mx-auto grid-cols-1'
                  : plans.length === 2
                  ? 'max-w-3xl mx-auto grid-cols-1 md:grid-cols-2'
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
                    className={`relative rounded-2xl p-6 sm:p-7 flex flex-col justify-between transition-all duration-200 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-rose-900 ${
                      isSelected
                        ? 'bg-white border-2 border-rose-900 shadow-xl ring-1 ring-rose-900/20'
                        : plan.is_featured
                        ? 'bg-white border-2 border-amber-400 shadow-md hover:border-rose-800/60'
                        : 'bg-white border border-stone-200 shadow-sm hover:border-stone-300 hover:shadow-md'
                    }`}
                  >
                    {/* Featured / Database Badge */}
                    <div className="flex items-center justify-between gap-2 mb-3 min-h-[24px]">
                      {plan.badge ? (
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 bg-amber-100/80 px-2.5 py-0.5 rounded-md">
                          {plan.badge}
                        </span>
                      ) : (
                        <span />
                      )}

                      {/* Accessible Radio indicator */}
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'border-rose-900 bg-rose-900 text-white'
                            : 'border-stone-300 bg-stone-50'
                        }`}
                      >
                        {isSelected && <div className="w-2 h-2 rounded-full bg-white" />}
                      </div>
                    </div>

                    {/* Plan Header */}
                    <div className="space-y-2 mb-5">
                      <h3 className="font-serif text-xl sm:text-2xl font-bold text-stone-950">
                        {plan.name}
                      </h3>
                      {plan.tagline && (
                        <p className="text-xs font-medium text-rose-900">
                          {plan.tagline}
                        </p>
                      )}
                      <p className="text-xs text-stone-500 leading-snug">
                        {plan.headline}
                      </p>
                    </div>

                    {/* Price and Duration */}
                    <div className="py-4 border-y border-stone-100 space-y-1 mb-5">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-serif text-3xl sm:text-4xl font-bold text-stone-950 tabular-nums">
                          {formatNaira(plan.price_ngn)}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-stone-500">
                        {durationText}
                      </p>
                    </div>

                    {/* Features List */}
                    <div className="flex-1 space-y-3 mb-6">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        What&apos;s Included:
                      </p>
                      <ul className="space-y-2.5 text-xs sm:text-sm text-stone-700">
                        {plan.features.map((feature, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <div className="w-4 h-4 rounded-full bg-rose-50 text-rose-900 flex items-center justify-center shrink-0 mt-0.5">
                              <Check className="w-3 h-3 stroke-[2.5]" />
                            </div>
                            <span className="leading-snug">{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Fine Print (if present in DB) */}
                    {plan.fine_print && (
                      <p className="text-[11px] text-stone-400 leading-tight pt-2 border-t border-stone-100">
                        {plan.fine_print}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Agreement notice under plans */}
            <p className="text-center text-xs text-stone-500 pt-3">
              By continuing you agree to the{' '}
              <Link
                to="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-stone-700 hover:text-rose-900"
              >
                Terms
              </Link>{' '}
              and{' '}
              <Link
                to="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-stone-700 hover:text-rose-900"
              >
                Privacy Policy
              </Link>
            </p>

            {/* Error Message if checkout start failed */}
            {checkoutError && (
              <div className="max-w-md mx-auto p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-rose-950">Unable to proceed</p>
                  <p className="text-rose-800 leading-relaxed">{checkoutError}</p>
                </div>
              </div>
            )}

            {/* Desktop Action Area */}
            <div className="hidden sm:flex flex-col items-center justify-center pt-4 max-w-md mx-auto space-y-3">
              <button
                type="button"
                disabled={!selectedPlanId || isCheckingOut}
                onClick={handleProceedToPayment}
                className={`w-full py-4 px-6 rounded-xl font-semibold text-base flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer ${
                  !selectedPlanId || isCheckingOut
                    ? 'bg-stone-200 text-stone-400 cursor-not-allowed shadow-none'
                    : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-[0.99]'
                }`}
              >
                {isCheckingOut ? (
                  <>
                    <div className="w-4 h-4 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                    <span>Connecting to Bachs checkout...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {selectedPlan
                        ? `Continue with ${selectedPlan.name} (${formatNaira(selectedPlan.price_ngn)})`
                        : 'Select a plan to continue'}
                    </span>
                    <ArrowRight className="w-4 h-4 text-amber-300" />
                  </>
                )}
              </button>

              <div className="flex items-center gap-2 text-xs text-stone-500">
                <Lock className="w-3.5 h-3.5 text-emerald-600" />
                <span>Encrypted checkout via Bachs · Direct profile access after confirmation</span>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TRUST SECTION: How It Works */}
        {/* ========================================================================= */}
        <section className="mt-16 sm:mt-24 pt-12 border-t border-stone-200">
          <div className="text-center max-w-xl mx-auto mb-10">
            <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest">
              Simple & Transparent
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 mt-1">
              How it works
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
            <div className="p-6 rounded-xl bg-white border border-stone-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-stone-100 text-stone-900 flex items-center justify-center font-mono font-bold text-sm">
                01
              </div>
              <h3 className="font-semibold text-base text-stone-900">
                Choose a plan and pay securely
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                Paid membership filters for genuine commitment so everyone you meet is invested in finding a spouse.
              </p>
            </div>

            <div className="p-6 rounded-xl bg-white border border-stone-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-stone-100 text-stone-900 flex items-center justify-center font-mono font-bold text-sm">
                02
              </div>
              <h3 className="font-semibold text-base text-stone-900">
                Complete your confidential profile
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                Fill in your detailed background, genotype, values, partner preferences, and clear photograph.
              </p>
            </div>

            <div className="p-6 rounded-xl bg-white border border-stone-200 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-stone-100 text-stone-900 flex items-center justify-center font-mono font-bold text-sm">
                03
              </div>
              <h3 className="font-semibold text-base text-stone-900">
                Receive your matches
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                Our human matchmaking desk evaluates compatible members and arranges mutual introductions directly on WhatsApp.
              </p>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SMALL FAQ (3 Non-guarantee items) */}
        {/* ========================================================================= */}
        <section className="mt-14 max-w-2xl mx-auto space-y-4">
          <h3 className="font-serif text-xl font-bold text-stone-950 text-center mb-6">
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
              <div
                key={item.id}
                className="border border-stone-200 rounded-xl overflow-hidden bg-white"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : item.id)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-stone-900 hover:text-rose-950 transition-colors cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180 text-rose-900' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-stone-600 leading-relaxed border-t border-stone-100">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </main>

      {/* ========================================================================= */}
      {/* MOBILE STICKY BAR: ≤ 15% mobile viewport cap, disabled until selected */}
      {/* ========================================================================= */}
      <div className="sm:hidden sticky bottom-0 z-30 bg-white/95 backdrop-blur-md border-t border-stone-200 px-4 py-3 shadow-lg">
        <div className="flex items-center justify-between gap-3 max-w-md mx-auto">
          <div className="min-w-0">
            <p className="text-[11px] text-stone-500 truncate">
              {selectedPlan ? selectedPlan.name : 'No plan selected'}
            </p>
            <p className="font-serif font-bold text-base text-stone-950">
              {selectedPlan ? formatNaira(selectedPlan.price_ngn) : '—'}
            </p>
          </div>

          <button
            type="button"
            disabled={!selectedPlanId || isCheckingOut}
            onClick={handleProceedToPayment}
            className={`py-2.5 px-4 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
              !selectedPlanId || isCheckingOut
                ? 'bg-stone-200 text-stone-400 cursor-not-allowed'
                : 'bg-rose-900 text-white active:scale-95'
            }`}
          >
            {isCheckingOut ? (
              <span>Connecting...</span>
            ) : (
              <>
                <span>Continue to payment</span>
                <ArrowRight className="w-3.5 h-3.5 text-amber-300" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Footer Area */}
      <footer className="bg-stone-900 text-stone-300 pt-10 pb-8 border-t border-stone-800 text-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-rose-950 flex items-center justify-center text-amber-300">
                <Heart className="w-3.5 h-3.5 fill-amber-300 stroke-amber-300" />
              </div>
              <span className="font-serif text-lg font-bold text-stone-100">
                MySoulmates<span className="text-amber-400 text-xs font-sans ml-0.5">.com.ng</span>
              </span>
            </div>

            <div className="flex items-center gap-4 text-stone-400">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="hover:text-amber-300 transition-colors flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{SUPPORT_EMAIL}</span>
              </a>
              <span>·</span>
              <a
                href={getWhatsAppSupportUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-amber-300 transition-colors flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                <span>WhatsApp Desk</span>
              </a>
            </div>
          </div>

          <div className="pt-4 border-t border-stone-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-stone-500">
            <p>© {new Date().getFullYear()} MySoulmates. All rights reserved.</p>
            <div className="flex items-center gap-3">
              <a
                href={TELEGRAM_COMMUNITY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-stone-300 transition-colors"
              >
                Telegram
              </a>
              <span>·</span>
              <Link to="/privacy" className="hover:text-stone-300 transition-colors">
                Privacy Policy
              </Link>
              <span>·</span>
              <Link to="/terms" className="hover:text-stone-300 transition-colors">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
