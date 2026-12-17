/**
 * Admin → Activity: who is doing what today.
 *
 * Counters come from the activity log, except payments, which are summed from
 * the payments table so a webhook retry can never inflate them. Profile views
 * are a per-member daily count, never one row per view.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CreditCard,
  Eye,
  Heart,
  Loader2,
  LogIn,
  MessageCircle,
  RefreshCw,
  Sparkles,
  UserPlus,
  Zap,
} from 'lucide-react';
import {
  fetchActivityFeed,
  fetchActivitySettings,
  fetchActivityToday,
  setActivityLogging,
  type ActivityEvent,
  type ActivityEventType,
  type ActivityFilter,
  type ActivityToday,
} from '../../services/activity';

const FILTERS: { key: ActivityFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'logins', label: 'Logins' },
  { key: 'messages', label: 'Messages' },
  { key: 'interests', label: 'Interests' },
  { key: 'signups', label: 'Signups' },
  { key: 'payments', label: 'Payments' },
];

const naira = (value: number) => `₦${Math.round(value).toLocaleString('en-NG')}`;

function relativeTime(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  const days = Math.floor(seconds / 86400);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function sentence(event: ActivityEvent): string {
  const actor = event.actor_name || 'A member';
  const target = event.target_name || 'a member';
  const plan = String(event.meta?.plan_name ?? 'a plan');
  const amount = Number(event.meta?.amount_ngn ?? 0);
  const state = String(event.meta?.state ?? '').trim();

  switch (event.event_type) {
    case 'login':
      return `${actor} logged in`;
    case 'message_sent':
      return `${actor} messaged ${target}`;
    case 'interest_sent':
      return `${actor} showed interest in ${target}`;
    case 'connection_used':
      return `${actor} used a connection on ${target}`;
    case 'signup':
      return `New signup — ${actor}${state ? `, ${state}` : ''}`;
    case 'payment':
      return `${actor} paid — ${plan} ${naira(amount)}`;
    case 'plan_change':
      return `${actor} plan changed — ${plan}`;
    default:
      return `${actor} did something`;
  }
}

const eventIcon = (type: ActivityEventType) => {
  switch (type) {
    case 'login':
      return LogIn;
    case 'signup':
      return UserPlus;
    case 'message_sent':
      return MessageCircle;
    case 'interest_sent':
      return Heart;
    case 'connection_used':
      return Zap;
    case 'payment':
      return CreditCard;
    case 'plan_change':
      return Sparkles;
    default:
      return Eye;
  }
};

const Counter: React.FC<{ label: string; value: string; icon: React.ElementType }> = ({
  label,
  value,
  icon: Icon,
}) => (
  <div className="rounded-lg border border-hairline bg-raised p-4 shadow-raise">
    <div className="flex items-center gap-2 text-ink-faint">
      <Icon className="h-3.5 w-3.5" />
      <span className="text-[0.75rem] font-semibold uppercase tracking-wider">{label}</span>
    </div>
    <p className="mt-2 font-display text-xl font-semibold tabular-nums text-ink sm:text-2xl">
      {value}
    </p>
  </div>
);

export const AdminActivityPage: React.FC = () => {
  const [today, setToday] = useState<ActivityToday | null>(null);
  const [feed, setFeed] = useState<ActivityEvent[]>([]);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [logging, setLogging] = useState(true);
  const [loading, setLoading] = useState(true);
  const [feedLoading, setFeedLoading] = useState(false);
  const [busyKnob, setBusyKnob] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    const [stats, settings, events] = await Promise.all([
      fetchActivityToday(),
      fetchActivitySettings(),
      fetchActivityFeed(filter),
    ]);
    setToday(stats);
    if (settings) setLogging(settings.logging);
    setFeed(events);
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Keep the page current while it is open.
  useEffect(() => {
    const timer = window.setInterval(() => void loadAll(), 30000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  const changeFilter = async (next: ActivityFilter) => {
    if (next === filter) return;
    setFilter(next);
    setFeedLoading(true);
    const events = await fetchActivityFeed(next);
    setFeed(events);
    setFeedLoading(false);
  };

  const toggleLogging = async (enabled: boolean) => {
    if (busyKnob || enabled === logging) return;
    setBusyKnob(true);
    setNotice(null);
    setError(null);
    const res = await setActivityLogging(enabled);
    if (res.ok) {
      setLogging(enabled);
      setNotice(
        enabled
          ? 'Activity logging is ON. New events will appear here.'
          : 'Activity logging is OFF. New events are no longer recorded; existing rows stay.'
      );
    } else {
      setError(res.message || 'Could not save the setting.');
    }
    setBusyKnob(false);
  };

  const viewers = useMemo(() => today?.viewers ?? [], [today]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-brand">
            Activity
          </span>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">Who is doing what</h1>
          <p className="max-w-2xl text-[0.875rem] text-ink-muted">
            Today only, in Lagos time. The newest event is first. Rows older than 90 days are
            removed automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="btn-secondary !min-h-[36px] !text-[0.75rem] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-trust-soft bg-trust-soft px-4 py-3 text-[0.75rem] text-trust">
          <Sparkles className="mt-1 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <AlertCircle className="mt-1 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* The admin knob */}
      <section className="rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[0.875rem] font-semibold text-ink">
              Activity logging: <span className={logging ? 'text-trust' : 'text-brand'}>
                {logging ? 'ON' : 'OFF'}
              </span>
            </p>
            <p className="text-[0.75rem] text-ink-muted">
              When it is off, no new rows are written. The page keeps showing the rows it already
              has.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void toggleLogging(true)}
              disabled={busyKnob || logging}
              className="btn-primary !min-h-[36px] !text-[0.75rem] disabled:opacity-40"
            >
              {busyKnob ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Turn on
            </button>
            <button
              type="button"
              onClick={() => void toggleLogging(false)}
              disabled={busyKnob || !logging}
              className="btn-secondary !min-h-[36px] !text-[0.75rem] disabled:opacity-40"
            >
              Turn off
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : (
        <>
          {/* Today's counters */}
          <section>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Counter label="Active users" value={String(today?.active_users ?? 0)} icon={Eye} />
              <Counter label="Logins" value={String(today?.logins ?? 0)} icon={LogIn} />
              <Counter label="Messages" value={String(today?.messages ?? 0)} icon={MessageCircle} />
              <Counter label="Interests" value={String(today?.interests ?? 0)} icon={Heart} />
              <Counter label="New signups" value={String(today?.signups ?? 0)} icon={UserPlus} />
              <Counter label="Payments" value={naira(today?.payments_ngn ?? 0)} icon={CreditCard} />
            </div>
          </section>

          {/* Profile views as a count */}
          <section className="rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:p-5">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-brand" />
              <h2 className="text-[0.875rem] font-semibold text-ink">Profile views today</h2>
            </div>
            {viewers.length === 0 ? (
              <p className="mt-2 text-[0.75rem] text-ink-muted">No profile views yet today.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {viewers.map((viewer) => (
                  <li
                    key={viewer.profile_id}
                    className="flex items-center justify-between gap-3 border-t border-hairline py-2 first:border-t-0"
                  >
                    <span className="truncate text-[0.75rem] text-ink">{viewer.name}</span>
                    <span className="shrink-0 text-[0.75rem] text-ink-muted">
                      viewed {viewer.count} {viewer.count === 1 ? 'profile' : 'profiles'} today
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Filters */}
          <section className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {FILTERS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => void changeFilter(item.key)}
                  className={`rounded-full px-3 py-2 text-[0.75rem] font-semibold transition-colors ${
                    filter === item.key
                      ? 'bg-brand text-white'
                      : 'bg-sunken text-ink-soft hover:bg-hairline'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise">
              <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
                <h2 className="text-[0.875rem] font-semibold text-ink">Latest activity</h2>
                <span className="text-[0.75rem] text-ink-faint">
                  {feedLoading ? 'Updating…' : `${feed.length} shown`}
                </span>
              </div>

              {feedLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-5 w-5 animate-spin text-brand" />
                </div>
              ) : feed.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <p className="text-[0.875rem] font-semibold text-ink">Nothing here yet</p>
                  <p className="mt-1 text-[0.75rem] text-ink-muted">
                    {logging
                      ? 'Events will appear as members use the site.'
                      : 'Activity logging is off, so new events are not recorded.'}
                  </p>
                </div>
              ) : (
                <ul>
                  {feed.map((event) => {
                    const Icon = eventIcon(event.event_type);
                    return (
                      <li
                        key={event.id}
                        className="flex items-center gap-3 border-b border-hairline px-4 py-3 last:border-b-0"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sunken text-brand">
                          <Icon className="h-4 w-4" />
                        </span>
                        <p className="min-w-0 flex-1 text-[0.75rem] leading-snug text-ink">
                          {sentence(event)}
                        </p>
                        <span className="shrink-0 text-[0.75rem] tabular-nums text-ink-faint">
                          {relativeTime(event.created_at)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};

export default AdminActivityPage;
