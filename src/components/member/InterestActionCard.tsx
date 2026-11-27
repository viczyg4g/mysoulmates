import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Flag,
  Heart,
  HeartHandshake,
  Loader2,
  Lock,
  MessageCircle,
  ShieldBan,
  Sparkles,
} from 'lucide-react';
import {
  blockProfile,
  fetchContact,
  fetchInterestState,
  reportProfile,
  respondToInterest,
  sendInterest,
  unblockProfile,
  whatsappUrl,
  type ContactPreference,
  type InterestState,
} from '../../services/interests';

interface Props {
  profileId: string;
  firstName: string;
  contactPreference: ContactPreference;
  hasAccount: boolean;
  onChanged?: () => void;
}

const SAFETY =
  'Take your time, meet in a public place first, and never send money to anyone you meet here.';

export const InterestActionCard: React.FC<Props> = ({
  profileId,
  firstName,
  contactPreference,
  hasAccount,
  onChanged,
}) => {
  const [state, setState] = useState<InterestState | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentStatus, setSentStatus] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [waBusy, setWaBusy] = useState(false);

  const load = useCallback(async () => {
    const next = await fetchInterestState(profileId);
    setState(next);
    setSentStatus(next?.my_status ?? null);
  }, [profileId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Legacy profiles have no login to notify, so the team carries the request.
  const mode: ContactPreference | 'team_only' =
    contactPreference === 'direct_whatsapp'
      ? 'direct_whatsapp'
      : hasAccount
        ? contactPreference
        : 'team_only';

  const connected = Boolean(state?.connected) || sentStatus === 'accepted' || sentStatus === 'admin_approved';
  const pending =
    sentStatus === 'pending' || sentStatus === 'admin_reviewing' || sentStatus === 'admin_rejected';
  const declined = sentStatus === 'declined';
  const blocked = Boolean(state?.blocked);

  const openWhatsApp = async () => {
    setWaBusy(true);
    setError(null);
    const number = await fetchContact(profileId);
    setWaBusy(false);
    if (!number) {
      setError("This number isn't available yet. Send an interest and connect once they accept.");
      return;
    }
    window.open(whatsappUrl(number, firstName), '_blank', 'noopener,noreferrer');
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    const result = await sendInterest(profileId, note);
    setBusy(false);

    if (!result.ok) {
      if (result.error === 'limit_reached') {
        setState((current) => (current ? { ...current, limit_reached: true } : current));
      } else if (result.error === 'cooldown') {
        setState((current) => (current ? { ...current, cooldown: true } : current));
      } else if (result.error === 'blocked') {
        setError('You cannot send an interest to this member.');
      } else if (result.error === 'profile_incomplete') {
        setState((current) => (current ? { ...current, profile_complete: false } : current));
      } else if (result.error === 'direct_contact') {
        await openWhatsApp();
      } else {
        setError('We could not send that just now. Please try again.');
      }
      return;
    }

    setSentStatus((result.status as string) || 'pending');
    setNote('');
    await load();
    onChanged?.();
  };

  const answer = async (accept: boolean) => {
    if (!state?.incoming_interest_id) return;
    setBusy(true);
    await respondToInterest(state.incoming_interest_id, accept);
    setBusy(false);
    await load();
    onChanged?.();
  };

  const doBlock = async () => {
    setBusy(true);
    await blockProfile(profileId);
    setBusy(false);
    setConfirmBlock(false);
    await load();
  };

  const doUnblock = async () => {
    setBusy(true);
    await unblockProfile(profileId);
    setBusy(false);
    await load();
  };

  const doReport = async (reason: string) => {
    setBusy(true);
    await reportProfile(profileId, reason);
    setBusy(false);
    setReporting(false);
    setReported(true);
  };

  const cardClass = 'mt-6 rounded-lg border border-hairline bg-ivory p-4';
  const safety = <p className="mt-3 text-[0.72rem] leading-relaxed text-ink-faint">{SAFETY}</p>;

  if (blocked) {
    return (
      <div className={cardClass}>
        <h2 className="text-[0.95rem] font-semibold text-ink">This profile is hidden</h2>
        <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
          One of you blocked the other, so you can no longer see or contact each other.
        </p>
        {state?.i_blocked_them && (
          <button type="button" onClick={doUnblock} disabled={busy} className="btn-quiet mt-3">
            Unblock
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={cardClass}>
      {connected ? (
        <>
          <h2 className="flex items-center gap-1.5 text-[0.95rem] font-semibold text-ink">
            You're connected! <span aria-hidden="true">🎉</span>
          </h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
            {firstName} accepted. Start with a polite hello — your number is never shown on this
            page, it is fetched only when you tap the button.
          </p>
          <button
            type="button"
            onClick={openWhatsApp}
            disabled={waBusy}
            className="btn-primary mt-3 w-full disabled:opacity-60"
          >
            {waBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" />
            )}
            Connect on WhatsApp
          </button>
          {error && <p className="mt-2 text-[0.75rem] text-brand">{error}</p>}
          {safety}
        </>
      ) : state && !state.profile_complete ? (
        <>
          <h2 className="text-[0.95rem] font-semibold text-ink">Complete your profile to send interests</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
            Add a photo and an About me so {firstName} knows who is reaching out.
          </p>
          <Link to="/me" className="btn-primary mt-3 w-full">
            Complete my profile
          </Link>
          {safety}
        </>
      ) : state?.limit_reached && !pending ? (
        <>
          <h2 className="text-[0.95rem] font-semibold text-ink">Subscribe to open other profiles</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
            Your free plan opens 4 profiles in full. A membership opens any profile you choose, up
            to the number in your plan — and lets you send your interest.
          </p>
          <Link to="/plans" className="btn-primary mt-3 w-full">
            <Sparkles className="h-4 w-4" /> View plans
          </Link>
          {safety}
        </>
      ) : mode === 'direct_whatsapp' ? (
        <>
          <h2 className="text-[0.95rem] font-semibold text-ink">Interested in {firstName}?</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
            Start a respectful conversation directly on WhatsApp.
          </p>
          <button
            type="button"
            onClick={openWhatsApp}
            disabled={waBusy}
            className="btn-primary mt-3 w-full disabled:opacity-60"
          >
            {waBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" />
            )}
            Connect on WhatsApp
          </button>
          {error && <p className="mt-2 text-[0.75rem] text-brand">{error}</p>}
          {safety}
        </>
      ) : mode === 'team_only' || mode === 'admin_intro' ? (
        <>
          <h2 className="flex items-center gap-1.5 text-[0.95rem] font-semibold text-ink">
            <HeartHandshake className="h-4 w-4 text-trust" /> Interested in {firstName}?
          </h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
            {firstName} prefers introductions through the MySoulmates team. Request an introduction
            and our team will reach out to {firstName} for you.
          </p>

          {pending ? (
            <div className="mt-3">
              <button type="button" disabled className="btn-secondary w-full opacity-80">
                <Check className="h-4 w-4" />
                Introduction requested ✓ — our team will be in touch
              </button>
            </div>
          ) : (
            <>
              <label htmlFor="intro-note" className="mt-3 block text-[0.74rem] font-semibold text-ink">
                Add a short, respectful note (optional)
              </label>
              <textarea
                id="intro-note"
                rows={3}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="A sentence about you and what you are looking for."
                className="mt-1 w-full rounded-md border border-hairline-strong bg-raised px-3 py-2 text-[0.84rem] leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
              <p className="mt-1 text-right text-[0.66rem] text-ink-faint">{note.length}/300</p>
              <button type="button" onClick={send} disabled={busy} className="btn-primary mt-2 w-full disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <HeartHandshake className="h-4 w-4" />}
                Request an introduction
              </button>
              {state?.cooldown && (
                <p className="mt-2 text-[0.72rem] leading-relaxed text-ink-muted">
                  You already reached out recently. You can request again after 30 days.
                </p>
              )}
              {error && <p className="mt-2 text-[0.75rem] text-brand">{error}</p>}
            </>
          )}
          {safety}
        </>
      ) : (
        <>
          <h2 className="text-[0.95rem] font-semibold text-ink">Interested in {firstName}?</h2>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-muted">
            {firstName} prefers to see who's interested first. Send your interest; if {firstName} is
            interested too, you'll both be able to connect on WhatsApp.
          </p>

          {sentStatus === 'accepted' ? (
            <button type="button" onClick={openWhatsApp} className="btn-primary mt-3 w-full">
              <MessageCircle className="h-4 w-4" /> Connect on WhatsApp
            </button>
          ) : pending || declined ? (
            <div className="mt-3">
              <button type="button" disabled className="btn-secondary w-full opacity-80">
                <Check className="h-4 w-4" />
                {pending && sentStatus === 'pending'
                  ? `Interest sent ✓ — waiting for ${firstName}`
                  : 'Interest sent'}
              </button>
              {declined && (
                <p className="mt-2 text-[0.72rem] leading-relaxed text-ink-muted">
                  You can send another interest after 30 days.
                </p>
              )}
            </div>
          ) : (
            <>
              <label htmlFor="interest-note" className="mt-3 block text-[0.74rem] font-semibold text-ink">
                Add a short, respectful note (optional)
              </label>
              <textarea
                id="interest-note"
                rows={3}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="A sentence about you and what you are looking for."
                className="mt-1 w-full rounded-md border border-hairline-strong bg-raised px-3 py-2 text-[0.84rem] leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
              <p className="mt-1 text-right text-[0.66rem] text-ink-faint">{note.length}/300</p>
              <button type="button" onClick={send} disabled={busy} className="btn-primary mt-2 w-full disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Heart className="h-4 w-4" />}
                I'm interested
              </button>
              {state?.cooldown && (
                <p className="mt-2 text-[0.72rem] leading-relaxed text-ink-muted">
                  You already reached out recently. You can try again after 30 days.
                </p>
              )}
              {error && <p className="mt-2 text-[0.75rem] text-brand">{error}</p>}
            </>
          )}
          {safety}
        </>
      )}

      {/* Receiver controls: the sender's profile is being viewed. */}
      {state?.incoming_interest_id && (
        <div className="mt-3 flex flex-col gap-2 border-t border-hairline pt-3 sm:flex-row">
          <button
            type="button"
            onClick={() => answer(true)}
            disabled={busy}
            className="btn-primary flex-1 !min-h-[40px] !text-[0.82rem] disabled:opacity-60"
          >
            <Heart className="h-4 w-4" />
            {state.incoming_type === 'intro_request' ? 'Accept introduction' : 'Interested too'}
          </button>
          <button
            type="button"
            onClick={() => answer(false)}
            disabled={busy}
            className="btn-quiet flex-1 !min-h-[40px] !text-[0.82rem]"
          >
            Not now
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-hairline pt-3">
        {!confirmBlock ? (
          <button
            type="button"
            onClick={() => setConfirmBlock(true)}
            className="inline-flex items-center gap-1 text-[0.72rem] font-medium text-ink-faint transition-colors hover:text-brand"
          >
            <ShieldBan className="h-3.5 w-3.5" /> Block
          </button>
        ) : (
          <span className="inline-flex flex-wrap items-center gap-2 text-[0.72rem] text-ink-muted">
            Block {firstName}?
            <button type="button" onClick={doBlock} disabled={busy} className="font-semibold text-brand">
              Yes, block
            </button>
            <button type="button" onClick={() => setConfirmBlock(false)} className="font-medium text-ink-faint">
              Cancel
            </button>
          </span>
        )}

        {reported ? (
          <span className="inline-flex items-center gap-1 text-[0.72rem] text-trust">
            <Check className="h-3.5 w-3.5" /> Report sent to our team
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="inline-flex items-center gap-1 text-[0.72rem] font-medium text-ink-faint transition-colors hover:text-brand"
          >
            <Flag className="h-3.5 w-3.5" /> Report
          </button>
        )}
      </div>

      {reporting && (
        <div className="mt-3 rounded-md border border-hairline bg-raised p-3">
          <p className="text-[0.78rem] font-semibold text-ink">Why are you reporting this profile?</p>
          <div className="mt-2 space-y-1.5">
            {['Fake profile or photos', 'Inappropriate messages', 'Harassment or abuse', 'Something else'].map(
              (reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => doReport(reason)}
                  disabled={busy}
                  className="block w-full rounded-sm border border-hairline px-2.5 py-2 text-left text-[0.76rem] text-ink transition-colors hover:bg-ivory disabled:opacity-60"
                >
                  {reason}
                </button>
              )
            )}
          </div>
          <button
            type="button"
            onClick={() => setReporting(false)}
            className="mt-2 text-[0.72rem] font-medium text-ink-faint"
          >
            Cancel
          </button>
        </div>
      )}

      <p className="mt-3 flex items-start gap-1.5 text-[0.68rem] leading-relaxed text-ink-faint">
        <Lock className="mt-0.5 h-3 w-3 shrink-0" />
        Your WhatsApp number is never shown on profiles — it is shared only with people you accept.
      </p>
    </div>
  );
};
