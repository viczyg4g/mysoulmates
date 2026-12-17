import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Flag,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  ShieldBan,
  Sparkles,
  Zap,
} from 'lucide-react';
import { ChatActions } from './ChatActions';
import { MotionButton } from '../ui/motion-controls';
import {
  triggerContactAlert,
} from '../../services/contactAlerts';
import {
  blockProfile,
  fetchContact,
  fetchInterestState,
  MIGRATED_WHATSAPP_MESSAGE,
  reportProfile,
  respondToInterest,
  sendMigratedInterest,
  unblockProfile,
  useConnection,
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

type ConfirmKind = 'whatsapp' | 'interest';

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
  /** Set after a direct-WhatsApp connection succeeded. */
  const [whatsappUnlocked, setWhatsappUnlocked] = useState(false);
  /** A migrated member with no usable WhatsApp number. */
  const [noWhatsApp, setNoWhatsApp] = useState(false);
  /** The fallback interest was recorded for a migrated member. */
  const [interestSentInstead, setInterestSentInstead] = useState(false);
  /** Which commit button is waiting for its confirmation. */
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  /** Mirror of the balance so the dialog is right after a spend. */
  const [connectionsLeft, setConnectionsLeft] = useState<number | null>(null);

  const load = useCallback(async () => {
    const next = await fetchInterestState(profileId);
    setState(next);
    setSentStatus(next?.my_status ?? null);
    if (next) setConnectionsLeft(next.connections_left);
  }, [profileId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A migrated member (no login here) has no inbox for a team request, so
  // Connect always means WhatsApp. Members with an account keep their choice.
  const mode: ContactPreference =
    contactPreference === 'direct_whatsapp' || !hasAccount
      ? 'direct_whatsapp'
      : 'interest_first';

  const connected =
    Boolean(state?.connected) ||
    whatsappUnlocked ||
    sentStatus === 'accepted' ||
    sentStatus === 'admin_approved';
  const pending =
    sentStatus === 'pending' || sentStatus === 'admin_reviewing' || sentStatus === 'admin_rejected';
  const declined = sentStatus === 'declined';
  const blocked = Boolean(state?.blocked);

  const left = connectionsLeft ?? state?.connections_left ?? 0;
  const total = state?.connections_total ?? 0;
  const unlimited = total >= 2147483647;
  const outOfConnections = left <= 0 && !connected && !state?.already_connected;

  const openWhatsApp = async () => {
    setWaBusy(true);
    setError(null);
    const number = await fetchContact(profileId);
    setWaBusy(false);
    if (!number) {
      setError("This number isn't available yet. Connect first, then try again.");
      return;
    }
    window.open(whatsappUrl(number, firstName), '_blank', 'noopener,noreferrer');
  };

  /** The confirmation's "Yes, connect". This is the only place that spends. */
  const spend = async (kind: ConfirmKind) => {
    setConfirm(null);
    setBusy(true);
    setError(null);

    const result = await useConnection(profileId, kind === 'whatsapp' ? null : note);
    setBusy(false);

    if (typeof result.connections_left === 'number') setConnectionsLeft(result.connections_left);
    if (typeof result.connections_total === 'number') {
      setState((current) =>
        current ? { ...current, connections_total: result.connections_total! } : current
      );
    }

    if (!result.ok) {
      if (result.error === 'limit_reached') {
        setState((current) => (current ? { ...current, limit_reached: true } : current));
        setConnectionsLeft(0);
      } else if (result.error === 'no_whatsapp') {
        setNoWhatsApp(true);
      } else if (result.error === 'cooldown') {
        setState((current) => (current ? { ...current, cooldown: true } : current));
      } else if (result.error === 'blocked' || result.error === 'profile_not_found') {
        setError('You cannot connect with this member.');
      } else if (result.error === 'profile_incomplete') {
        setState((current) => (current ? { ...current, profile_complete: false } : current));
      } else {
        setError('We could not complete that just now. Please try again.');
      }
      return;
    }

    if (result.action === 'whatsapp') {
      setWhatsappUnlocked(true);
      if (result.contact) {
        window.open(
          whatsappUrl(
            result.contact,
            firstName,
            result.migrated ? MIGRATED_WHATSAPP_MESSAGE : undefined
          ),
          '_blank',
          'noopener,noreferrer'
        );
      }
    } else if (result.status) {
      setSentStatus(result.status);
      setNote('');
      void triggerContactAlert({ type: 'interest', receiverProfileId: profileId });
    }

    await load();
    onChanged?.();
  };

  /** The fallback for a migrated member with no WhatsApp number. */
  const sendInterestInstead = async () => {
    setBusy(true);
    setError(null);
    const result = await sendMigratedInterest(profileId, note);
    setBusy(false);
    if (!result.ok) {
      setError('We could not send that just now. Please try again.');
      return;
    }
    setNoWhatsApp(false);
    setInterestSentInstead(true);
    setSentStatus(result.status ?? 'pending');
    setNote('');
    void triggerContactAlert({ type: 'interest', receiverProfileId: profileId });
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
  const safety = <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-faint">{SAFETY}</p>;

  const confirmLabel =
    confirm === 'whatsapp' ? 'Connect on WhatsApp' : "I'm interested";

  const confirmation = confirm ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm connection"
      className="mt-4 rounded-md border border-gold-line bg-gold-soft p-4"
    >
      <p className="text-[0.875rem] font-semibold leading-relaxed text-ink">
        {unlimited
          ? `Connect with ${firstName}?`
          : `Use 1 of your ${Math.max(left, 1)} connections to connect with ${firstName}?`}
      </p>
      <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
        {unlimited
          ? 'You have unlimited connections. A connection is only used when you tap Connect.'
          : `You have ${left} of ${total} left. A connection is only used when you tap Connect.`}
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <MotionButton
          type="button"
          onClick={() => void spend(confirm)}
          disabled={busy}
          glow
          className="btn-primary flex-1 !min-h-[42px] !text-[0.75rem] disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
          Yes, connect
        </MotionButton>
        <button
          type="button"
          onClick={() => setConfirm(null)}
          className="btn-quiet flex-1 !min-h-[42px] !text-[0.75rem]"
        >
          Cancel
        </button>
      </div>
      <p className="mt-2 text-[0.75rem] text-ink-faint">This will {confirmLabel.toLowerCase()}.</p>
    </div>
  ) : null;

  if (blocked) {
    return (
      <div className={cardClass}>
        <h2 className="text-[0.875rem] font-semibold text-ink">This profile is hidden</h2>
        <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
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
      {/* Chat first, WhatsApp second — only while the chat knob is on. */}
      <ChatActions profileId={profileId} firstName={firstName} />

      {connected ? (
        <>
          <h2 className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
            You're connected! <span aria-hidden="true">🎉</span>
          </h2>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
            {firstName} is one of your connections. Start with a polite hello — the number is
            fetched only when you tap the button.
          </p>
          <MotionButton
            type="button"
            onClick={openWhatsApp}
            disabled={waBusy}
            glow
            className="btn-primary mt-3 w-full disabled:opacity-60"
          >
            {waBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" />
            )}
            Connect on WhatsApp
          </MotionButton>
          {error && <p className="mt-2 text-[0.75rem] text-brand">{error}</p>}
          {safety}
        </>
      ) : state && !state.profile_complete ? (
        <>
          <h2 className="text-[0.875rem] font-semibold text-ink">Complete your profile to send interests</h2>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
            Add a photo and an About me so {firstName} knows who is reaching out.
          </p>
          <Link to="/me" className="btn-primary mt-3 w-full">
            Complete my profile
          </Link>
          {safety}
        </>
      ) : outOfConnections && !pending ? (
        <>
          <h2 className="text-[0.875rem] font-semibold text-ink">No connections left</h2>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
            Your connections are used up, so other profiles are locked. The people you have already
            connected with stay open forever. Renew or upgrade to connect with someone new.
          </p>
          <Link to="/plans" className="btn-primary mt-3 w-full">
            <Sparkles className="h-4 w-4" /> View plans
          </Link>
          {safety}
        </>
      ) : mode === 'direct_whatsapp' ? (
        <>
          <h2 className="text-[0.875rem] font-semibold text-ink">Interested in {firstName}?</h2>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
            Start a respectful conversation directly on WhatsApp.
          </p>
          {pending || noWhatsApp || interestSentInstead ? (
            pending || interestSentInstead ? (
              <button type="button" disabled className="btn-secondary mt-3 w-full opacity-80">
                <Check className="h-4 w-4" /> Interest sent ✓
              </button>
            ) : (
              <div className="mt-3 rounded-md border border-gold-line bg-gold-soft p-3">
                <p className="text-[0.75rem] font-semibold leading-relaxed text-ink">
                  This member can't be contacted on WhatsApp yet. Send interest instead.
                </p>
                <MotionButton
                  type="button"
                  onClick={() => void sendInterestInstead()}
                  disabled={busy}
                  glow
                  className="btn-primary mt-2 w-full !min-h-[40px] !text-[0.75rem] disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Heart className="h-4 w-4" />
                  )}
                  Send interest
                </MotionButton>
              </div>
            )
          ) : (
            <MotionButton
              type="button"
              onClick={() => setConfirm('whatsapp')}
              disabled={busy}
              glow
              className="btn-primary mt-3 w-full disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MessageCircle className="h-4 w-4" />
              )}
              Connect on WhatsApp
            </MotionButton>
          )}
          {confirmation}
          {error && <p className="mt-2 text-[0.75rem] text-brand">{error}</p>}
          {safety}
        </>
      ) : (
        <>
          <h2 className="text-[0.875rem] font-semibold text-ink">Interested in {firstName}?</h2>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
            {firstName} prefers to see who's interested first. Send your interest; if {firstName} is
            interested too, you'll both be able to connect on WhatsApp.
          </p>

          {sentStatus === 'accepted' ? (
            <MotionButton type="button" onClick={openWhatsApp} glow className="btn-primary mt-3 w-full">
              <MessageCircle className="h-4 w-4" /> Connect on WhatsApp
            </MotionButton>
          ) : pending || declined ? (
            <div className="mt-3">
              <button type="button" disabled className="btn-secondary w-full opacity-80">
                <Check className="h-4 w-4" />
                {pending && sentStatus === 'pending'
                  ? `Interest sent ✓ — waiting for ${firstName}`
                  : 'Interest sent'}
              </button>
              {declined && (
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
                  You can send another interest after 30 days.
                </p>
              )}
            </div>
          ) : (
            <>
              <label htmlFor="interest-note" className="mt-3 block text-[0.75rem] font-semibold text-ink">
                Add a short, respectful note (optional)
              </label>
              <textarea
                id="interest-note"
                rows={3}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="A sentence about you and what you are looking for."
                className="mt-1 w-full rounded-md border border-hairline-strong bg-raised px-3 py-2 text-[0.875rem] leading-relaxed text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
              <p className="mt-1 text-right text-[0.75rem] text-ink-faint">{note.length}/300</p>
              <MotionButton
                type="button"
                onClick={() => setConfirm('interest')}
                disabled={busy}
                glow
                className="btn-primary mt-2 w-full disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Heart className="h-4 w-4" />}
                I'm interested
              </MotionButton>
              {confirmation}
              {state?.cooldown && (
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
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
          <MotionButton
            type="button"
            onClick={() => answer(true)}
            disabled={busy}
            glow
            className="btn-primary flex-1 !min-h-[40px] !text-[0.75rem] disabled:opacity-60"
          >
            <Heart className="h-4 w-4" />
            {state.incoming_type === 'intro_request' ? 'Accept introduction' : 'Interested too'}
          </MotionButton>
          <button
            type="button"
            onClick={() => answer(false)}
            disabled={busy}
            className="btn-quiet flex-1 !min-h-[40px] !text-[0.75rem]"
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
            className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-ink-faint transition-colors hover:text-brand"
          >
            <ShieldBan className="h-3.5 w-3.5" /> Block
          </button>
        ) : (
          <span className="inline-flex flex-wrap items-center gap-2 text-[0.75rem] text-ink-muted">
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
          <span className="inline-flex items-center gap-1 text-[0.75rem] text-trust">
            <Check className="h-3.5 w-3.5" /> Report sent to our team
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-ink-faint transition-colors hover:text-brand"
          >
            <Flag className="h-3.5 w-3.5" /> Report
          </button>
        )}
      </div>

      {reporting && (
        <div className="mt-3 rounded-md border border-hairline bg-raised p-3">
          <p className="text-[0.75rem] font-semibold text-ink">Why are you reporting this profile?</p>
          <div className="mt-2 space-y-2">
            {['Fake profile or photos', 'Inappropriate messages', 'Harassment or abuse', 'Something else'].map(
              (reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => doReport(reason)}
                  disabled={busy}
                  className="block w-full rounded-sm border border-hairline px-3 py-2 text-left text-[0.75rem] text-ink transition-colors hover:bg-ivory disabled:opacity-60"
                >
                  {reason}
                </button>
              )
            )}
          </div>
          <button
            type="button"
            onClick={() => setReporting(false)}
            className="mt-2 text-[0.75rem] font-medium text-ink-faint"
          >
            Cancel
          </button>
        </div>
      )}

      <p className="mt-3 flex items-start gap-2 text-[0.75rem] leading-relaxed text-ink-faint">
        <Lock className="mt-1 h-3 w-3 shrink-0" />
        Your WhatsApp number is never shown on profiles — it is shared only with people you accept.
      </p>
    </div>
  );
};
