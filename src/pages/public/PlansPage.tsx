import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MotionButton } from '../../components/ui/motion-controls';
import {
  ArrowRight,
  Check,
  Loader2,
  Sparkles,
  Star,
  Lock,
  Users,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import { Header } from '../../components/Header';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { fetchPlans } from '../../services/plans';
import { startCheckoutForLead } from '../../services/checkout';
import {
  fetchMemberAccess,
  fetchPaymentPreview,
  startMemberCheckout,
  recheckMemberAccess,
  type MemberAccess,
  type PaymentPreview,
} from '../../services/access';
import { getWhatsAppSupportUrl } from '../../config';
import { submitLead } from '../../services/leadService';
import {
  FREE_CONNECTIONS,
  fetchMyProfile,
  fetchMembershipStatus,
  signedPhotoUrls,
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

/**
 * A real profile photo on the payment page, blurred in the browser so the
 * photos tease the pool without showing who they are. No name, no id. The
 * signed URL is unchanged from Discover, so this never spends a connection.
 */
const BlurredPhoto: React.FC<{ path: string }> = ({ path }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    signedPhotoUrls([path]).then((urls) => {
      if (active) setUrl(urls[path] ?? null);
    });
    return () => {
      active = false;
    };
  }, [path]);

  if (!url) return <span className="block h-full w-full animate-pulse bg-hairline" />;

  return (
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      className="h-full w-full scale-110 object-cover blur-md"
    />
  );
};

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
  /** The wall flag for this member; `null` while it is still unknown. */
  const [access, setAccess] = useState<MemberAccess | null>(null);
  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [recheckBusy, setRecheckBusy] = useState(false);
  const [recheckNote, setRecheckNote] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Membership plans | MySoulmates';
  }, []);

  // The wall state and the payment page preview only exist once a member is
  // signed in. While the master knob is off every status is 'free', so this
  // page behaves exactly as it did before.
  useEffect(() => {
    if (loading || !session) return;

    let active = true;

    (async () => {
      const state = await fetchMemberAccess();
      if (!active) return;
      setAccess(state);
      if (state.allowed) return;

      const pagePreview = await fetchPaymentPreview();
      if (active) setPreview(pagePreview);
    })();

    return () => {
      active = false;
    };
  }, [loading, session]);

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

    // A walled member pays through their own account, not through the quiz
    // link: the wall's checkout identifies the member by their session.
    if (walled) {
      const walledResult = await startMemberCheckout(plan.id);
      if (walledResult.status === 'error') {
        setBusyPlan(null);
        setError(walledResult.message || 'Could not start the payment. Please try again.');
      }
      return;
    }

    const result = await startCheckoutForLead({ planId: plan.id, leadId: registrationId });

    if (result.status === 'error') {
      setBusyPlan(null);
      setError(result.message || 'Could not start checkout. Please try again.');
    }
  };

  const goFree = () => navigate(session ? '/dashboard' : '/signup');

  /** "I paid but I'm still locked": re-reads the payment and repairs the unlock. */
  const handleRecheck = async () => {
    if (recheckBusy) return;
    setRecheckBusy(true);
    setRecheckNote(null);
    const res = await recheckMemberAccess();
    setRecheckNote(res.message);
    if (res.status === 'unlocked' || res.status === 'already_active') {
      window.location.assign('/dashboard');
      return;
    }
    setRecheckBusy(false);
  };

  const activePlan = membership?.active ? membership.planName : null;
  const endedPlan = membership && !membership.active ? membership.planName : null;
  const unlimitedPlan = Boolean(membership && membership.allowance >= 2147483647);
  const connectionsLeft = membership
    ? Math.max(membership.allowance - membership.used, 0)
    : null;
  const exhausted = Boolean(
    membership?.active && !unlimitedPlan && connectionsLeft === 0
  );
  const walled = Boolean(session && access && !access.allowed);
  const walledExpired = walled && access?.status === 'expired';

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
    <div className="shell py-6 sm:py-8">
      <header className="max-w-xl">
        <p className="eyebrow">Membership</p>
        <h1 className="mt-2 font-display text-[clamp(1.6rem,4.5vw,2.15rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
          {walledExpired ? 'Renew your membership' : walled ? 'Unlock your access' : 'Unlock every profile'}
        </h1>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
          {walled
            ? preview?.headline ||
              'MySoulmates is for people who are serious about finding a partner. Paid membership keeps out time-wasters and fake profiles.'
            : 'Browse freely. A connection is only used when you tap Connect. A membership adds more connections, with full details and WhatsApp contact.'}
        </p>
        <p className="mt-1 text-[0.875rem] leading-relaxed text-brand">
          {walled
            ? preview?.reason ||
              'Every profile is personally reviewed. Your account unlocks instantly once payment is confirmed.'
            : 'Every paid plan includes a badge for as long as your plan lasts.'}
        </p>
      </header>

      {/* The live preview on the payment page: how many members are near
          them, a few of their photos (blurred, no names or links) and any
          likes already waiting. */}
      {walled && preview && (preview.membersNear > 0 || preview.likedYou > 0) && (
        <div className="mt-6 rounded-lg border border-hairline bg-raised p-4 shadow-raise">
          {preview.photos.length > 0 && (
            <div className="flex gap-2 overflow-hidden">
              {preview.photos.slice(0, 6).map((path) => (
                <span
                  key={path}
                  className="relative h-16 w-16 shrink-0 overflow-hidden rounded-md bg-sunken"
                  aria-hidden
                >
                  <BlurredPhoto path={path} />
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem]">
            {preview.membersNear > 0 && (
              <span className="flex items-center gap-2 font-semibold text-ink">
                <Users className="h-3.5 w-3.5 text-brand" />
                {preview.membersNear.toLocaleString()} member
                {preview.membersNear === 1 ? '' : 's'} near you
                {preview.state ? ` (${preview.state})` : ''}
              </span>
            )}
            {preview.likedYou > 0 && (
              <span className="flex items-center gap-2 font-semibold text-gold">
                <Sparkles className="h-3.5 w-3.5" />
                {preview.likedYou.toLocaleString()} people liked your profile. Pay to see who.
              </span>
            )}
          </div>
        </div>
      )}

      {membership && activePlan ? (
        <div className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-trust-soft bg-trust-soft px-4 py-3 text-[0.75rem] font-medium text-trust">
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
        <div className="mt-6 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] font-medium text-brand">
          Your {endedPlan} plan has ended. Renew it below to open profiles again.
        </div>
      ) : session ? (
        <div className="mt-6 rounded-md border border-hairline bg-sunken px-4 py-3">
          <span aria-hidden className="inline-block h-3 w-40 animate-pulse rounded bg-hairline" />
        </div>
      ) : null}

      {exhausted && membership && (
        <div className="mt-3 rounded-md border border-gold-line bg-gold-soft px-4 py-3 text-[0.75rem] text-ink-soft">
          All {membership.allowance} connections used. Renew {membership.planName} to connect with
          someone new.
        </div>
      )}

      {/* The free route stays above the prices, so nobody is trapped by the plans.
          It is hidden only for a walled member, who already has an account. */}
      {!walled && (
      <div className="mt-6 rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <p className="text-[0.875rem] font-semibold text-ink">Free account</p>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
            Start free with {FREE_CONNECTIONS} connections · Browse every profile
          </p>
        </div>
        <button type="button" onClick={goFree} className="btn-secondary mt-3 w-full sm:mt-0 sm:w-auto">
          Continue for free
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
      )}

      {loadingPlans ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : plans.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-12 text-center">
          <h2 className="font-display text-lg font-semibold text-ink">Plans unavailable</h2>
          <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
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
                className={`flex flex-col rounded-lg border p-4 sm:p-5 ${
                  featured
                    ? 'border-brand-line bg-raised shadow-lift'
                    : 'border-hairline bg-raised shadow-raise'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[1rem] font-semibold text-ink">{plan.name}</h2>
                    {plan.tagline && (
                      <p className="mt-1 text-[0.75rem] leading-snug text-ink-muted">
                        {plan.tagline}
                      </p>
                    )}
                  </div>
                  {featured && (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-gold-soft px-2 py-1 text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-gold">
                      <Star className="h-2.5 w-2.5 fill-current" />
                      {plan.badge || 'MOST POPULAR'}
                    </span>
                  )}
                </div>

                <p className="mt-4 font-display text-[1.7rem] font-semibold leading-none text-ink">
                  {naira.format(plan.price_ngn)}
                </p>
                <p className="mt-1 text-[0.75rem] text-ink-faint">
                  {plan.duration_days ? `${plan.duration_days} days access` : 'Premium access'}
                  {plan.match_limit
                    ? ` · ${plan.match_limit} connections`
                    : ' · Unlimited connections'}
                </p>

                {(plan.is_paid ?? plan.price_ngn > 0) && (() => {
                  const color = plan.badge_color || '#3B82F6';
                  const check = plan.badge_check_color || '#FFFFFF';
                  return (
                    <div
                      className="mt-3 flex items-center gap-2 rounded-md px-3 py-2 text-[0.75rem] font-semibold text-ink"
                      style={{
                        backgroundColor: color.startsWith('#') ? `${color}14` : '#F5B5441a',
                        border: `1px solid ${color.startsWith('#') ? `${color}44` : '#F5B54455'}`,
                      }}
                    >
                      <BadgeCheck size={16} color={color} checkColor={check} title={plan.badge_name || 'Badge'} />
                      <span>
                        {plan.badge_name || 'Blue badge'} for{' '}
                        {plan.duration_days ? `${plan.duration_days} days` : 'your whole plan'}
                      </span>
                    </div>
                  );
                })()}

                <ul className="mt-4 flex-1 space-y-2">
                  {plan.features.slice(0, 6).map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-[0.75rem] text-ink-soft">
                      <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-trust" />
                      <span className="leading-snug">{feature}</span>
                    </li>
                  ))}
                </ul>

                {(() => {
                  const cta = planCta(plan);
                  return (
                    <MotionButton
                      type="button"
                      onClick={() => handleChoose(plan)}
                      disabled={busyPlan !== null || cta.disabled}
                      glow={featured}
                      className={`${featured ? 'btn-primary' : 'btn-secondary'} mt-6 w-full disabled:opacity-60`}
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
                    </MotionButton>
                  );
                })()}
              </article>
            );
          })}
        </div>
      )}

      {/* Trust row on the payment page. */}
      {walled && (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.75rem] text-ink-muted">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-trust" /> Secure payment by Bachs
          </span>
          <a
            href={getWhatsAppSupportUrl('Hello MySoulmates Team, I need help with my membership payment.')}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 font-semibold text-trust underline underline-offset-2"
          >
            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp support
          </a>
          <span className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-brand" /> Your account unlocks instantly once payment
            is confirmed
          </span>
        </div>
      )}

      {walled && (
        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            onClick={handleRecheck}
            disabled={recheckBusy}
            className="btn-secondary disabled:opacity-60"
          >
            {recheckBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            I paid but I'm still locked
          </button>
          {recheckNote && (
            <p className="text-[0.75rem] leading-relaxed text-ink-soft">{recheckNote}</p>
          )}
        </div>
      )}

      {error && (
        <div className="mt-6 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          {error}
        </div>
      )}

      <p className="mt-6 flex items-center gap-2 text-[0.75rem] text-ink-faint">
        <Sparkles className="h-3.5 w-3.5 text-gold" />
        Payments are processed securely by Bachs. Your card details never touch our servers.
      </p>

      {!session && (
        <p className="mt-3 text-[0.75rem] text-ink-faint">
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
