import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { BackButton } from '../../components/BackButton';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { useBadgeLabel, useBadgeStatus } from '../../hooks/useBadge';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { fetchPlans } from '../../services/plans';
import { useQuery } from '@tanstack/react-query';
import type { Plan } from '../../types';

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 0,
});

const fallback: Pick<Plan, 'badge_color' | 'badge_check_color' | 'badge_name'> = {
  badge_color: '#3B82F6',
  badge_check_color: '#FFFFFF',
  badge_name: 'Blue badge',
};

export const VerifiedPage: React.FC = () => {
  const navigate = useNavigate();
  const identity = useMemberIdentity();
  const { data: labelData } = useBadgeLabel();
  const label = labelData || 'Verified';
  const status = useBadgeStatus(identity.userId);
  const plansQuery = useQuery({
    queryKey: ['plans', 'verified-levels'],
    queryFn: fetchPlans,
    staleTime: 60 * 1000,
  });

  useEffect(() => {
    document.title = `${label} badges | MySoulmates`;
  }, [label]);

  const paid = useMemo(
    () =>
      (plansQuery.data?.data ?? [])
        .filter((plan) => plan.is_paid ?? plan.price_ngn > 0)
        .sort((a, b) => a.price_ngn - b.price_ngn),
    [plansQuery.data]
  );

  const ownPlanId = status.data?.has_badge ? status.data.plan_id : null;
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedId || paid.length === 0) return;
    setSelectedId(ownPlanId && paid.some((plan) => plan.id === ownPlanId) ? ownPlanId : paid[paid.length - 1].id);
  }, [paid, ownPlanId, selectedId]);

  const selected = paid.find((plan) => plan.id === selectedId) ?? paid[paid.length - 1] ?? null;
  const highestId = paid.length ? paid[paid.length - 1].id : null;
  const firstName = identity.profile?.full_name?.split(' ')[0] || identity.name?.split(' ')[0] || 'You';
  const ownPlan = paid.find((plan) => plan.id === ownPlanId);
  const isOwn = Boolean(selected && ownPlanId && selected.id === ownPlanId);
  const isHighest = Boolean(selected && selected.id === highestId);

  const color = selected?.badge_color || fallback.badge_color!;
  const check = selected?.badge_check_color || fallback.badge_check_color!;
  const badgeName = selected?.badge_name || fallback.badge_name!;
  const tint = color.startsWith('#') ? `${color}12` : '#F5B5441a';

  const goPlans = () => navigate('/plans');

  return (
    <MemberShell active="verified">
      <div className="shell py-6 sm:py-8">
        <div className="mx-auto max-w-2xl">
          <BackButton label="Back" fallback="/dashboard" className="mb-3" />

          <p className="eyebrow">Levels</p>
          <h1 className="mt-1 font-display text-[clamp(1.5rem,4.5vw,1.9rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
            {label} badges
          </h1>

          {selected ? (
            <div
              key={selected.id}
              className="badge-pop mt-4 rounded-lg border border-hairline bg-raised p-5 text-center shadow-raise"
              style={{ borderTopColor: color.startsWith('#') ? color : '#F5B544', borderTopWidth: 3 }}
            >
              <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full" style={{ backgroundColor: tint }}>
                <BadgeCheck size={76} color={color} checkColor={check} title={badgeName} />
              </div>
              <h2 className="mt-3 font-display text-[1.25rem] font-semibold text-ink">{badgeName}</h2>
              <p className="mt-1 text-[0.75rem] font-medium text-ink-muted">
                Comes with {selected.name} ·{' '}
                {selected.duration_days ? `${selected.duration_days} days` : 'your whole plan'}
              </p>

              <p className="mt-4 flex items-center justify-center gap-2 text-[0.875rem] font-semibold text-ink">
                {firstName}
                <BadgeCheck size={18} color={color} checkColor={check} title={badgeName} />
              </p>
              <p className="mt-1 text-[0.75rem] text-ink-faint">How your name looks with this badge</p>
            </div>
          ) : null}

          <p className="mt-4 text-[0.875rem] leading-relaxed text-ink-soft">
            Every paid plan includes a badge. The higher your plan, the more special your colour,
            and it lasts as long as your plan.
          </p>

          <div className="mt-4 space-y-2">
            {paid.map((plan) => {
              const planColor = plan.badge_color || fallback.badge_color!;
              const planCheck = plan.badge_check_color || fallback.badge_check_color!;
              const planBadge = plan.badge_name || fallback.badge_name!;
              const isSelected = selected?.id === plan.id;
              const yours = plan.id === ownPlanId;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => setSelectedId(plan.id)}
                  aria-pressed={isSelected}
                  className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${
                    isSelected ? 'border-brand-line bg-raised shadow-raise' : 'border-hairline bg-raised'
                  }`}
                >
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: planColor.startsWith('#') ? `${planColor}14` : '#F5B5441a' }}
                  >
                    <BadgeCheck size={34} color={planColor} checkColor={planCheck} title={planBadge} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[0.875rem] font-semibold text-ink">{planBadge}</span>
                      {yours && (
                        <span className="rounded-full bg-sunken px-2 py-1 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-ink-muted">
                          Yours
                        </span>
                      )}
                      {plan.id === highestId && (
                        <span className="rounded-full bg-gold-soft px-2 py-1 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-gold">
                          Highest
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block text-[0.75rem] text-ink-muted">
                      {plan.name} · {naira.format(plan.price_ngn)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {selected && (
            <>
              <button
                type="button"
                onClick={goPlans}
                className={`mt-6 w-full ${isHighest ? '' : isOwn ? 'btn-primary' : 'btn-primary'}`}
                style={
                  isHighest
                    ? {
                        background:
                          'linear-gradient(145deg, #FFE08A 0%, #F5B544 55%, #C98A1B 100%)',
                        color: '#2A1A06',
                        minHeight: 48,
                        borderRadius: 9999,
                        fontWeight: 700,
                      }
                    : undefined
                }
              >
                {isOwn
                  ? `Renew ${selected.name} · ${naira.format(selected.price_ngn)}`
                  : `Get the ${badgeName} · ${selected.name} ${naira.format(selected.price_ngn)}`}
                <ArrowRight className="ml-1 inline h-4 w-4" />
              </button>
              <p className="mt-2 text-center text-[0.75rem] text-ink-faint">
                {status.data?.has_badge && ownPlan
                  ? `Your badge: ${status.data.badge_name || ownPlan.badge_name || badgeName} · ${ownPlan.name}${
                      status.data.days_left != null ? ` · ${status.data.days_left} day${status.data.days_left === 1 ? '' : 's'} left` : ''
                    }`
                  : "You don't have a badge yet"}
              </p>
            </>
          )}

          <p className="mt-6 flex items-center gap-2 text-[0.75rem] text-ink-faint">
            <Sparkles className="h-3.5 w-3.5 text-gold" />
            Your badge is decided by your active paid plan, on our server.
          </p>
        </div>
      </div>
    </MemberShell>
  );
};

export default VerifiedPage;
