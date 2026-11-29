import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Loader2, Sparkles, Star } from 'lucide-react';
import { Header } from '../../components/Header';
import { MemberShell } from '../../components/member/MemberShell';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { fetchPlans } from '../../services/plans';
import { startCheckoutForLead } from '../../services/checkout';
import { submitLead } from '../../services/leadService';
import {
  FREE_CONNECTIONS,
  fetchMyProfile,
  fetchMembershipStatus,
  updateMyProfile,
} from '../../services/memberProfile';
import { storageService } from '../../services/storage';
import type { MemberProfile, MembershipStatus } from '../../services/memberProfile';
import type { Plan } from '../../types';

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 0,
});

export const PlansPage: React.FC = () => {
  const navigate = useNavigate();
  const identity = useMemberIdentity();
  const session = identity.session;
  const loading = identity.loading;

  const [plans, setPlans] = useState<Plan[]>([]);
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | undefined>();
  /** `null` until the plan has actually been read: the page never assumes free. */
  const [membership, setMembership] = useState<MembershipStatus | null>(null);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Membership plans | MySoulmates';
  }, []);

  // Members see their name and current plan; visitors from the quiz see only
  // the price list and a free way forward.
  useEffect(() => {
    if (loading) return;

    let active = true;

    (async () => {
      if (!session) {
        const planResult = await fetchPlans();
        if (!active) return;
        setPlans(planResult.data);
        if (planResult.error) setError(planResult.error);
        setLoadingPlans(false);
        return;
      }

      const [planResult] = await Promise.all([fetchPlans()]);

      if (!active) return;

      const mine = identity.profile;
      setPlans(planResult.data);
      setProfile(mine ?? null);
      setDisplayName(mine?.full_name);
      setLeadId(mine?.lead_id ?? storageService.getLead()?.id ?? null);
      if (identity.plan) setMembership(identity.plan);
      if (planResult.error) setError(planResult.error);
      setLoadingPlans(false);
    })();

    return () => {
      active = false;
    };
  }, [loading, session, identity.profile, identity.plan]);

  const handleChoose = async (plan: Plan) => {
    setError(null);

    // Visitors have to create their free account before any payment; the
    // plans stay visible so the price is never a surprise.
    if (!session) {
      navigate('/signup');
      return;
    }

    let registrationId = leadId ?? '';

    // Members who joined after the quiz no longer pass through a contact form,
    // so their registration reference is created from the profile they saved.
    if (!registrationId) {
      const source = profile;
      if (!source) {
        setError('Your profile is still loading. Please try again in a moment.');
        return;
      }

      setBusyPlan(plan.id);
      const created = await submitLead({
        fullName: source.full_name ?? '',
        whatsapp: source.whatsapp ?? '',
        email: session.user.email ?? null,
        consent: true,
        seekingGender: source.gender === 'woman' ? 'husband' : 'wife',
        quizAnswers: storageService.getQuizAnswers(),
        utm: storageService.getUtm(),
      });

      if (!created.success) {
        setBusyPlan(null);
        setError(created.error || 'Could not prepare your checkout. Please try again.');
        return;
      }

      registrationId = created.leadId;
      setLeadId(registrationId);

      // Tie the new registration reference to the account, so the payment this
      // checkout creates is found again by member_membership when it clears.
      if (session) {
        const linked = await updateMyProfile(session.user.id, { lead_id: registrationId });
        if (!linked.ok) {
          // The email match in member_membership still resolves the plan.
          console.warn('Could not store the registration reference on the profile.');
        }
      }
    }

    setBusyPlan(plan.id);
    const result = await startCheckoutForLead({ planId: plan.id, leadId: registrationId });

    if (result.status === 'error') {
      setBusyPlan(null);
      setError(result.message || 'Could not start checkout. Please try again.');
    }
  };

  const goFree = () => navigate(session ? '/dashboard' : '/signup');

  const activePlan = membership?.active ? membership.planName : null;
  const endedPlan = membership && !membership.active ? membership.planName : null;
  const unlimitedPlan = Boolean(membership?.active && membership.allowance >= 2147483647);
  const connectionsLeft = membership
    ? Math.max(membership.allowance - membership.used, 0)
    : null;
  const exhausted = Boolean(
    membership?.active && !unlimitedPlan && connectionsLeft === 0
  );
  const priceOf = (name: string | null | undefined) =>
    plans.find((plan) => plan.name === name)?.price_ngn ?? null;
  const currentPrice = priceOf(membership?.planName);

  const endsOn = membership?.expiresAt
    ? new Date(membership.expiresAt).toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;

  /**
   * What each card's button should say for this member: the plan they are on is
   * "Current plan" (or "Renew" once its connections are used up or it ended),
   * anything dearer is an upgrade, everything else is a normal choice.
   */
  const planCta = (plan: Plan): { label: string; disabled: boolean } => {
    if (!session) return { label: 'Create account', disabled: false };

    if (membership && membership.planName === plan.name) {
      return membership.active && !exhausted
        ? { label: 'Current plan', disabled: true }
        : { label: `Renew ${plan.name}`, disabled: false };
    }

    if (currentPrice !== null && plan.price_ngn > currentPrice) {
      return { label: 'Upgrade', disabled: false };
    }

    return {
      label: plan.is_featured ? 'Subscribe to connect' : 'Choose plan',
      disabled: false,
    };
  };

  const content = (
    <div className="shell py-6 sm:py-10">
      <header className="max-w-xl">
        <p className="eyebrow">Membership</p>
        <h1 className="mt-1.5 font-serif text-[clamp(1.6rem,4.5vw,2.15rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
          Unlock every profile
        </h1>
        <p className="mt-2 text-[0.9rem] leading-relaxed text-ink-muted">
          Browse freely. A connection is only used when you tap Connect. A membership adds more
          connections, with full details and WhatsApp contact.
        </p>
      </header>

      {membership && activePlan ? (
        <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-trust-soft bg-trust-soft px-3.5 py-2.5 text-[0.8rem] font-medium text-trust">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>You are on {activePlan}.</span>
          {membership && !unlimitedPlan && (
            <span className="text-trust/80">
              {membership.used} of {membership.allowance} connections used
            </span>
          )}
          {endsOn && <span className="text-trust/80">· renews {endsOn}</span>}
        </div>
      ) : membership && endedPlan ? (
        <div className="mt-5 rounded-md border border-brand-line bg-brand-soft px-3.5 py-2.5 text-[0.8rem] font-medium text-brand">
          Your {endedPlan} plan has ended. Renew it below to open profiles again.
        </div>
      ) : session ? (
        <div className="mt-5 rounded-md border border-hairline bg-sunken px-3.5 py-2.5">
          <span aria-hidden className="inline-block h-3 w-40 animate-pulse rounded bg-hairline" />
        </div>
      ) : null}

      {exhausted && membership && (
        <div className="mt-3 rounded-md border border-gold-line bg-gold-soft px-3.5 py-2.5 text-[0.8rem] text-ink-soft">
          All {membership.allowance} connections used. Renew {membership.planName} to connect with
          someone new.
        </div>
      )}

      {/* The free route stays above the prices, so nobody is trapped by the plans. */}
      <div className="mt-6 rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <p className="text-[0.92rem] font-semibold text-ink">Free account</p>
          <p className="mt-1 text-[0.82rem] leading-relaxed text-ink-muted">
            Start free with {FREE_CONNECTIONS} connections · Browse every profile
          </p>
        </div>
        <button type="button" onClick={goFree} className="btn-secondary mt-3 w-full sm:mt-0 sm:w-auto">
          Continue for free
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {loadingPlans ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : plans.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-14 text-center">
          <h2 className="font-serif text-lg font-semibold text-ink">Plans unavailable</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
            We could not load the plans right now. Please refresh in a moment.
          </p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {plans.map((plan) => {
            const featured = plan.is_featured;
            return (
              <article
                key={plan.id}
                className={`flex flex-col rounded-lg border p-5 ${
                  featured
                    ? 'border-brand-line bg-raised shadow-lift'
                    : 'border-hairline bg-raised shadow-raise'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[1rem] font-semibold text-ink">{plan.name}</h2>
                    {plan.tagline && (
                      <p className="mt-0.5 text-[0.78rem] leading-snug text-ink-muted">
                        {plan.tagline}
                      </p>
                    )}
                  </div>
                  {featured && (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-gold-soft px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-gold">
                      <Star className="h-2.5 w-2.5 fill-current" />
                      {plan.badge || 'MOST POPULAR'}
                    </span>
                  )}
                </div>

                <p className="mt-4 font-serif text-[1.7rem] font-semibold leading-none text-ink">
                  {naira.format(plan.price_ngn)}
                </p>
                <p className="mt-1 text-[0.7rem] text-ink-faint">
                  {plan.duration_days ? `${plan.duration_days} days access` : 'Premium access'}
                  {plan.match_limit
                    ? ` · ${plan.match_limit} connections`
                    : ' · Unlimited connections'}
                </p>

                <ul className="mt-4 flex-1 space-y-2">
                  {plan.features.slice(0, 6).map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-[0.8rem] text-ink-soft">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-trust" />
                      <span className="leading-snug">{feature}</span>
                    </li>
                  ))}
                </ul>

                {(() => {
                  const cta = planCta(plan);
                  return (
                    <button
                      type="button"
                      onClick={() => handleChoose(plan)}
                      disabled={busyPlan !== null || cta.disabled}
                      className={`${featured ? 'btn-primary' : 'btn-secondary'} mt-5 w-full disabled:opacity-60`}
                    >
                      {busyPlan === plan.id ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Starting checkout…
                        </>
                      ) : (
                        <>
                          {cta.label}
                          {!cta.disabled && <ArrowRight className="h-4 w-4" />}
                        </>
                      )}
                    </button>
                  );
                })()}
              </article>
            );
          })}
        </div>
      )}

      {error && (
        <div className="mt-5 rounded-md border border-brand-line bg-brand-soft px-3.5 py-3 text-[0.8rem] text-brand">
          {error}
        </div>
      )}

      <p className="mt-6 flex items-center gap-1.5 text-[0.72rem] text-ink-faint">
        <Sparkles className="h-3.5 w-3.5 text-gold" />
        Payments are processed securely by Bachs. Your card details never touch our servers.
      </p>

      {!session && (
        <p className="mt-3 text-[0.72rem] text-ink-faint">
          Already a member?{' '}
          <Link to="/login" className="font-semibold text-brand underline underline-offset-2">
            Sign in
          </Link>
        </p>
      )}
    </div>
  );

  if (!session) {
    return (
      <div className="app-shell bg-ivory text-ink">
        <Header />
        <main className="flex-1">{content}</main>
      </div>
    );
  }

  return (
    <MemberShell
      displayName={displayName}
      planLabel={membership ? activePlan || 'Free member' : undefined}
      active="plans"
    >
      <PullToRefresh>{content}</PullToRefresh>
    </MemberShell>
  );
};
