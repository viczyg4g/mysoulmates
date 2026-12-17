import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Users,
  XCircle,
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { formatLagosDateTime } from '../../utils/format';
import {
  listMemberInterests,
  type InterestCounts,
  type InterestFilter,
  type MemberInterest,
  type MemberInterestStatus,
} from '../../services/adminInterests';

const EMPTY_COUNTS: InterestCounts = { awaiting: 0, accepted: 0, declined: 0, expired: 0, all: 0 };

const STATUS_META: Record<
  MemberInterestStatus,
  { label: string; className: string; icon: React.ElementType }
> = {
  pending: {
    label: 'Awaiting reply',
    className: 'bg-gold-soft text-gold border-gold-line',
    icon: Clock,
  },
  admin_reviewing: {
    label: 'With the team',
    className: 'bg-blue-50 text-blue-900 border-blue-200',
    icon: Users,
  },
  accepted: {
    label: 'Accepted · connected',
    className: 'bg-trust-soft text-trust border-trust-soft',
    icon: CheckCircle2,
  },
  admin_approved: {
    label: 'Approved by team',
    className: 'bg-trust-soft text-trust border-trust-soft',
    icon: CheckCircle2,
  },
  declined: {
    label: 'Not interested',
    className: 'bg-sunken text-ink-soft border-hairline',
    icon: XCircle,
  },
  admin_rejected: {
    label: 'Declined by team',
    className: 'bg-sunken text-ink-soft border-hairline',
    icon: XCircle,
  },
  expired: {
    label: 'Expired · no reply',
    className: 'bg-sunken text-sunken0 border-hairline',
    icon: AlertCircle,
  },
};

const FILTERS: { key: InterestFilter; label: string }[] = [
  { key: 'awaiting', label: 'Awaiting reply' },
  { key: 'all', label: 'All interests' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'declined', label: 'Not interested' },
  { key: 'expired', label: 'Expired' },
];

function firstName(name: string | null | undefined): string {
  return (name || 'Member').trim().split(' ')[0];
}

/** Stored numbers are 234XXXXXXXXXX; normalise anything else before wa.me. */
function waNumber(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (/^234[0-9]{10}$/.test(digits)) return digits;
  if (/^0[0-9]{10}$/.test(digits)) return `234${digits.slice(1)}`;
  if (/^[789][0-9]{9}$/.test(digits)) return `234${digits}`;
  return digits;
}

