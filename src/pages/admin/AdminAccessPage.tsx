import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
  Save,
  Users,
} from 'lucide-react';
import {
  DEFAULT_ADMIN_WHATSAPP_MESSAGE,
  fetchAdminAccessSettings,
  setAdminWhatsappMessage,
  setFreeConnections,
  setProfileViewNotifications,
  setOnboardingHints,
  setUnlockEmailAlerts,
  sendUnlockAccessEmails,
  setNewUserAccessMode,
  setWomenFreeAccess,
  unlockAllUnpaidUsers,
  adminUpdatePlan,
  setEternalBondLimit,
  setPaymentPageCopy,
  type AdminAccessPlan,
  type AdminAccessSettings,
  type FreeConnectionValue,
} from '../../services/access';
import { formatNaira } from '../../utils/format';

interface PlanDraft {
  price_ngn: string;
  duration_days: string;
  match_limit: string;
  is_featured: boolean;
  is_active: boolean;
}

interface FreeDraft {
  unlimited: boolean;
  value: string;
}

const draftFromFree = (value: FreeConnectionValue): FreeDraft =>
  value === 'unlimited'
    ? { unlimited: true, value: '' }
    : { unlimited: false, value: String(value) };

const FreeRow: React.FC<{
  label: string;
  hint: string;
  draft: FreeDraft;
  disabled: boolean;
  onChange: (next: FreeDraft) => void;
}> = ({ label, hint, draft, disabled, onChange }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-hairline py-3 first:border-t-0">
    <div className="min-w-[10rem] flex-1">
      <p className="text-[0.875rem] font-semibold text-ink">{label}</p>
      <p className="text-[0.75rem] text-ink-muted">{hint}</p>
    </div>
    <label className="flex items-center gap-2 text-[0.75rem] font-medium text-ink-soft">
      Connections
      <input
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        value={draft.value}
        disabled={disabled || draft.unlimited}
        onChange={(event) => onChange({ unlimited: false, value: event.target.value })}
        className="w-20 rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.875rem] text-ink disabled:opacity-40"
      />
    </label>
    <label className="flex items-center gap-2 text-[0.75rem] font-medium text-ink-soft">
      <input
        type="checkbox"
        checked={draft.unlimited}
        disabled={disabled}
        onChange={(event) =>
          onChange({ unlimited: event.target.checked, value: draft.value || '3' })
        }
        className="h-4 w-4 accent-current"
      />
      Unlimited
    </label>
  </div>
);

const draftFrom = (plan: AdminAccessPlan): PlanDraft => ({
  price_ngn: String(plan.price_ngn),
  duration_days: plan.duration_days === null ? '' : String(plan.duration_days),
  match_limit: plan.match_limit === null ? '' : String(plan.match_limit),
  is_featured: plan.is_featured,
  is_active: plan.is_active,
});

