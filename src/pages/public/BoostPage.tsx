import React, { useEffect, useMemo, useState } from 'react';
import { MotionButton } from '../../components/ui/motion-controls';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Loader2, Zap } from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { useMemberIdentity } from '../../hooks/useMemberData';
import {
  fetchBoostPackages,
  fetchBoostStatus,
  formatBoostClock,
  formatBoostLength,
  naira,
  startBoostCheckout,
  useFreeBoost,
  type BoostPackage,
  type BoostStatus,
} from '../../services/boost';

const GOLD = '#F5B544';
const RING_RADIUS = 54;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type Selection = { kind: 'free' } | { kind: 'package'; id: string };

export const BoostPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const userId = identity.userId;

  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justBoosted, setJustBoosted] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const purchaseId = searchParams.get('purchase');
  const cancelled = searchParams.get('cancelled') === 'true';

  useEffect(() => {
    document.title = 'Boost your profile | MySoulmates';
  }, []);

  useEffect(() => {
    if (identity.loading) return;
    if (identity.userId) return;
    navigate('/login?next=/boost', { replace: true });
  }, [identity.loading, identity.userId, navigate]);

  const packagesQuery = useQuery({
    queryKey: ['boost-packages'],
    queryFn: fetchBoostPackages,
    staleTime: 30 * 1000,
  });

  const statusQuery = useQuery({
    queryKey: ['boost-status', userId ?? 'anonymous'],
    queryFn: fetchBoostStatus,
    enabled: Boolean(userId),
    staleTime: 0,
    retry: 0,
  });

  const packages = packagesQuery.data ?? [];
  const status: BoostStatus | null = statusQuery.data ?? null;

  const freeMinutes = status?.free_boost_minutes ?? null;
  const hasFree = Boolean(freeMinutes && freeMinutes > 0);

  // Default selection: the free Boost first, else the cheapest package.
  useEffect(() => {
    if (selection) return;
    if (hasFree) {
      setSelection({ kind: 'free' });
      return;
    }
    if (packages.length > 0) {
      const cheapest = [...packages].sort((a, b) => a.price_ngn - b.price_ngn)[0];
      setSelection({ kind: 'package', id: cheapest.id });
    }
  }, [selection, hasFree, packages]);

  // A returning payment: poll until the webhook has created the boost.
  useEffect(() => {
    if (!purchaseId || !status || status.active) return;
    const timer = window.setInterval(() => void statusQuery.refetch(), 3000);
    const stop = window.setTimeout(() => window.clearInterval(timer), 120 * 1000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseId, status?.active]);

  const endsAt = status?.ends_at ? new Date(status.ends_at).getTime() : null;
  const startsAt = status?.starts_at ? new Date(status.starts_at).getTime() : null;
  const remaining = endsAt ? Math.max(endsAt - now, 0) : 0;
  const total = endsAt && startsAt ? Math.max(endsAt - startsAt, 1) : 1;
  const percentLeft = Math.max(0, Math.min(100, Math.round((remaining / total) * 100)));
  const showSuccess = Boolean(status?.active) && (justBoosted || Boolean(purchaseId)) && remaining > 0;

  useEffect(() => {
    if (!showSuccess) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [showSuccess]);

  const selectedPackage = useMemo<BoostPackage | null>(() => {
    if (!selection || selection.kind !== 'package') return null;
    return packages.find((pkg) => pkg.id === selection.id) ?? null;
  }, [selection, packages]);

  const buttonLabel = useMemo(() => {
    if (selection?.kind === 'free') {
      return `Use my free Boost · ${formatBoostLength(freeMinutes)}`;
    }
    if (selectedPackage) {
      return `Pay ${naira(selectedPackage.price_ngn)} · Boost for ${formatBoostLength(
        selectedPackage.duration_minutes
      )}`;
    }
    return 'Choose a Boost';
  }, [selection, freeMinutes, selectedPackage]);

  const refresh = async () => {
    await statusQuery.refetch();
    await queryClient.invalidateQueries({ queryKey: ['boost-status'] });
    await identity.refresh();
  };

  const handleContinue = async () => {
    if (busy || !selection) return;
    setBusy(true);
    setError(null);

    if (selection.kind === 'free') {
      const result = await useFreeBoost();
      setBusy(false);
      if (!result.ok) {
        setError(
          result.error === 'boost_needs_complete_profile'
            ? 'Add a photo and an About me before using your free Boost.'
            : result.error === 'no_credit'
              ? 'Your free Boost is no longer available.'
              : 'We could not start your Boost. Please try again.'
        );
        await refresh();
        return;
      }
      setJustBoosted(true);
      await refresh();
      return;
    }

    const result = await startBoostCheckout(selection.id);
    if (result.status === 'error') {
      setBusy(false);
      setError(result.message || 'Could not start the boost payment.');
    }
  };

  const content = showSuccess && status?.ends_at ? (
    <div className="mx-auto max-w-md space-y-6 py-6 text-center">
      <div className="relative mx-auto h-36 w-36">
        <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
          <circle cx="64" cy="64" r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth="8" className="text-sunken" />
          <circle
            cx="64"
            cy="64"
            r={RING_RADIUS}
            fill="none"
            stroke={GOLD}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - percentLeft / 100)}
            style={{ transition: 'stroke-dashoffset 1s linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Zap className="h-5 w-5" style={{ color: GOLD }} fill={GOLD} />
          <span className="mt-1 font-mono text-[0.875rem] font-semibold tabular-nums text-ink">
            {formatBoostClock(remaining)}
          </span>
          <span className="text-[0.75rem] text-ink-faint">{percentLeft}% left</span>
        </div>
      </div>

      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">You're boosted!</h1>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
          Your profile is shown first in Discover and Find my match until{' '}
          {new Date(status.ends_at).toLocaleTimeString('en-NG', {
            hour: 'numeric',
            minute: '2-digit',
          })}
          . That is {formatBoostLength(status.duration_minutes)} of Boost.
        </p>
      </div>

      <Link to="/dashboard" className="btn-primary w-full">
        Back to Discover
      </Link>
    </div>
  ) : (
    <div className="mx-auto max-w-md py-6">
      <div className="flex flex-col items-center text-center">
        <span
          className="flex h-14 w-14 items-center justify-center rounded-full"
          style={{ backgroundColor: 'rgba(245,181,68,0.16)' }}
        >
          <Zap className="h-7 w-7" style={{ color: GOLD }} fill={GOLD} />
        </span>
        <h1 className="mt-3 font-display text-[1.6rem] font-semibold leading-tight text-ink">
          Boost your profile
        </h1>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
          Be shown first in Discover and Find my match. Choose how long.
        </p>
      </div>

      {status?.active && remaining > 0 && (
        <div className="mt-4 rounded-lg border border-gold-line bg-gold-soft px-4 py-3 text-[0.75rem] text-ink-soft">
          <span className="inline-flex items-center gap-2 font-semibold text-ink">
            <Zap className="h-3.5 w-3.5" style={{ color: GOLD }} fill={GOLD} />
            Boost active
          </span>
          <span className="ml-2">{formatBoostClock(remaining)} left</span>
        </div>
      )}

      {purchaseId && !showSuccess && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-hairline bg-raised px-4 py-3 text-[0.75rem] text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand" />
          Confirming your payment…
        </div>
      )}

      {cancelled && !showSuccess && (
        <div className="mt-4 rounded-lg border border-hairline bg-raised px-4 py-3 text-[0.75rem] text-ink-muted">
          Payment cancelled. Nothing was charged.
        </div>
      )}

      {packagesQuery.isPending || statusQuery.isPending ? (
        <div className="mt-6 space-y-3" aria-hidden>
          {[0, 1, 2].map((index) => (
            <div key={index} className="skeleton h-[68px] w-full rounded-lg" />
          ))}
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {hasFree && (
            <button
              type="button"
              onClick={() => setSelection({ kind: 'free' })}
              aria-pressed={selection?.kind === 'free'}
              className="flex w-full items-center justify-between gap-3 rounded-lg border-2 bg-raised px-4 py-4 text-left transition-colors"
              style={{
                borderColor: selection?.kind === 'free' ? GOLD : 'var(--color-hairline)',
              }}
            >
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
                  <Zap className="h-3.5 w-3.5" style={{ color: GOLD }} fill={GOLD} />
                  Free Boost · {formatBoostLength(freeMinutes)}
                </span>
                <span className="mt-1 block text-[0.75rem] text-ink-muted">
                  Included in your plan
                </span>
              </span>
              <span className="shrink-0 text-[0.75rem] font-semibold" style={{ color: GOLD }}>
                Free
              </span>
            </button>
          )}

          {packages.map((pkg) => {
            const selected = selection?.kind === 'package' && selection.id === pkg.id;
            return (
              <button
                key={pkg.id}
                type="button"
                onClick={() => setSelection({ kind: 'package', id: pkg.id })}
                aria-pressed={selected}
                className="flex w-full items-center justify-between gap-3 rounded-lg border-2 bg-raised px-4 py-4 text-left transition-colors"
                style={{ borderColor: selected ? GOLD : 'var(--color-hairline)' }}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
                    {pkg.label}
                    {pkg.badge_text && (
                      <span
                        className="rounded-full px-2 py-1 text-[0.75rem] font-bold uppercase tracking-[0.06em]"
                        style={{ backgroundColor: 'rgba(245,181,68,0.2)', color: '#8a6114' }}
                      >
                        {pkg.badge_text}
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-[0.75rem] text-ink-muted">
                    Shown first for {formatBoostLength(pkg.duration_minutes)}
                  </span>
                </span>
                <span className="shrink-0 text-[0.875rem] font-semibold text-ink">
                  {naira(pkg.price_ngn)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <p className="mt-4 flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <AlertCircle className="mt-1 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}

      <MotionButton
        type="button"
        onClick={() => void handleContinue()}
        disabled={busy || !selection}
        glow
        className="btn-glow mt-6 w-full rounded-full px-5 py-4 text-[0.875rem] font-bold disabled:opacity-60"
        style={{ backgroundColor: GOLD, color: '#241703' }}
      >
        {busy ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Starting…
          </span>
        ) : (
          buttonLabel
        )}
      </MotionButton>

      <p className="mt-3 text-center text-[0.75rem] leading-relaxed text-ink-faint">
        Boosting again while a Boost is running adds the extra time to it.
      </p>

      <Link
        to="/dashboard"
        className="mt-6 inline-flex items-center gap-2 text-[0.75rem] font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Discover
      </Link>
    </div>
  );

  return (
    <MemberShell active="discover">
      <div className="shell">{content}</div>
    </MemberShell>
  );
};
