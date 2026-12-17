import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ImageOff,
  MessageCircle,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { formatLagosDateTime } from '../../utils/format';

interface PhotoProblem {
  id: string;
  full_name: string;
  user_id: string | null;
  status: string;
  health: 'missing' | 'unavailable';
  photo_paths: string[] | null;
  checked_at: string;
}

interface PhotoHealth {
  counts: { ok: number; unavailable: number; missing: number; total: number };
  problems: PhotoProblem[];
}

interface IncompleteSignup {
  user_id: string;
  email: string | null;
  full_name: string;
  created_at: string;
  last_sign_in_at: string | null;
  whatsapp: string | null;
  reason: string;
  last_upload_error: string | null;
}

type Tab = 'health' | 'signups';

function whatsAppHref(number: string | null): string {
  if (!number) return '';
  const digits = number.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits.length === 11 && digits.startsWith('0') ? `234${digits.slice(1)}` : digits}`;
}

const AdminPhotoHealthPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('health');
  const [health, setHealth] = useState<PhotoHealth | null>(null);
  const [signups, setSignups] = useState<IncompleteSignup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabaseAdmin) {
      setError('Admin connection is not configured.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const [healthRes, signupsRes] = await Promise.all([
      supabaseAdmin.rpc('admin_photo_health'),
      supabaseAdmin.rpc('admin_incomplete_signups'),
    ]);

    if (healthRes.error) {
      setError(healthRes.error.message);
    } else {
      setHealth(healthRes.data as PhotoHealth);
    }

    if (!signupsRes.error) {
      setSignups((signupsRes.data as IncompleteSignup[]) || []);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    document.title = 'Photo health | MySoulmates admin';
    void load();
  }, [load]);

  const counts = health?.counts;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Photos &amp; sign-ups</h1>
          <p className="mt-1 text-xs text-ink-muted">
            Every profile photo, checked against storage — and everyone whose account never got
            a finished profile.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-md border border-hairline bg-raised px-3 py-2 text-xs font-semibold text-ink-soft hover:bg-sunken disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-check
        </button>
      </div>

      <div className="flex gap-1 rounded-md border border-hairline bg-raised p-1">
        {(
          [
            ['health', 'Photo health'],
            ['signups', 'Incomplete sign-ups'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 rounded-sm px-3 py-2 text-xs font-semibold transition-colors ${
              tab === key ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {label}
            {key === 'signups' && signups.length > 0 ? ` (${signups.length})` : ''}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-sm bg-brand-soft px-3 py-2 text-xs text-brand">
          {error}
        </p>
      )}

      {tab === 'health' && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ['OK', counts?.ok ?? 0, 'text-trust', CheckCircle2],
              ['Unavailable', counts?.unavailable ?? 0, 'text-gold', AlertTriangle],
              ['Missing', counts?.missing ?? 0, 'text-brand', ImageOff],
            ].map(([label, value, tone, Icon]: any) => (
              <div key={label} className="rounded-lg border border-hairline bg-raised p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
                    {label}
                  </span>
                  <Icon className={`h-4 w-4 ${tone}`} />
                </div>
                <p className="mt-1 font-display text-2xl font-semibold text-ink">{value}</p>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-lg border border-hairline bg-raised">
            <div className="border-b border-hairline px-4 py-3">
              <p className="text-xs font-semibold text-ink">
                Profiles needing a photo ({health?.problems.length ?? 0})
              </p>
            </div>
            {loading && !health ? (
              <p className="px-4 py-6 text-xs text-ink-muted">Checking every profile…</p>
            ) : (health?.problems.length ?? 0) === 0 ? (
              <p className="px-4 py-6 text-xs text-ink-muted">
                Every profile photo is present and readable.
              </p>
            ) : (
              <ul className="divide-y divide-hairline">
                {health!.problems.map((problem) => (
                  <li key={problem.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-1 text-[0.75rem] font-semibold uppercase tracking-wide ${
                        problem.health === 'missing'
                          ? 'bg-brand-soft text-brand'
                          : 'bg-gold-soft text-gold'
                      }`}
                    >
                      {problem.health}
                    </span>
                    <Link
                      to={`/admin/profiles/${problem.id}`}
                      className="text-xs font-semibold text-ink hover:underline"
                    >
                      {problem.full_name || 'Unnamed profile'}
                    </Link>
                    <span className="text-[0.75rem] text-ink-faint">{problem.status}</span>
                    <span className="ml-auto max-w-full truncate font-mono text-[0.75rem] text-ink-faint">
                      {(problem.photo_paths && problem.photo_paths[0]) || 'no photo path stored'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {tab === 'signups' && (
        <div className="overflow-hidden rounded-lg border border-hairline bg-raised">
          <div className="border-b border-hairline px-4 py-3">
            <p className="text-xs font-semibold text-ink">
              Accounts without a finished profile ({signups.length})
            </p>
            <p className="mt-1 text-[0.75rem] text-ink-faint">Newest first.</p>
          </div>
          {loading && signups.length === 0 ? (
            <p className="px-4 py-6 text-xs text-ink-muted">Loading…</p>
          ) : signups.length === 0 ? (
            <p className="px-4 py-6 text-xs text-ink-muted">Everyone has a complete profile.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {signups.map((signup) => {
                const wa = whatsAppHref(signup.whatsapp);
                return (
                  <li key={signup.user_id} className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <UserPlus className="h-3.5 w-3.5 text-ink-faint" />
                      <span className="text-xs font-semibold text-ink">
                        {signup.full_name || 'No name yet'}
                      </span>
                      <span className="rounded-full bg-sunken px-2 py-1 text-[0.75rem] font-semibold text-ink-muted">
                        {signup.reason}
                      </span>
                      {wa && (
                        <a
                          href={wa}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-auto inline-flex items-center gap-1 text-[0.75rem] font-semibold text-trust"
                        >
                          <MessageCircle className="h-3 w-3" /> WhatsApp
                        </a>
                      )}
                    </div>
                    <p className="text-[0.75rem] text-ink-muted">{signup.email || 'no email'}</p>
                    <p className="text-[0.75rem] text-ink-faint">
                      Joined {formatLagosDateTime(signup.created_at)} ·{' '}
                      {signup.last_sign_in_at
                        ? `last login ${formatLagosDateTime(signup.last_sign_in_at)}`
                        : 'never signed in'}
                    </p>
                    {signup.last_upload_error && (
                      <p className="rounded-sm bg-brand-soft px-2 py-1 font-mono text-[0.75rem] text-brand">
                        {signup.last_upload_error}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminPhotoHealthPage;
export { AdminPhotoHealthPage };
