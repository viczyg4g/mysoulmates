import React, { useEffect, useState } from 'react';
import {
  Activity,
  Loader2,
  RefreshCw,
  Search,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  fetchAdminOnlineOverview,
  fetchAdminOnlineMembers,
  setShowOnlineStatus,
  formatLastSeen,
  type OnlineMember,
} from '../../services/presence';

type Filter = 'all' | 'online' | 'offline';

export const AdminOnlinePage: React.FC = () => {
  const [overview, setOverview] = useState<{
    enabled: boolean;
    online: number;
    activeToday: number;
    offline: number;
    total: number;
  } | null>(null);
  const [members, setMembers] = useState<OnlineMember[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async (nextFilter: Filter = filter, nextSearch: string = search) => {
    setLoading(true);
    setError(null);
    const [ov, list] = await Promise.all([
      fetchAdminOnlineOverview(),
      fetchAdminOnlineMembers({ filter: nextFilter, search: nextSearch }),
    ]);
    if (ov.error || !ov.data) {
      setError(ov.error || 'Could not read presence.');
      setLoading(false);
      return;
    }
    if (list.error) {
      setError(list.error);
      setLoading(false);
      return;
    }
    setOverview(ov.data);
    setMembers(list.members);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeFilter = (next: Filter) => {
    setFilter(next);
    load(next, search);
  };

  const runSearch = () => load(filter, search);

  const toggleKnob = async (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const res = await setShowOnlineStatus(enabled);
    if (res.ok) {
      setOverview((prev) => (prev ? { ...prev, enabled } : prev));
      setNotice(
        enabled
          ? 'Members can now see who is online. Presence was already being recorded; the row and dots appear for them immediately.'
          : 'Online status is hidden from members again. Only you can see it here.'
      );
    } else {
      setError(res.message || 'Could not save the setting.');
    }
    setBusy(false);
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <span className="text-xs font-semibold uppercase tracking-widest text-brand font-mono">
          Presence
        </span>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">Who's online</h1>
        <p className="text-[0.875rem] text-ink-muted max-w-2xl">
          Live presence for members. The knob below ships off: while it is off, only you see this.
        </p>
      </header>

      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-trust-soft bg-trust-soft px-4 py-3 text-[0.75rem] text-trust">
          <Activity className="mt-1 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <Activity className="mt-1 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KNOB */}
      <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Show online status to members</p>
            <h2 className="mt-1 font-display text-xl font-semibold text-ink">
              {overview?.enabled ? 'Visible to members' : 'Admin only'}
            </h2>
            <p className="mt-1 max-w-xl text-[0.75rem] text-ink-muted">
              When this is off, members see no online row and no dots anywhere. When it is on, the
              Discover page shows an "Online now" row and green dots on online profiles. Presence
              is still recorded either way, and this page always works.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.75rem] font-semibold ${
              overview?.enabled ? 'bg-trust-soft text-trust' : 'bg-sunken text-ink-soft'
            }`}
          >
            {overview?.enabled ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {overview?.enabled ? 'ON' : 'OFF'}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => toggleKnob(true)}
            disabled={busy || overview?.enabled === true}
            className="btn-primary disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
            Turn on for members
          </button>
          <button
            type="button"
            onClick={() => toggleKnob(false)}
            disabled={busy || overview?.enabled !== true}
            className="btn-secondary disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <WifiOff className="h-4 w-4" />}
            Turn off
          </button>
        </div>
      </section>

      {/* COUNTS */}
      <section className="grid grid-cols-3 gap-3">
        {[
          { label: 'Online now', value: overview?.online ?? 0, tone: 'text-trust' },
          { label: 'Active today', value: overview?.activeToday ?? 0, tone: 'text-brand' },
          { label: 'Offline', value: overview?.offline ?? 0, tone: 'text-ink-soft' },
        ].map((item) => (
          <div key={item.label} className="rounded-lg border border-hairline bg-raised p-4">
            <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
              {item.label}
            </p>
            <p className={`mt-2 font-display text-2xl font-bold ${item.tone}`}>
              {(item.value ?? 0).toLocaleString()}
            </p>
          </div>
        ))}
      </section>

      {/* FILTERS + SEARCH */}
      <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(['all', 'online', 'offline'] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => changeFilter(f)}
                className={`rounded-full px-3 py-1 text-[0.75rem] font-semibold ${
                  filter === f ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'
                }`}
              >
                {f === 'all' ? 'All' : f === 'online' ? 'Online now' : 'Offline'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
              <input
                type="text"
                value={search}
                placeholder="Name or state"
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') runSearch();
                }}
                className="w-44 rounded-sm border border-hairline bg-raised py-2 pl-8 pr-3 text-[0.75rem] text-ink"
              />
            </div>
            <button
              type="button"
              onClick={runSearch}
              disabled={loading}
              className="btn-secondary disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : members.length === 0 ? (
          <div className="py-12 text-center text-[0.875rem] text-ink-muted">No members match.</div>
        ) : (
          <ul className="mt-4 divide-y divide-hairline">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-3">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    m.status === 'online'
                      ? 'bg-emerald-500'
                      : m.status === 'recent'
                      ? 'bg-amber-400'
                      : 'bg-ink-faint/40'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.875rem] font-semibold text-ink">{m.full_name}</p>
                  <p className="truncate text-[0.75rem] text-ink-muted">
                    {m.gender || '—'} · {m.state || '—'}
                  </p>
                </div>
                <span className="shrink-0 text-[0.75rem] font-medium text-ink-soft">
                  {m.status === 'online' ? 'Online now' : formatLastSeen(m.last_seen_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-[0.75rem] text-ink-faint">
        {overview?.total?.toLocaleString() ?? 0} profiles total. Presence is recorded when a signed-in
        member has the app open and focused, about once a minute; it stops when the tab is
        backgrounded and expires after two minutes.
      </p>
    </div>
  );
};

export default AdminOnlinePage;
