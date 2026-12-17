import React, { useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  Mail,
  Megaphone,
  RefreshCw,
  Send,
  Users,
  X,
} from 'lucide-react';
import {
  createAnnouncement,
  deactivateAnnouncement,
  getEmailBroadcastAudience,
  listAnnouncements,
  listEmailBroadcasts,
  sendEmailBroadcast,
} from '../../services/adminService';
import {
  AdminAnnouncement,
  EmailBroadcast,
  EmailBroadcastSegment,
} from '../../types/admin';
import { formatLagosDateTime } from '../../utils/format';

const EMAIL_STATUS_LABEL: Record<EmailBroadcast['status'], string> = {
  sending: 'Sending',
  sent: 'Delivered',
  partial: 'Partly delivered',
  failed: 'Failed',
};

/** The audiences the email desk can send to. */
const SEGMENT_OPTIONS: { value: EmailBroadcastSegment; label: string }[] = [
  { value: 'all', label: 'All registered' },
  { value: 'men', label: 'Men' },
  { value: 'women', label: 'Women' },
  { value: 'paid', label: 'Paid (all)' },
  { value: 'unpaid', label: 'Unpaid (all)' },
  { value: 'men_paid', label: 'Men paid' },
  { value: 'men_unpaid', label: 'Men unpaid' },
  { value: 'women_paid', label: 'Women paid' },
  { value: 'women_unpaid', label: 'Women unpaid' },
];

const segmentLabel = (value: string) =>
  SEGMENT_OPTIONS.find((option) => option.value === value)?.label || value;

const emailStatusClass = (status: EmailBroadcast['status']) => {
  if (status === 'sent') return 'bg-trust-soft text-emerald-950';
  if (status === 'partial') return 'bg-gold-soft text-gold';
  if (status === 'failed') return 'bg-brand-soft text-brand';
  return 'bg-sunken text-ink-soft';
};

/**
 * Admin broadcast desk — two channels.
 *
 * In-app: one "general message" shown at the top of every member's account,
 * with a notification and a chime. Only one is live at a time.
 *
 * Email: a direct email to every registered address, including people who
 * signed up and have not come back into the app.
 */