function waLink(raw: string | null, message: string): string | null {
  const number = waNumber(raw);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

function nudgeMessage(item: MemberInterest): string {
  const sender = firstName(item.sender?.full_name);
  const receiver = firstName(item.receiver?.full_name);
  return `Hi ${receiver}, this is the MySoulmates matchmaking desk. ${sender} has shown interest in your profile and is still waiting for your reply. Please open your MySoulmates dashboard to accept or decline — or reply here and we will help you decide.`;
}

function senderMessage(item: MemberInterest): string {
  const sender = firstName(item.sender?.full_name);
  const receiver = firstName(item.receiver?.full_name);
  if (item.status === 'accepted' || item.status === 'admin_approved') {
    return `Hi ${sender}, this is the MySoulmates desk. ${receiver} accepted your interest — you can now say hello.`;
  }
  return `Hi ${sender}, this is the MySoulmates desk following up on the interest you sent to ${receiver}. We are keeping an eye on it for you.`;
}

function daysWaiting(createdAt: string): number {
  const ms = Date.now() - new Date(createdAt).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

function initials(name: string | null | undefined): string {
  return (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

const Avatar: React.FC<{ name: string | null; url: string | null }> = ({ name, url }) => (
  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hairline bg-sunken font-mono text-xs font-bold text-ink-soft">
    {url ? (
      <img src={url} alt={name || 'Member'} className="h-full w-full object-cover" />
    ) : (
      initials(name)
    )}
  </span>
);

const PersonLine: React.FC<{
  role: 'sender' | 'receiver';
  name: string | null;
  age: number | null;
  occupation: string | null;
  state: string | null;
  url: string | null;
  whatsapp: string | null;
}> = ({ role, name, age, occupation, state, url, whatsapp }) => (
  <div className="flex min-w-0 items-center gap-3">
    <Avatar name={name} url={url} />
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-ink">{name || 'Unknown member'}</p>
      <p className="truncate text-[0.75rem] text-ink-faint">
        {[age ? `${age}` : null, occupation, state].filter(Boolean).join(' · ') || 'No profile details'}
      </p>
      <p className="font-mono text-[0.75rem] uppercase tracking-wide text-sunken0">
        {role === 'sender' ? 'Sent the interest' : 'Receiving'} ·{' '}
        {whatsapp ? 'WhatsApp on file' : 'No WhatsApp number'}
      </p>
    </div>
  </div>
);

export const AdminInterestsPage: React.FC = () => {
  const [items, setItems] = useState<MemberInterest[]>([]);
  const [counts, setCounts] = useState<InterestCounts>(EMPTY_COUNTS);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<InterestFilter>('awaiting');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await listMemberInterests('all');
    if (res.error || !res.data) {
      setError(res.error || 'Could not load member interests.');
      setLoading(false);
      return;
    }
    setItems(res.data.rows);
    setCounts(res.data.counts);

    const paths = Array.from(
      new Set(
        res.data.rows
          .flatMap((item) => [item.sender?.photo_path ?? null, item.receiver?.photo_path ?? null])
          .filter((path): path is string => Boolean(path))
      )
    );

    if (paths.length && supabaseAdmin) {
      const { data } = await supabaseAdmin.storage
        .from('profile-photos')
        .createSignedUrls(paths, 3600);
      const map: Record<string, string> = {};
      for (const entry of data ?? []) {
        if (entry?.path && entry.signedUrl) map[entry.path] = entry.signedUrl;
      }
      setUrls(map);
    }

    setLoading(false);
  };

  useEffect(() => {
    document.title = 'Member interests | MySoulmates admin';
    void load();
  }, []);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchesFilter =
        filter === 'all'
          ? true
          : filter === 'awaiting'
            ? item.status === 'pending' || item.status === 'admin_reviewing'
            : filter === 'accepted'
              ? item.status === 'accepted' || item.status === 'admin_approved'
              : filter === 'declined'
                ? item.status === 'declined' || item.status === 'admin_rejected'
                : item.status === 'expired';
      if (!matchesFilter) return false;
      if (!term) return true;
      return [item.sender?.full_name, item.receiver?.full_name]
        .filter(Boolean)
        .some((name) => (name as string).toLowerCase().includes(term));
    });
  }, [items, filter, search]);

  const awaiting = counts.awaiting;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div className="space-y-1">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-brand">
            Matchmaking desk
          </span>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">Member interests</h1>
          <p className="max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-sm">
            Every interest one member has shown in another, how the other person responded, and both
            WhatsApp numbers so you can step in when someone has not replied.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-md border border-hairline px-4 py-3 text-xs font-semibold text-ink-soft transition-colors hover:bg-sunken disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-gold-line/70 bg-gold-soft/60 p-4">
          <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-gold">Awaiting reply</p>
          <p className="mt-1 font-display text-2xl font-bold text-ink">{counts.awaiting}</p>
          <p className="text-[0.75rem] text-ink-muted">No answer yet, or with the team</p>
        </div>
        <div className="rounded-lg border border-trust-soft bg-trust-soft/60 p-4">
          <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-trust">Accepted</p>
          <p className="mt-1 font-display text-2xl font-bold text-ink">{counts.accepted}</p>
          <p className="text-[0.75rem] text-ink-muted">Both said yes — connected</p>
        </div>
        <div className="rounded-lg border border-hairline bg-sunken p-4">
          <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-soft">
            Not interested
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-ink">{counts.declined}</p>
          <p className="text-[0.75rem] text-ink-muted">Declined or turned down by the team</p>
        </div>
        <div className="rounded-lg border border-hairline bg-sunken p-4">
          <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-soft">Expired</p>
          <p className="mt-1 font-display text-2xl font-bold text-ink">{counts.expired}</p>
          <p className="text-[0.75rem] text-ink-muted">14 days passed with no reply</p>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-3 py-3 text-sm text-brand-deep">
          <AlertCircle className="mt-1 h-4 w-4 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((option) => {
            const count =
              option.key === 'all'
                ? counts.all
                : option.key === 'awaiting'
                  ? counts.awaiting
                  : option.key === 'accepted'
                    ? counts.accepted
                    : option.key === 'declined'
                      ? counts.declined
                      : counts.expired;
            return (
              <button
                key={option.key}
                type="button"
                onClick={() => setFilter(option.key)}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  filter === option.key
                    ? 'bg-brand text-white'
                    : 'border border-hairline bg-raised text-ink-soft hover:bg-sunken'
                }`}
              >
                {option.label} ({count})
              </button>
            );
          })}
        </div>

        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sunken0" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search a member's name"
            className="w-full rounded-md border border-hairline bg-raised py-3 pl-8 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
          />
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-lg border border-hairline bg-raised py-20">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-12 text-center">
          <Heart className="mx-auto h-6 w-6 text-brand" />
          <p className="mt-2 text-sm font-semibold text-ink">
            {search.trim() ? 'No interest matches that name' : 'Nothing in this queue'}
          </p>
          <p className="mt-1 text-xs text-ink-faint">
            {filter === 'awaiting'
              ? 'Every interest has been answered. New ones appear here the moment a member taps “I’m interested”.'
              : 'Try another filter to see the rest of the interest history.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((item) => {
            const meta = STATUS_META[item.status] ?? STATUS_META.expired;
            const StatusIcon = meta.icon;
            const waiting = item.status === 'pending' || item.status === 'admin_reviewing';
            const nudge = waLink(item.receiver_whatsapp, nudgeMessage(item));
            const senderWa = waLink(item.sender_whatsapp, senderMessage(item));
            const receiverWa = waLink(
              item.receiver_whatsapp,
              `Hi ${firstName(item.receiver?.full_name)}, this is the MySoulmates desk about an interest from ${firstName(item.sender?.full_name)}.`
            );

            return (
              <div
                key={item.id}
                className="rounded-lg border border-hairline bg-raised p-4 shadow-raise sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[0.75rem] font-semibold ${meta.className}`}
                  >
                    <StatusIcon className="h-3 w-3" />
                    {meta.label}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-ink-faint">
                    <span className="rounded-full border border-hairline px-2 py-1 font-semibold text-ink-soft">
                      {item.type === 'intro_request' ? 'Team introduction' : 'Direct interest'}
                    </span>
                    <span>Sent {formatLagosDateTime(item.created_at)}</span>
                    {waiting && (
                      <span className="font-semibold text-gold">
                        · waiting {daysWaiting(item.created_at)}d
                      </span>
                    )}
                    {item.responded_at && (
                      <span>· answered {formatLagosDateTime(item.responded_at)}</span>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                  <PersonLine
                    role="sender"
                    name={item.sender?.full_name ?? null}
                    age={item.sender?.age ?? null}
                    occupation={item.sender?.occupation ?? null}
                    state={item.sender?.state_of_residence ?? null}
                    url={item.sender?.photo_path ? urls[item.sender.photo_path] ?? null : null}
                    whatsapp={item.sender_whatsapp}
                  />
                  <ArrowRight className="hidden h-4 w-4 shrink-0 text-sunken0 sm:block" />
                  <PersonLine
                    role="receiver"
                    name={item.receiver?.full_name ?? null}
                    age={item.receiver?.age ?? null}
                    occupation={item.receiver?.occupation ?? null}
                    state={item.receiver?.state_of_residence ?? null}
                    url={item.receiver?.photo_path ? urls[item.receiver.photo_path] ?? null : null}
                    whatsapp={item.receiver_whatsapp}
                  />
                </div>

                {item.note && (
                  <p className="mt-3 rounded-md border-l-2 border-brand-line bg-sunken px-3 py-2 text-xs italic text-ink-soft">
                    “{item.note}”
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-sunken pt-3">
                  {waiting ? (
                    nudge ? (
                      <a
                        href={nudge}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-md bg-trust px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Nudge {firstName(item.receiver?.full_name)} on WhatsApp
                      </a>
                    ) : (
                      <span className="inline-flex items-center gap-2 rounded-md border border-hairline bg-sunken px-3 py-2 text-xs font-semibold text-ink-faint">
                        <MessageCircle className="h-3.5 w-3.5" />
                        No WhatsApp number for {firstName(item.receiver?.full_name)}
                      </span>
                    )
                  ) : null}

                  {senderWa ? (
                    <a
                      href={senderWa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-md border border-hairline px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-sunken"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp {firstName(item.sender?.full_name)}
                    </a>
                  ) : null}

                  {!waiting && receiverWa ? (
                    <a
                      href={receiverWa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-md border border-hairline px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-sunken"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp {firstName(item.receiver?.full_name)}
                    </a>
                  ) : null}

                  {item.type === 'intro_request' && (
                    <Link
                      to="/admin/introductions"
                      className="inline-flex items-center gap-2 rounded-md border border-hairline px-3 py-2 text-xs font-semibold text-brand transition-colors hover:bg-brand-soft"
                    >
                      Review in Introductions
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}

                  <Link
                    to={`/admin/profiles/${item.sender?.id}`}
                    className="ml-auto text-xs font-semibold text-ink-faint hover:text-brand"
                  >
                    Open sender profile
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="pb-2 text-center text-[0.75rem] text-ink-faint">
        Showing {visible.length} of {items.length} interests · open WhatsApp on the desk phone to send
        a nudge.
      </p>
    </div>
  );
};

export default AdminInterestsPage;