export const AdminAccessPage: React.FC = () => {
  const [settings, setSettings] = useState<AdminAccessSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PlanDraft>>({});
  const [bondLimit, setBondLimit] = useState('');
  const [headline, setHeadline] = useState('');
  const [reason, setReason] = useState('');
  const [womenFree, setWomenFree] = useState(false);
  const [waMessage, setWaMessage] = useState('');
  const [freeMen, setFreeMen] = useState<FreeDraft>({ unlimited: false, value: '3' });
  const [freeWomen, setFreeWomen] = useState<FreeDraft>({ unlimited: false, value: '3' });
  const [freeDefault, setFreeDefault] = useState<FreeDraft>({ unlimited: false, value: '3' });
  const [viewNotify, setViewNotify] = useState(true);
  const [onboardingHints, setOnboardingHintsState] = useState(true);
  const [unlockEmailAlerts, setUnlockEmailAlertsState] = useState(true);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchAdminAccessSettings();
    if (res.error || !res.data) {
      setError(res.error || 'Could not read the access settings.');
      setLoading(false);
      return;
    }
    setSettings(res.data);
    setDrafts(Object.fromEntries(res.data.plans.map((plan) => [plan.id, draftFrom(plan)])));
    setBondLimit(String(res.data.eternalBond.limit));
    setWomenFree(res.data.womenFreeAccess);
    setWaMessage(res.data.whatsappMessage || DEFAULT_ADMIN_WHATSAPP_MESSAGE);
    setFreeMen(draftFromFree(res.data.freeConnections.men));
    setFreeWomen(draftFromFree(res.data.freeConnections.women));
    setFreeDefault(draftFromFree(res.data.freeConnections.fallback));
    setViewNotify(res.data.profileViewNotifications);
    setOnboardingHintsState(res.data.onboardingHints);
    setUnlockEmailAlertsState(res.data.unlockEmailAlerts);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const changeMode = async (mode: 'free_access' | 'payment_required') => {
    if (!settings || busy) return;
    setBusy('mode');
    setNotice(null);
    const res = await setNewUserAccessMode(mode);
    if (res.ok) {
      setSettings({ ...settings, mode });
      setNotice(
        mode === 'payment_required'
          ? 'Payment required is now on for NEW sign-ups only. Every member who already registered keeps free access.'
          : 'Free access is now on. New sign-ups get in free, exactly as before.'
      );
    } else {
      setError(res.message || 'Could not save the access mode.');
    }
    setBusy(null);
  };

  const toggleWomenFree = async (enabled: boolean) => {
    if (!settings || busy) return;
    setBusy('women');
    setNotice(null);
    const res = await setWomenFreeAccess(enabled);
    if (res.ok) {
      setWomenFree(enabled);
      setSettings({ ...settings, womenFreeAccess: enabled });
      setNotice(
        enabled
          ? 'Women get free access is ON. Women who register from now on get the free tier (the amount set under Free connections below) even while payment is required. Men still follow the switch above.'
          : 'Women get free access is OFF. Women now follow the switch above exactly like everyone else.'
      );
    } else {
      setError(res.message || 'Could not save the setting.');
    }
    setBusy(null);
  };

  const saveFreeConnections = async () => {
    if (busy) return;
    setError(null);
    const rows = [
      { label: 'Men', draft: freeMen },
      { label: 'Women', draft: freeWomen },
      { label: 'Default', draft: freeDefault },
    ];
    for (const row of rows) {
      if (row.draft.unlimited) continue;
      const raw = row.draft.value.trim();
      if (!/^\d+$/.test(raw)) {
        setError(
          `${row.label}: enter a whole number of connections (0 or more), or switch Unlimited on.`
        );
        return;
      }
    }
    setBusy('free');
    setNotice(null);
    const res = await setFreeConnections({
      men: freeMen.unlimited ? 'unlimited' : Number(freeMen.value),
      women: freeWomen.unlimited ? 'unlimited' : Number(freeWomen.value),
      fallback: freeDefault.unlimited ? 'unlimited' : Number(freeDefault.value),
    });
    if (res.ok) {
      setNotice(
        'Saved. Members who register from now on get these amounts — nobody who already has an account is changed.'
      );
    } else {
      setError(res.message || 'Could not save the free connection amounts.');
    }
    setBusy(null);
  };

  const saveWhatsappMessage = async () => {
    if (busy) return;
    if (waMessage.trim().length < 10) {
      setError('The WhatsApp message is too short.');
      return;
    }
    setBusy('whatsapp');
    setNotice(null);
    const res = await setAdminWhatsappMessage(waMessage.trim());
    if (res.ok) setNotice('The WhatsApp message is saved. Every WhatsApp button now uses it.');
    else setError(res.message || 'Could not save the message.');
    setBusy(null);
  };

  const toggleProfileViewNotifications = async (enabled: boolean) => {
    if (busy) return;
    setBusy('profileViews');
    setNotice(null);
    const res = await setProfileViewNotifications(enabled);
    if (res.ok) {
      setViewNotify(enabled);
      setNotice(
        enabled
          ? 'Profile-view notifications are ON. Members get one grouped "N people viewed your profile" alert.'
          : 'Profile-view notifications are OFF. Views are still recorded and the "Who viewed you" list keeps working, but no bell row or push is sent.'
      );
    } else {
      setError(res.message || 'Could not save the setting.');
    }
    setBusy(null);
  };

  const toggleOnboardingHints = async (enabled: boolean) => {
    if (busy) return;
    setBusy('onboardingHints');
    setNotice(null);
    const res = await setOnboardingHints(enabled);
    if (res.ok) {
      setOnboardingHintsState(enabled);
      setNotice(
        enabled
          ? 'Onboarding hints are ON. New members see the suggestions peek and the location shine.'
          : 'Onboarding hints are OFF. The suggestions peek and the location shine/caption are hidden for everyone.'
      );
    } else {
      setError(res.message || 'Could not save the setting.');
    }
    setBusy(null);
  };

  const toggleUnlockEmail = async (enabled: boolean) => {
    if (busy) return;
    setBusy('unlockEmail');
    setError(null);
    const res = await setUnlockEmailAlerts(enabled);
    if (res.ok) {
      setUnlockEmailAlertsState(enabled);
      setNotice(
        enabled
          ? 'Unlock emails are ON. Newly unlocked members will be emailed.'
          : 'Unlock emails are OFF. Unlocking will not send emails.'
      );
    } else {
      setError(res.message || 'Could not save the unlock email setting.');
    }
    setBusy(null);
  };

  const unlockAll = async () => {
    if (!settings || busy) return;
    const count = settings.unpaid;
    const willEmail = unlockEmailAlerts && count > 0;
    const confirmed = window.confirm(
      willEmail
        ? `Unlock and email ${count} members? They'll be told their account now has free access.`
        : 'Make every waiting member free? Only accounts marked "awaiting payment" are changed. Nobody is locked.'
    );
    if (!confirmed) return;
    setBusy('unlock');
    setNotice(null);
    const res = await unlockAllUnpaidUsers();
    if (res.ok) {
      let message = `${res.unlocked ?? 0} waiting member${(res.unlocked ?? 0) === 1 ? '' : 's'} now have free access.`;
      if (willEmail && (res.profileIds?.length ?? 0) > 0) {
        const emailRes = await sendUnlockAccessEmails(res.profileIds ?? []);
        if (emailRes.ok) {
          message += ` Emailed ${emailRes.sent ?? 0}.`;
        } else {
          message += ` Email failed: ${emailRes.message}`;
        }
      }
      setNotice(message);
      await load();
    } else {
      setError(res.message || 'Could not unlock the waiting members.');
    }
    setBusy(null);
  };

  const savePlan = async (plan: AdminAccessPlan) => {
    const draft = drafts[plan.id];
    if (!draft || busy) return;
    const price = Number(draft.price_ngn);
    if (!Number.isFinite(price) || price < 0) {
      setError('Please enter a valid price for ' + plan.name + '.');
      return;
    }
    setBusy(plan.id);
    setNotice(null);
    const res = await adminUpdatePlan({
      planId: plan.id,
      priceNgn: price,
      durationDays: draft.duration_days === '' ? null : Number(draft.duration_days),
      matchLimit: draft.match_limit === '' ? null : Number(draft.match_limit),
      isFeatured: draft.is_featured,
      isActive: draft.is_active,
    });
    if (res.ok) {
      setNotice(
        `${plan.name} saved. The new price, duration and connections apply to NEW purchases only.`
      );
      await load();
    } else {
      setError(res.message || 'Could not save the plan.');
    }
    setBusy(null);
  };

  const saveBondLimit = async () => {
    const limit = Number(bondLimit);
    if (!Number.isFinite(limit) || limit < 0) {
      setError('Please enter a valid Eternal Bond monthly limit.');
      return;
    }
    setBusy('bond');
    setNotice(null);
    const res = await setEternalBondLimit(limit);
    if (res.ok) {
      setNotice(`Eternal Bond is limited to ${limit} introductions a month from now on.`);
      await load();
    } else {
      setError(res.message || 'Could not save the limit.');
    }
    setBusy(null);
  };

  const saveCopy = async () => {
    setBusy('copy');
    setNotice(null);
    const res = await setPaymentPageCopy(headline || null, reason || null);
    if (res.ok) {
      setNotice('The payment page copy is saved.');
    } else {
      setError(res.message || 'Could not save the copy.');
    }
    setBusy(null);
  };

  const paymentRequired = settings?.mode === 'payment_required';

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <span className="text-xs font-semibold uppercase tracking-widest text-brand font-mono">
          Access
        </span>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">Pay before access</h1>
        <p className="text-[0.875rem] text-ink-muted max-w-2xl">
          The switch below is off by default. While it is off the site behaves exactly as it does
          today. It is read once, when somebody registers, so flipping it never changes anybody who
          already has an account.
        </p>
      </header>

      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-trust-soft bg-trust-soft px-4 py-3 text-[0.75rem] text-trust">
          <CheckCircle2 className="mt-1 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-[0.75rem] text-brand">
          <AlertCircle className="mt-1 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : !settings ? (
        <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-12 text-center">
          <p className="text-[0.875rem] text-ink-muted">
            The access settings could not load. Tap retry.
          </p>
          <button type="button" onClick={load} className="btn-secondary mt-4">
            <RefreshCw className="h-4 w-4" /> Retry
          </button>
        </div>
      ) : (
        <>
          {/* THE MASTER KNOB */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">New-user access mode</p>
                <h2 className="mt-1 font-display text-xl font-semibold text-ink">
                  {paymentRequired ? 'Payment required' : 'Free access'}
                </h2>
                <p className="mt-1 text-[0.75rem] text-ink-muted">
                  {paymentRequired
                    ? 'New sign-ups must pay before they can browse, connect or message. Existing members are not affected.'
                    : 'Every new sign-up gets in free with their free connections. Nothing is walled.'}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.75rem] font-semibold ${
                  paymentRequired
                    ? 'bg-gold-soft text-gold'
                    : 'bg-trust-soft text-trust'
                }`}
              >
                {paymentRequired ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                {paymentRequired ? 'ON' : 'OFF'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => changeMode('free_access')}
                disabled={busy !== null || !paymentRequired}
                className="btn-secondary disabled:opacity-50"
              >
                {busy === 'mode' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Unlock className="h-4 w-4" />
                )}
                Free access
              </button>
              <button
                type="button"
                onClick={() => changeMode('payment_required')}
                disabled={busy !== null || paymentRequired}
                className="btn-primary disabled:opacity-50"
              >
                {busy === 'mode' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                Payment required
              </button>
            </div>

            <p className="mt-3 rounded-md border border-hairline bg-sunken px-3 py-2 text-[0.75rem] text-ink-soft">
              Applies to people who register from now on only. Turning it on or off never changes an
              account that already exists.
            </p>
          </section>

          {/* WOMEN GET FREE ACCESS */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Women get free access</p>
                <h2 className="mt-1 font-display text-xl font-semibold text-ink">
                  {womenFree ? 'Women are free' : 'Women follow the switch above'}
                </h2>
                <p className="mt-1 max-w-xl text-[0.75rem] text-ink-muted">
                  While this is on and payment is required above, a woman who registers gets the free
                  tier (the amount set under Free connections below) instead of being held at the
                  wall. Men still follow the switch above. Read once, when somebody registers: nobody
                  who already has an account is changed.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.75rem] font-semibold ${
                  womenFree ? 'bg-trust-soft text-trust' : 'bg-sunken text-ink-soft'
                }`}
              >
                {womenFree ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {womenFree ? 'ON' : 'OFF'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => toggleWomenFree(true)}
                disabled={busy !== null || womenFree}
                className="btn-primary disabled:opacity-50"
              >
                {busy === 'women' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Unlock className="h-4 w-4" />
                )}
                Women get free access
              </button>
              <button
                type="button"
                onClick={() => toggleWomenFree(false)}
                disabled={busy !== null || !womenFree}
                className="btn-secondary disabled:opacity-50"
              >
                {busy === 'women' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                Turn off
              </button>
            </div>

            <p className="mt-3 rounded-md border border-hairline bg-sunken px-3 py-2 text-[0.75rem] text-ink-soft">
              {paymentRequired
                ? 'Payment is required right now, so this switch decides whether women are let in free.'
                : 'Payment is off right now, so everyone already registers free. This switch takes effect if you turn payment on.'}
            </p>
          </section>

          {/* FREE CONNECTIONS ON REGISTRATION */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <p className="eyebrow">Free tier</p>
            <h2 className="mt-1 font-display text-xl font-semibold text-ink">
              Free connections on registration
            </h2>
            <p className="mt-1 max-w-2xl text-[0.75rem] text-ink-muted">
              How many connections a NEW member on the free tier is granted, chosen by gender.
              Read once, when somebody registers — changing these numbers never re-stamps an
              account that already exists. The switches above still decide who is on the free tier.
            </p>

            <div className="mt-4 rounded-md border border-hairline bg-sunken px-4 py-1">
              <FreeRow
                label="Men"
                hint="Granted to a new man on the free tier"
                draft={freeMen}
                disabled={busy !== null}
                onChange={setFreeMen}
              />
              <FreeRow
                label="Women"
                hint="Granted to a new woman on the free tier"
                draft={freeWomen}
                disabled={busy !== null}
                onChange={setFreeWomen}
              />
              <FreeRow
                label="Default / no gender set"
                hint="Anyone whose profile has no gender"
                draft={freeDefault}
                disabled={busy !== null}
                onChange={setFreeDefault}
              />
            </div>

            <button
              type="button"
              onClick={saveFreeConnections}
              disabled={busy !== null}
              className="btn-primary mt-4 disabled:opacity-60"
            >
              {busy === 'free' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save amounts
            </button>

            <p className="mt-3 rounded-md border border-hairline bg-sunken px-3 py-2 text-[0.75rem] text-ink-soft">
              Unlimited means those members never run out and their profiles never blur. Otherwise,
              when a free member uses their last connection, profiles blur and the upgrade prompt
              appears exactly as it does today.
            </p>
          </section>

          {/* PROFILE-VIEW NOTIFICATIONS */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Profile views</p>
                <h2 className="mt-1 font-display text-xl font-semibold text-ink">
                  Profile-view notifications
                </h2>
                <p className="mt-1 max-w-xl text-[0.75rem] text-ink-muted">
                  When a member opens somebody's profile, that person can see who visited and gets
                  one grouped bell row (and one push) for everyone who viewed them since they last
                  opened the list. Visitors are never told. Turning this off stops the bell row and
                  the push; the "Who viewed you" list keeps working.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.75rem] font-semibold ${
                  viewNotify ? 'bg-trust-soft text-trust' : 'bg-sunken text-ink-soft'
                }`}
              >
                {viewNotify ? <Eye className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {viewNotify ? 'ON' : 'OFF'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => toggleProfileViewNotifications(true)}
                disabled={busy !== null || viewNotify}
                className="btn-primary disabled:opacity-50"
              >
                {busy === 'profileViews' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                Notify members of profile views
              </button>
              <button
                type="button"
                onClick={() => toggleProfileViewNotifications(false)}
                disabled={busy !== null || !viewNotify}
                className="btn-secondary disabled:opacity-50"
              >
                {busy === 'profileViews' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                Turn off
              </button>
            </div>
          </section>

          {/* ONBOARDING HINTS */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Onboarding</p>
                <h2 className="mt-1 font-display text-xl font-semibold text-ink">
                  Onboarding hints
                </h2>
                <p className="mt-1 max-w-xl text-[0.75rem] text-ink-muted">
                  Teaches new members that the connections slot slides: a small automatic peek at
                  today's suggestions, and a shine with the caption "Tap to see people in other
                  states" on the location pill. Both stop by themselves once the member slides or
                  taps, and never return after three visits. Turning this off hides them for
                  everyone; nothing else changes.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.75rem] font-semibold ${
                  onboardingHints ? 'bg-trust-soft text-trust' : 'bg-sunken text-ink-soft'
                }`}
              >
                {onboardingHints ? <Eye className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {onboardingHints ? 'ON' : 'OFF'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => toggleOnboardingHints(true)}
                disabled={busy !== null || onboardingHints}
                className="btn-primary disabled:opacity-50"
              >
                {busy === 'onboardingHints' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                Show onboarding hints
              </button>
              <button
                type="button"
                onClick={() => toggleOnboardingHints(false)}
                disabled={busy !== null || !onboardingHints}
                className="btn-secondary disabled:opacity-50"
              >
                {busy === 'onboardingHints' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                Turn off
              </button>
            </div>
          </section>

          {/* WHATSAPP MESSAGE TEMPLATE */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <p className="eyebrow">WhatsApp</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-ink">
              Message for registered users
            </h2>
            <p className="mt-1 text-[0.75rem] text-ink-muted">
              Used by the &ldquo;Message on WhatsApp&rdquo; buttons on Registered users. Write{' '}
              <code className="rounded-xs bg-sunken px-1 py-1 font-mono text-[0.75rem]">[Name]</code>{' '}
              where the member&rsquo;s first name should go.
            </p>

            <label className="mt-4 block text-[0.75rem] font-semibold text-ink-soft">
              Default message
              <textarea
                rows={5}
                value={waMessage}
                maxLength={2000}
                onChange={(event) => setWaMessage(event.target.value)}
                className="mt-1 w-full rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] leading-relaxed text-ink"
              />
            </label>

            <p className="mt-1 rounded-md border border-hairline bg-sunken px-3 py-2 text-[0.75rem] text-ink-soft">
              Preview: {waMessage.replace(/\[Name\]/gi, 'Ada') || '—'}
            </p>

            <button
              type="button"
              onClick={saveWhatsappMessage}
              disabled={busy !== null}
              className="btn-secondary mt-3 disabled:opacity-60"
            >
              {busy === 'whatsapp' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save message
            </button>
          </section>

          {/* ESCAPE HATCH */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3 rounded-md border border-hairline bg-canvas px-3 py-2">
              <label className="flex items-center gap-2 text-[0.875rem] font-medium text-ink">
                <input
                  type="checkbox"
                  checked={unlockEmailAlerts}
                  disabled={busy !== null}
                  onChange={(event) => toggleUnlockEmail(event.target.checked)}
                  className="h-4 w-4 accent-current"
                />
                Email members when I unlock them
              </label>
              <span className="text-[0.75rem] text-ink-muted">
                {unlockEmailAlerts ? 'ON' : 'OFF'}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="eyebrow">Escape hatch</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  Unlock all unpaid users
                </h2>
                <p className="mt-1 text-[0.75rem] text-ink-muted">
                  Manual and never automatic. Makes every member who is waiting for payment free.
                </p>
              </div>
              <button
                type="button"
                onClick={unlockAll}
                disabled={busy !== null || settings.unpaid === 0}
                className="btn-primary disabled:opacity-50"
              >
                {busy === 'unlock' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Unlock {settings.unpaid > 0 ? settings.unpaid : ''} waiting
              </button>
            </div>
          </section>

          {/* COUNTS */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Paid', value: settings.paid, tone: 'text-trust' },
              { label: 'Waiting', value: settings.unpaid, tone: 'text-gold' },
              { label: 'Free / legacy', value: settings.free, tone: 'text-ink' },
              { label: 'Expired', value: settings.expired, tone: 'text-ink-soft' },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-hairline bg-raised p-4">
                <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-faint">
                  {item.label}
                </p>
                <p className={`mt-2 font-display text-2xl font-bold ${item.tone}`}>
                  {item.value.toLocaleString()}
                </p>
              </div>
            ))}
          </section>

          <Link
            to="/admin/registered-users"
            className="flex items-center justify-between rounded-lg border border-hairline bg-raised px-5 py-4 shadow-raise hover:border-hairline-strong"
          >
            <span className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
              <Users className="h-4 w-4 text-brand" />
              Registered users
            </span>
            <span className="text-[0.75rem] text-ink-muted">
              {settings.membersTotal.toLocaleString()} members · open board
            </span>
          </Link>

          {/* PLANS */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">Plans</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  Prices, durations and connections
                </h2>
              </div>
              <span className="text-[0.75rem] text-ink-faint">
                Applies to new purchases only
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {settings.plans.map((plan) => {
                const draft = drafts[plan.id] || draftFrom(plan);
                const update = (patch: Partial<PlanDraft>) =>
                  setDrafts((current) => ({
                    ...current,
                    [plan.id]: { ...draft, ...patch },
                  }));

                return (
                  <div
                    key={plan.id}
                    className="rounded-md border border-hairline bg-sunken/40 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[0.875rem] font-semibold text-ink">{plan.name}</p>
                      <p className="text-[0.75rem] text-ink-muted">
                        {formatNaira(plan.price_ngn)} · {plan.duration_days ?? '—'} days ·{' '}
                        {plan.match_limit === null ? 'Unlimited' : `${plan.match_limit} connections`}
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
                      <label className="text-[0.75rem] font-semibold text-ink-soft">
                        Price (₦)
                        <input
                          type="number"
                          min={0}
                          value={draft.price_ngn}
                          onChange={(event) => update({ price_ngn: event.target.value })}
                          className="mt-1 w-full rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] text-ink"
                        />
                      </label>
                      <label className="text-[0.75rem] font-semibold text-ink-soft">
                        Days
                        <input
                          type="number"
                          min={0}
                          placeholder="—"
                          value={draft.duration_days}
                          onChange={(event) => update({ duration_days: event.target.value })}
                          className="mt-1 w-full rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] text-ink"
                        />
                      </label>
                      <label className="text-[0.75rem] font-semibold text-ink-soft">
                        Connections
                        <input
                          type="number"
                          min={0}
                          placeholder="Unlimited"
                          value={draft.match_limit}
                          onChange={(event) => update({ match_limit: event.target.value })}
                          className="mt-1 w-full rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] text-ink"
                        />
                      </label>
                      <label className="flex items-center gap-2 pt-6 text-[0.75rem] font-semibold text-ink-soft">
                        <input
                          type="checkbox"
                          checked={draft.is_featured}
                          onChange={(event) => update({ is_featured: event.target.checked })}
                        />
                        Most popular
                      </label>
                      <label className="flex items-center gap-2 pt-6 text-[0.75rem] font-semibold text-ink-soft">
                        <input
                          type="checkbox"
                          checked={draft.is_active}
                          onChange={(event) => update({ is_active: event.target.checked })}
                        />
                        Active
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() => savePlan(plan)}
                      disabled={busy !== null}
                      className="btn-secondary mt-3 disabled:opacity-60"
                    >
                      {busy === plan.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Save {plan.name}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ETERNAL BOND */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Eternal Bond</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  Hand-picked introductions per month
                </h2>
                <p className="mt-1 text-[0.75rem] text-ink-muted">
                  {settings.eternalBond.used} of {settings.eternalBond.limit} sold this month
                  {settings.eternalBond.fullyBooked ? ' · fully booked' : ''}.
                </p>
              </div>
              <div className="flex items-end gap-2">
                <label className="text-[0.75rem] font-semibold text-ink-soft">
                  Monthly limit
                  <input
                    type="number"
                    min={0}
                    value={bondLimit}
                    onChange={(event) => setBondLimit(event.target.value)}
                    className="mt-1 w-24 rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] text-ink"
                  />
                </label>
                <button
                  type="button"
                  onClick={saveBondLimit}
                  disabled={busy !== null}
                  className="btn-secondary disabled:opacity-60"
                >
                  {busy === 'bond' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save
                </button>
              </div>
            </div>
          </section>

          {/* PAYMENT PAGE COPY */}
          <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:p-6">
            <p className="eyebrow">Payment page</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-ink">
              Headline and why we charge
            </h2>

            <label className="mt-4 block text-[0.75rem] font-semibold text-ink-soft">
              Headline
              <input
                type="text"
                value={headline}
                placeholder="Use the saved headline"
                onChange={(event) => setHeadline(event.target.value)}
                className="mt-1 w-full rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] text-ink"
              />
            </label>

            <label className="mt-3 block text-[0.75rem] font-semibold text-ink-soft">
              Why we charge
              <textarea
                rows={2}
                value={reason}
                placeholder="Use the saved line"
                onChange={(event) => setReason(event.target.value)}
                className="mt-1 w-full rounded-sm border border-hairline bg-raised px-3 py-2 text-[0.75rem] text-ink"
              />
            </label>

            <button
              type="button"
              onClick={saveCopy}
              disabled={busy !== null}
              className="btn-secondary mt-3 disabled:opacity-60"
            >
              {busy === 'copy' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save copy
            </button>
          </section>
        </>
      )}
    </div>
  );
};

export default AdminAccessPage;