export const AdminAnnouncementsPage: React.FC = () => {
  const [rows, setRows] = useState<AdminAnnouncement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [audience, setAudience] = useState<{ count: number; skipped: number } | null>(null);
  const [isAudienceLoading, setIsAudienceLoading] = useState(true);
  const [isConfirmingEmail, setIsConfirmingEmail] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [segment, setSegment] = useState<EmailBroadcastSegment>('all');
  const [emailRows, setEmailRows] = useState<EmailBroadcast[]>([]);
  const [isEmailHistoryLoading, setIsEmailHistoryLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    const res = await listAnnouncements();
    if (res.error) setError(res.error);
    else setRows(res.data?.rows || []);
    setIsLoading(false);
  };

  const loadAudience = async (value: EmailBroadcastSegment) => {
    setIsAudienceLoading(true);
    setAudience(null);
    const res = await getEmailBroadcastAudience(value);
    if (res.data) setAudience({ count: res.data.count, skipped: res.data.skipped_test });
    else if (res.error) setError(res.error);
    setIsAudienceLoading(false);
  };

  const loadEmailDesk = async () => {
    setIsEmailHistoryLoading(true);

    const [audienceRes, historyRes] = await Promise.all([
      getEmailBroadcastAudience(segment),
      listEmailBroadcasts(),
    ]);

    if (audienceRes.data) {
      setAudience({
        count: audienceRes.data.count,
        skipped: audienceRes.data.skipped_test,
      });
    } else if (audienceRes.error) {
      setError(audienceRes.error);
    }
    setIsAudienceLoading(false);

    if (historyRes.data) setEmailRows(historyRes.data.rows || []);
    else if (historyRes.error) setError(historyRes.error);

    setIsEmailHistoryLoading(false);
  };

  useEffect(() => {
    load();
    loadEmailDesk();
  }, []);

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (title.trim().length < 3 || body.trim().length < 3) {
      setError('Add a title and a message before publishing.');
      return;
    }

    setIsPublishing(true);
    const res = await createAnnouncement(title.trim(), body.trim());
    setIsPublishing(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    setTitle('');
    setBody('');
    setMessage('Your message is live for every member account.');
    await load();
  };

  const handleTakeDown = async (id: string) => {
    setError(null);
    setMessage(null);
    setBusyId(id);
    const res = await deactivateAnnouncement(id);
    setBusyId(null);
    if (res.error) {
      setError(res.error);
      return;
    }
    setMessage('Message taken down. Members no longer see it.');
    await load();
  };

  const handleEmailReview = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (emailSubject.trim().length < 3 || emailBody.trim().length < 3) {
      setError('Add a subject and a message before sending.');
      return;
    }

    setIsConfirmingEmail(true);
  };

  const handleEmailSend = async () => {
    setError(null);
    setMessage(null);
    setIsSendingEmail(true);

    const res = await sendEmailBroadcast(emailSubject.trim(), emailBody.trim(), segment);
    setIsSendingEmail(false);
    setIsConfirmingEmail(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    const sent = res.data?.sent ?? 0;
    const failed = res.data?.failed ?? 0;
    setEmailSubject('');
    setEmailBody('');
    setMessage(
      failed > 0
        ? `Email went to ${sent} inbox${sent === 1 ? '' : 'es'} (${segmentLabel(segment).toLowerCase()}); ${failed} could not be delivered.`
        : `Email sent to ${sent} member${sent === 1 ? '' : 's'} — ${segmentLabel(segment).toLowerCase()}.`
    );
    await loadEmailDesk();
  };

  const active = rows.find((row) => row.is_active) || null;

  return (
    <div className="space-y-6">
      <div className="bg-raised rounded-lg p-6 sm:p-6 border border-hairline shadow-raise flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-brand uppercase tracking-widest font-mono">
            Message desk
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">General message</h1>
          <p className="text-xs sm:text-sm text-sunken0">
            Two ways to reach everyone: a message inside the app, and a direct email to every
            registered address — including members who signed up but have not come back.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            load();
            loadEmailDesk();
          }}
          disabled={isLoading}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {message && (
        <div className="rounded-md bg-trust-soft border border-trust-soft px-4 py-3 text-xs font-semibold text-emerald-950 flex items-center gap-2">
          <Check className="w-4 h-4" />
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-md bg-brand-soft border border-brand-line px-4 py-3 text-xs font-semibold text-brand">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handlePublish}
          className="lg:col-span-2 bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-sunken pb-3">
            <Megaphone className="w-4 h-4 text-brand" />
            <div>
              <h2 className="font-display text-lg font-bold text-ink">In-app message</h2>
              <p className="text-[0.75rem] text-ink-muted">
                Shows on every member&apos;s dashboard with a notification and a chime.
              </p>
            </div>
          </div>

          {active && (
            <p className="rounded-md bg-gold-soft border border-gold-line px-3 py-2 text-[0.75rem] text-gold">
              “{active.title}” is live right now. Publishing replaces it.
            </p>
          )}

          <div>
            <label htmlFor="announcement-title" className="block text-[0.75rem] uppercase font-semibold text-ink-faint mb-2">
              Title
            </label>
            <input
              id="announcement-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
              placeholder="e.g. New profiles this week"
              className="h-11 w-full rounded-md border border-hairline bg-raised px-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="announcement-body" className="block text-[0.75rem] uppercase font-semibold text-ink-faint mb-2">
              Message
            </label>
            <textarea
              id="announcement-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={6}
              maxLength={2000}
              placeholder="What every member should know…"
              className="w-full rounded-md border border-hairline bg-raised px-3 py-3 text-sm leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
            />
            <p className="mt-1 text-[0.75rem] text-ink-faint">{body.length} / 2000</p>
          </div>

          <button
            type="submit"
            disabled={isPublishing}
            className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-3 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
          >
            {isPublishing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            {isPublishing ? 'Publishing…' : 'Publish to every member'}
          </button>
        </form>

        <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-3">
          <h2 className="font-display text-lg font-bold text-ink border-b border-sunken pb-3">
            Recent messages
          </h2>

          {isLoading ? (
            <p className="flex items-center gap-2 text-xs text-ink-muted">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
            </p>
          ) : rows.length === 0 ? (
            <p className="text-xs text-ink-muted">No messages yet.</p>
          ) : (
            <ul className="space-y-3">
              {rows.map((row) => (
                <li key={row.id} className="rounded-md border border-hairline p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-ink leading-snug">{row.title}</p>
                    {row.is_active && (
                      <span className="shrink-0 rounded-xs bg-trust-soft px-2 py-1 text-[0.75rem] font-bold uppercase text-emerald-950">
                        Live
                      </span>
                    )}
                  </div>
                  <p className="text-[0.75rem] leading-snug text-ink-muted line-clamp-3">{row.body}</p>
                  <p className="text-[0.75rem] text-ink-faint font-mono">
                    {formatLagosDateTime(row.created_at)}
                  </p>
                  {row.is_active && (
                    <button
                      type="button"
                      onClick={() => handleTakeDown(row.id)}
                      disabled={busyId === row.id}
                      className="inline-flex items-center gap-1 text-[0.75rem] font-semibold text-brand hover:underline disabled:opacity-50"
                    >
                      {busyId === row.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <X className="w-3 h-3" />
                      )}
                      Take down
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Email channel                                                       */}
      {/* ------------------------------------------------------------------ */}
      <div className="bg-raised rounded-lg border border-hairline shadow-raise overflow-hidden">
        <div className="p-6 border-b border-sunken flex items-start gap-2">
          <Mail className="w-4 h-4 text-brand mt-1" />
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Email broadcast</h2>
            <p className="text-[0.75rem] text-ink-muted">
              Goes to the inbox of every registered account — not just the dashboard. Use it for
              members who registered but have not opened the app in a while.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3">
          <form onSubmit={handleEmailReview} className="lg:col-span-2 p-6 space-y-4">
            <div>
              <label htmlFor="email-segment" className="block text-[0.75rem] uppercase font-semibold text-ink-faint mb-2">
                Who receives this email
              </label>
              <select
                id="email-segment"
                value={segment}
                onChange={(event) => {
                  const next = event.target.value as EmailBroadcastSegment;
                  setSegment(next);
                  setIsConfirmingEmail(false);
                  void loadAudience(next);
                }}
                className="h-11 w-full rounded-md border border-hairline bg-raised px-3 text-sm text-ink focus:border-brand focus:outline-none"
              >
                {SEGMENT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[0.75rem] text-ink-faint">
                Paid means an active plan today. Unpaid is everyone not on an active plan
                (waiting, free or expired). Gender comes from the member&rsquo;s profile.
              </p>
            </div>

            <div className="rounded-md bg-sunken px-3 py-2 text-[0.75rem] leading-relaxed text-ink-muted flex items-start gap-2">
              <Users className="w-3.5 h-3.5 mt-1 shrink-0" />
              <span>
                {isAudienceLoading ? (
                  'Counting registered members…'
                ) : audience ? (
                  <>
                    <strong className="text-ink">{segmentLabel(segment)}</strong>: will go to{' '}
                    <strong className="text-ink">{audience.count}</strong> email
                    address{audience.count === 1 ? '' : 'es'}
                    {audience.skipped > 0
                      ? ` (${audience.skipped} test account${audience.skipped === 1 ? '' : 's'} skipped)`
                      : ''}
                    .
                  </>
                ) : (
                  'The audience could not be loaded. Refresh and try again.'
                )}
              </span>
            </div>

            <div>
              <label htmlFor="email-subject" className="block text-[0.75rem] uppercase font-semibold text-ink-faint mb-2">
                Subject
              </label>
              <input
                id="email-subject"
                value={emailSubject}
                onChange={(event) => setEmailSubject(event.target.value)}
                maxLength={160}
                placeholder="e.g. New profiles picked for you this week"
                className="h-11 w-full rounded-md border border-hairline bg-raised px-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="email-body" className="block text-[0.75rem] uppercase font-semibold text-ink-faint mb-2">
                Email message
              </label>
              <textarea
                id="email-body"
                value={emailBody}
                onChange={(event) => setEmailBody(event.target.value)}
                rows={8}
                maxLength={4000}
                placeholder={'Write the email members will receive…\n\nLeave a blank line between paragraphs.'}
                className="w-full rounded-md border border-hairline bg-raised px-3 py-3 text-sm leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
              <p className="mt-1 text-[0.75rem] text-ink-faint">{emailBody.length} / 4000</p>
            </div>

            {isConfirmingEmail ? (
              <div className="rounded-md border border-brand-line bg-brand-soft px-4 py-3 space-y-3">
                <p className="text-[0.75rem] leading-relaxed text-brand">
                  This will email <strong>{audience?.count ?? 0}</strong> member
                  {audience?.count === 1 ? '' : 's'} in <strong>{segmentLabel(segment)}</strong> right
                  now. It cannot be recalled once sent.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleEmailSend}
                    disabled={isSendingEmail}
                    className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-3 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
                  >
                    {isSendingEmail ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Mail className="w-3.5 h-3.5" />
                    )}
                    {isSendingEmail ? 'Sending…' : `Yes, send to ${audience?.count ?? 0}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConfirmingEmail(false)}
                    disabled={isSendingEmail}
                    className="inline-flex items-center gap-2 rounded-md border border-hairline px-4 py-3 text-xs font-semibold text-ink-soft hover:bg-sunken disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-3 text-xs font-semibold text-white hover:bg-brand-deep"
              >
                <Send className="w-3.5 h-3.5" />
                Review email
              </button>
            )}
          </form>

          <div className="border-t lg:border-t-0 lg:border-l border-sunken p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-ink border-b border-sunken pb-3">
              Recent emails
            </h3>

            {isEmailHistoryLoading ? (
              <p className="flex items-center gap-2 text-xs text-ink-muted">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
              </p>
            ) : emailRows.length === 0 ? (
              <p className="text-xs text-ink-muted">No emails sent yet.</p>
            ) : (
              <ul className="space-y-3">
                {emailRows.map((row) => (
                  <li key={row.id} className="rounded-md border border-hairline p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-ink leading-snug">{row.subject}</p>
                      <span
                        className={`shrink-0 rounded-xs px-2 py-1 text-[0.75rem] font-bold uppercase ${emailStatusClass(
                          row.status
                        )}`}
                      >
                        {EMAIL_STATUS_LABEL[row.status] || row.status}
                      </span>
                    </div>
                    <p className="text-[0.75rem] text-ink-muted">
                      {row.sent_count} of {row.recipients} delivered · {segmentLabel(row.audience)}
                      {row.failed_count > 0 ? ` · ${row.failed_count} failed` : ''}
                    </p>
                    <p className="text-[0.75rem] text-ink-faint font-mono">
                      {formatLagosDateTime(row.created_at)}
                    </p>
                    {row.error && (
                      <p className="text-[0.75rem] leading-snug text-brand">{row.error}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminAnnouncementsPage;
