import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Download, Loader2, MessageCircle, RefreshCw, Search } from 'lucide-react';
import {
  DEFAULT_ADMIN_WHATSAPP_MESSAGE,
  buildWhatsappLink,
  fetchAdminAccessSettings,
  fetchRegisteredUsers,
  type RegisteredUser,
} from '../../services/access';

type Filter = 'all' | 'male' | 'female' | 'paid' | 'unpaid';

const STATUS_LABEL: Record<string, string> = {
  free: 'Free / legacy',
  awaiting_payment: 'Awaiting payment',
  active: 'Paid',
  expired: 'Expired',
};

const STATUS_CLASS: Record<string, string> = {
  free: 'bg-sunken text-ink-soft',
  awaiting_payment: 'bg-gold-soft text-gold',
  active: 'bg-trust-soft text-trust',
  expired: 'bg-brand-soft text-brand',
};

function csvCell(value: string | null | undefined): string {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export const AdminRegisteredUsersPage: React.FC = () => {
  const [users, setUsers] = useState<RegisteredUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  /** Editable default in Access settings; the shipped text until it loads. */
  const [waTemplate, setWaTemplate] = useState(DEFAULT_ADMIN_WHATSAPP_MESSAGE);

  const load = async () => {
    setIsLoading(true);
    setError(null);
    const [res, settings] = await Promise.all([
      fetchRegisteredUsers(),
      fetchAdminAccessSettings(),
    ]);
    if (res.error) setError(res.error);
    setUsers(res.users);
    if (settings.data?.whatsappMessage) setWaTemplate(settings.data.whatsappMessage);
    setIsLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const day = (user: RegisteredUser) => (user.joinedAt || '').slice(0, 10);
    return {
      total: users.length,
      today: users.filter((user) => day(user) === today).length,
      women: users.filter((user) => user.gender === 'woman').length,
      men: users.filter((user) => user.gender === 'man').length,
      paid: users.filter((user) => user.accountStatus === 'active').length,
      unpaid: users.filter((user) => user.accountStatus === 'awaiting_payment').length,
      free: users.filter(
        (user) => user.accountStatus === 'free' || user.accountStatus === 'expired'
      ).length,
    };
  }, [users]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return users.filter((user) => {
      if (filter === 'male' && user.gender !== 'man') return false;
      if (filter === 'female' && user.gender !== 'woman') return false;
      if (filter === 'paid' && user.accountStatus !== 'active') return false;
      if (filter === 'unpaid' && user.accountStatus !== 'awaiting_payment') return false;
      if (!needle) return true;
      return (
        user.name.toLowerCase().includes(needle) ||
        user.state.toLowerCase().includes(needle)
      );
    });
  }, [users, filter, search]);

  const exportUnpaid = () => {
    const rows = users
      .filter((user) => user.accountStatus === 'awaiting_payment')
      .map((user) =>
        [
          csvCell(user.name),
          csvCell(user.joinedAt ? new Date(user.joinedAt).toISOString().slice(0, 10) : ''),
          csvCell(user.whatsapp),
        ].join(',')
      );
    const csv = ['name,joined,whatsapp', ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mysoulmates-waiting-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const percent = (count: number) =>
    stats.total > 0 ? `${Math.round((count / stats.total) * 100)}%` : '0%';

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand font-mono">
            Access
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">Registered users</h1>
          <p className="text-[0.875rem] text-ink-muted">
            Everyone who finished the quiz or registration, and where they stand.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            disabled={isLoading}
            className="btn-secondary disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link to="/admin/access" className="btn-primary">
            Access settings
          </Link>
        </div>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <AlertCircle className="mt-1 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-hairline bg-raised p-4">
              <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
                Total registered
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-ink">
                {stats.total.toLocaleString()}
              </p>
              <p className="text-[0.75rem] text-trust">+{stats.today} today</p>
            </div>
            <div className="rounded-lg border border-hairline bg-raised p-4">
              <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
                Women
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-ink">
                {stats.women.toLocaleString()}
              </p>
              <p className="text-[0.75rem] text-ink-muted">{percent(stats.women)} of members</p>
            </div>
            <div className="rounded-lg border border-hairline bg-raised p-4">
              <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
                Men
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-ink">
                {stats.men.toLocaleString()}
              </p>
              <p className="text-[0.75rem] text-ink-muted">{percent(stats.men)} of members</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: 'Paid (active)', value: stats.paid, tone: 'text-trust' },
              { label: 'Unpaid (waiting)', value: stats.unpaid, tone: 'text-gold' },
              { label: 'Free / legacy', value: stats.free, tone: 'text-ink' },
            ].map((tile) => (
              <div key={tile.label} className="rounded-lg border border-hairline bg-raised p-4">
                <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
                  {tile.label}
                </p>
                <p className={`mt-2 font-display text-2xl font-bold ${tile.tone}`}>
                  {tile.value.toLocaleString()}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'male', 'female', 'paid', 'unpaid'] as Filter[]).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setFilter(chip)}
                className={`rounded-full px-3 py-2 text-[0.75rem] font-semibold capitalize transition-colors ${
                  filter === chip
                    ? 'bg-brand text-white'
                    : 'border border-hairline bg-raised text-ink-soft hover:bg-sunken'
                }`}
              >
                {chip === 'male' ? 'Male' : chip === 'female' ? 'Female' : chip}
              </button>
            ))}

            <label className="ml-auto flex items-center gap-2 rounded-sm border border-hairline bg-raised px-3 py-2">
              <Search className="h-3.5 w-3.5 text-ink-faint" />
              <input
                type="search"
                value={search}
                placeholder="Name or state"
                onChange={(event) => setSearch(event.target.value)}
                className="w-36 bg-transparent text-[0.75rem] text-ink outline-none sm:w-44"
              />
            </label>

            <button
              type="button"
              onClick={exportUnpaid}
              disabled={stats.unpaid === 0}
              className="btn-secondary disabled:opacity-50"
              title="Name, join date and WhatsApp of waiting members"
            >
              <Download className="h-4 w-4" /> Export waiting
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise">
            <table className="w-full text-left text-[0.75rem]">
              <thead className="border-b border-hairline bg-sunken/60 text-[0.75rem] uppercase tracking-wider text-ink-faint">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Gender</th>
                  <th className="px-4 py-3 font-semibold">State</th>
                  <th className="px-4 py-3 font-semibold">Joined</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Plan</th>
                  <th className="px-4 py-3 font-semibold">WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-ink-muted">
                      No members match this filter.
                    </td>
                  </tr>
                ) : (
                  visible.slice(0, 300).map((user) => (
                    <tr key={user.id} className="border-b border-hairline/60 last:border-0">
                      <td className="px-4 py-3 font-medium text-ink">
                        <Link
                          to={`/admin/profiles/${user.id}`}
                          className="hover:text-brand hover:underline"
                          title="Open this member's detail view"
                        >
                          {user.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 capitalize text-ink-soft">{user.gender || '—'}</td>
                      <td className="px-4 py-3 text-ink-soft">{user.state || '—'}</td>
                      <td className="px-4 py-3 text-ink-muted">
                        {user.joinedAt
                          ? new Date(user.joinedAt).toLocaleDateString('en-NG', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-1 text-[0.75rem] font-semibold ${
                            STATUS_CLASS[user.accountStatus] || 'bg-sunken text-ink-soft'
                          }`}
                        >
                          {STATUS_LABEL[user.accountStatus] || user.accountStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-ink-soft">{user.planName || '—'}</td>
                      <td className="px-4 py-3">
                        {(() => {
                          const link = buildWhatsappLink({
                            phone: user.whatsapp,
                            fullName: user.name,
                            template: waTemplate,
                          });
                          return link ? (
                            <a
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 rounded-full border border-trust-soft bg-trust-soft px-3 py-1 text-[0.75rem] font-semibold text-emerald-950 hover:brightness-95"
                              title={`WhatsApp ${user.whatsapp}`}
                            >
                              <MessageCircle className="h-3 w-3" />
                              Message on WhatsApp
                            </a>
                          ) : (
                            <span
                              className="inline-flex cursor-not-allowed items-center gap-2 rounded-full border border-hairline bg-sunken px-3 py-1 text-[0.75rem] font-semibold text-ink-faint"
                              title="No phone number on this account"
                            >
                              <MessageCircle className="h-3 w-3" />
                              no number
                            </span>
                          );
                        })()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {visible.length > 300 && (
            <p className="text-[0.75rem] text-ink-faint">
              Showing the first 300 of {visible.length.toLocaleString()} members.
            </p>
          )}
        </>
      )}
    </div>
  );
};

export default AdminRegisteredUsersPage;
