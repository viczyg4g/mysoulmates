import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  UserRound,
  XCircle,
} from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { formatLagosDateTime } from '../../utils/format';
import {
  adminContact,
  forwardIntroRequest,
  listIntroRequests,
  listProfileReports,
  rejectIntroRequest,
  resolveProfileReport,
  type IntroRequest,
  type ProfileReport,
} from '../../services/adminInterests';

type RequestTab = 'pending' | 'approved' | 'rejected';

const preferenceLabel: Record<string, string> = {
  interest_first: 'Interest first',
  admin_intro: 'Through the team',
  direct_whatsapp: 'Direct WhatsApp',
};

function personPhoto(path: string | null, urls: Record<string, string>) {
  return path ? urls[path] ?? null : null;
}

export const AdminIntroductionsPage: React.FC = () => {
  const [requests, setRequests] = useState<IntroRequest[]>([]);
  const [reports, setReports] = useState<ProfileReport[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<RequestTab>('pending');
  const [view, setView] = useState<'requests' | 'reports'>('requests');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [contactCard, setContactCard] = useState<{ name: string; number: string | null } | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const [requestsRes, reportsRes] = await Promise.all([listIntroRequests(), listProfileReports()]);

    if (requestsRes.error) setError(requestsRes.error);
    if (requestsRes.data) setRequests(requestsRes.data.requests);
    if (reportsRes.data) setReports(reportsRes.data.reports);

    const paths = [
      ...(requestsRes.data?.requests ?? []).flatMap((item) => [
        item.sender?.photo_path ?? null,
        item.receiver?.photo_path ?? null,
      ]),
      ...(reportsRes.data?.reports ?? []).flatMap((item) => [
        item.reported?.photo_path ?? null,
        item.reporter?.photo_path ?? null,
      ]),
    ].filter((path): path is string => Boolean(path));

    if (paths.length && supabaseAdmin) {
      const unique = Array.from(new Set(paths));
      const { data } = await supabaseAdmin.storage
        .from('profile-photos')
        .createSignedUrls(unique, 3600);
      const map: Record<string, string> = {};
      for (const item of data ?? []) {
        if (item?.path && item.signedUrl) map[item.path] = item.signedUrl;
      }
      setUrls(map);
    }

    setLoading(false);
  };

  useEffect(() => {
    document.title = 'Introductions | MySoulmates admin';
    void load();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const filtered = useMemo(() => {
    if (tab === 'approved') {
      return requests.filter((item) => item.status === 'accepted' || item.status === 'admin_approved');
    }
    if (tab === 'rejected') {
      return requests.filter((item) => item.status === 'admin_rejected');
    }
    return requests.filter((item) => item.status === 'admin_reviewing' || item.status === 'pending');
  }, [requests, tab]);

  const counts = useMemo(
    () => ({
      pending: requests.filter((item) => item.status === 'admin_reviewing' || item.status === 'pending').length,
      approved: requests.filter((item) => item.status === 'accepted' || item.status === 'admin_approved').length,
      rejected: requests.filter((item) => item.status === 'admin_rejected').length,
    }),
    [requests]
  );

  const forward = async (item: IntroRequest) => {
    setBusyId(item.id);
    const res = await forwardIntroRequest(item.id);
    setBusyId(null);
    if (res.error) {
      setToast(res.error);
      return;
    }
    setToast('Forwarded to the receiver.');
    await load();
  };

  const reject = async (item: IntroRequest) => {
    setBusyId(item.id);
    const res = await rejectIntroRequest(item.id);
    setBusyId(null);
    if (res.error) {
      setToast(res.error);
      return;
    }
    setToast('Request rejected. The sender is not told.');
    await load();
  };

  const showContact = async (person: IntroRequest['receiver']) => {
    if (!person) return;
    const res = await adminContact(person.id);
    setContactCard({ name: person.full_name, number: res.data?.whatsapp ?? null });
  };

  const resolveReport = async (report: ProfileReport, status: 'dismissed' | 'actioned') => {
    setBusyId(report.id);
    const res = await resolveProfileReport(report.id, status);
    setBusyId(null);
    if (res.error) {
      setToast(res.error);
      return;
    }
    setToast(status === 'actioned' ? 'Report marked as actioned.' : 'Report dismissed.');
    await load();
  };

  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-rose-900">
              Member safety
            </p>
            <h1 className="mt-1 font-serif text-2xl font-semibold text-stone-900">
              Introduction requests
            </h1>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-stone-600">
              Members who prefer introductions through the team. Check the sender, then forward the
              request. The receiver decides; the sender is never told about a rejection.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setView('requests')}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
              view === 'requests' ? 'bg-rose-900 text-white' : 'bg-white text-stone-600 border border-stone-200'
            }`}
          >
            Requests ({counts.pending})
          </button>
          <button
            type="button"
            onClick={() => setView('reports')}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
              view === 'reports' ? 'bg-rose-900 text-white' : 'bg-white text-stone-600 border border-stone-200'
            }`}
          >
            Reports ({reports.filter((item) => item.status === 'open').length})
          </button>
        </div>

        {toast && (
          <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            {toast}
          </p>
        )}
        {error && (
          <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        {view === 'requests' && (
          <>
            <div className="mt-4 flex gap-1 rounded-lg border border-stone-200 bg-white p-1">
              {(['pending', 'approved', 'rejected'] as RequestTab[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold capitalize ${
                    tab === key ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  {key} ({counts[key]})
                </button>
              ))}
            </div>

            {loading ? (
              <div className="flex justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin text-rose-900" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-stone-300 bg-white px-5 py-14 text-center">
                <p className="text-sm font-semibold text-stone-800">Nothing here</p>
                <p className="mt-1 text-xs text-stone-500">
                  New introduction requests appear as soon as a member sends one.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {filtered.map((item) => (
                  <div key={item.id} className="rounded-lg border border-stone-200 bg-white p-4">
                    <div className="flex flex-wrap items-start gap-4">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-stone-100">
                          {personPhoto(item.sender?.photo_path ?? null, urls) ? (
                            <img
                              src={personPhoto(item.sender?.photo_path ?? null, urls) as string}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-stone-400">
                              <UserRound className="h-5 w-5" />
                            </span>
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-stone-900">
                            {item.sender?.full_name ?? 'Member'}
                            {item.sender?.age ? `, ${item.sender.age}` : ''}
                          </p>
                          <p className="text-xs text-stone-500">
                            {[item.sender?.occupation, item.sender?.state_of_residence]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <p className="mt-1 text-[0.7rem] text-stone-400">
                            {item.sender_recent_interests} interests in the last 30 days ·{' '}
                            {item.sender_open_reports} open report
                            {item.sender_open_reports === 1 ? '' : 's'}
                          </p>
                          {item.sender && (
                            <Link
                              to={`/admin/profiles/${item.sender.id}`}
                              className="mt-1 inline-flex items-center gap-1 text-[0.7rem] font-medium text-rose-900 hover:underline"
                            >
                              Full profile <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>

                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-stone-100">
                          {personPhoto(item.receiver?.photo_path ?? null, urls) ? (
                            <img
                              src={personPhoto(item.receiver?.photo_path ?? null, urls) as string}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-stone-400">
                              <UserRound className="h-5 w-5" />
                            </span>
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-stone-900">
                            {item.receiver?.full_name ?? 'Member'}
                            {item.receiver?.age ? `, ${item.receiver.age}` : ''}
                          </p>
                          <p className="text-xs text-stone-500">
                            {[item.receiver?.occupation, item.receiver?.state_of_residence]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <p className="mt-1 text-[0.7rem] text-stone-400">
                            Prefers {preferenceLabel[item.receiver?.contact_preference ?? ''] ?? 'interest first'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {item.note && (
                      <p className="mt-3 rounded-md bg-stone-50 px-3 py-2 text-xs leading-relaxed text-stone-700">
                        “{item.note}”
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="text-[0.7rem] text-stone-400">
                        {formatLagosDateTime(item.created_at)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[0.65rem] font-semibold ${
                          item.status === 'admin_rejected'
                            ? 'bg-red-50 text-red-700'
                            : item.status === 'accepted' || item.status === 'admin_approved'
                              ? 'bg-emerald-50 text-emerald-700'
                              : item.status === 'admin_reviewing'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {item.status === 'admin_reviewing'
                          ? 'Awaiting team review'
                          : item.status === 'pending'
                            ? 'Forwarded — awaiting receiver'
                            : item.status === 'admin_approved' || item.status === 'accepted'
                              ? 'Connected'
                              : item.status === 'admin_rejected'
                                ? 'Rejected by team'
                                : item.status}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {(item.status === 'admin_reviewing' || item.status === 'admin_rejected') && (
                        <button
                          type="button"
                          onClick={() => void forward(item)}
                          disabled={busyId === item.id}
                          className="inline-flex items-center gap-1.5 rounded-md bg-rose-900 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                        >
                          {busyId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          Forward to {item.receiver?.full_name?.split(' ')[0] ?? 'receiver'}
                        </button>
                      )}
                      {item.status !== 'admin_rejected' &&
                        item.status !== 'accepted' &&
                        item.status !== 'admin_approved' && (
                          <button
                            type="button"
                            onClick={() => void reject(item)}
                            disabled={busyId === item.id}
                            className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => void showContact(item.receiver)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> Contact receiver
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {view === 'reports' && (
          <div className="mt-4 space-y-3">
            {reports.length === 0 ? (
              <div className="rounded-lg border border-dashed border-stone-300 bg-white px-5 py-14 text-center">
                <ShieldAlert className="mx-auto h-6 w-6 text-stone-400" />
                <p className="mt-2 text-sm font-semibold text-stone-800">No reports</p>
                <p className="mt-1 text-xs text-stone-500">
                  Member reports appear here with the reason and both profiles.
                </p>
              </div>
            ) : (
              reports.map((report) => (
                <div key={report.id} className="rounded-lg border border-stone-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                        {report.reason}
                      </p>
                      <p className="mt-0.5 text-xs text-stone-500">
                        Reported: {report.reported?.full_name ?? '—'}
                        {report.reported?.age ? `, ${report.reported.age}` : ''} · From:{' '}
                        {report.reporter?.full_name ?? '—'}
                      </p>
                      {report.details && (
                        <p className="mt-2 rounded-md bg-stone-50 px-3 py-2 text-xs text-stone-700">
                          {report.details}
                        </p>
                      )}
                      <p className="mt-2 text-[0.7rem] text-stone-400">
                        {formatLagosDateTime(report.created_at)} · {report.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {report.reported && (
                        <Link
                          to={`/admin/profiles/${report.reported.id}`}
                          className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                        >
                          Open profile <ExternalLink className="h-3 w-3" />
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => void resolveReport(report, 'actioned')}
                        disabled={busyId === report.id}
                        className="inline-flex items-center gap-1.5 rounded-md bg-rose-900 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Warn / action
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolveReport(report, 'dismissed')}
                        disabled={busyId === report.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {contactCard && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-900/50 p-4"
          onClick={() => setContactCard(null)}
        >
          <div
            className="w-full max-w-sm rounded-lg bg-white p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="text-sm font-semibold text-stone-900">
              Contact {contactCard.name.split(' ')[0]}
            </p>
            {contactCard.number ? (
              <a
                href={`https://wa.me/${contactCard.number.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 block rounded-md bg-stone-50 px-3 py-2 text-center text-sm font-semibold text-rose-900"
              >
                {contactCard.number} — open WhatsApp
              </a>
            ) : (
              <p className="mt-2 text-xs text-stone-500">No number on file for this member.</p>
            )}
            <button
              type="button"
              onClick={() => setContactCard(null)}
              className="mt-3 w-full rounded-md border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminIntroductionsPage;
