import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { useMemberIdentity } from '../../hooks/useMemberData';
import {
  fetchBoostStatus,
  formatBoostClock,
  naira,
  type BoostStatus,
} from '../../services/boost';

const GOLD = '#F5B544';

/**
 * The Boost line inside the Connections card. The browser only counts down for
 * display: every number comes from the server's `ends_at`, and a refetch on
 * focus (or when the clock reaches zero) re-syncs it.
 */
export const BoostStatusRow: React.FC = () => {
  const { userId } = useMemberIdentity();
  const [now, setNow] = useState(() => Date.now());

  const statusQuery = useQuery({
    queryKey: ['boost-status', userId ?? 'anonymous'],
    queryFn: fetchBoostStatus,
    enabled: Boolean(userId),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
    retry: 0,
  });

  const status: BoostStatus | null = statusQuery.data ?? null;
  const endsAt = status?.ends_at ? new Date(status.ends_at).getTime() : null;
  const startsAt = status?.starts_at ? new Date(status.starts_at).getTime() : null;

  // One interval for the whole line; it stops itself once there is nothing to
  // count down.
  useEffect(() => {
    if (!status?.active || !endsAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status?.active, endsAt]);

  const remaining = endsAt ? Math.max(endsAt - now, 0) : 0;
  const total = endsAt && startsAt ? Math.max(endsAt - startsAt, 1) : 1;
  const percentLeft = Math.max(0, Math.min(100, Math.round((remaining / total) * 100)));
  const running = Boolean(status?.active) && remaining > 0;

  // When the clock reaches zero, ask the server once: that call also records
  // the "Your Boost has ended" notification and flips the card to "Not boosted".
  useEffect(() => {
    if (!status?.active || !endsAt || remaining > 0) return;
    void statusQuery.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, status?.active, endsAt]);

  const cheapest = useMemo(
    () => naira(status?.cheapest_price_naira ?? 300),
    [status?.cheapest_price_naira]
  );

  if (statusQuery.isPending) {
    return (
      <div className="mt-3 border-t border-hairline pt-3" aria-hidden>
        <div className="skeleton h-2.5 w-24 rounded-full" />
        <div className="skeleton mt-2 h-1.5 w-full rounded-full" />
      </div>
    );
  }

  return (
    <div className="mt-3 border-t border-hairline pt-3">
      {running ? (
        <div data-testid="boost-status">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[0.72rem] font-semibold text-ink">
              <Zap className="h-3.5 w-3.5" style={{ color: GOLD }} fill={GOLD} />
              Boost active
            </span>
            <span
              data-testid="boost-time-left"
              className="font-mono text-[0.72rem] font-semibold tabular-nums text-ink-soft"
            >
              {formatBoostClock(remaining)}
            </span>
          </div>
          <div
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentLeft}
            aria-label="Boost time remaining"
          >
            <div
              className="h-full rounded-full transition-[width] duration-1000 ease-linear"
              style={{ width: `${percentLeft}%`, backgroundColor: GOLD }}
            />
          </div>
          <p className="mt-1.5 text-[0.66rem] leading-snug text-ink-muted">
            {percentLeft}% left · shown first
          </p>
        </div>
      ) : (
        <div data-testid="boost-status">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.72rem] font-medium text-ink-muted">Not boosted</span>
            <Link
              to="/boost"
              className="inline-flex items-center gap-0.5 text-[0.72rem] font-semibold text-brand hover:underline"
            >
              Boost now →
            </Link>
          </div>
          <p className="mt-1 text-[0.66rem] leading-snug text-ink-faint">
            Be seen first from {cheapest} an hour
          </p>
        </div>
      )}
    </div>
  );
};
