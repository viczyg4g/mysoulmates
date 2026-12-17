import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, ShieldCheck, Sparkles, X } from 'lucide-react';
import {
  getMemberAccess,
  getAdminPlans,
  grantMembership,
  revokeMembership,
  setMemberPassword,
} from '../../services/adminService';
import { AdminPlan, MemberAccessResult } from '../../types/admin';
import { formatLagosDate } from '../../utils/format';

interface AdminMemberAccessPanelProps {
  profileId: string;
  profileName: string;
}

/**
 * Admin controls for one member's account: a manual plan upgrade that takes
 * effect immediately, and a password reset the admin can read out to them.
 */
export const AdminMemberAccessPanel: React.FC<AdminMemberAccessPanelProps> = ({
  profileId,
  profileName,
}) => {
  const [access, setAccess] = useState<MemberAccessResult | null>(null);
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [planId, setPlanId] = useState('');
  const [days, setDays] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'grant' | 'revoke' | 'password' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAccess = async () => {
    const res = await getMemberAccess(profileId);
    if (res.error) {
      setError(res.error);
    } else if (res.data) {
      setAccess(res.data);
      if (res.data.manual?.plan_id) setPlanId(res.data.manual.plan_id);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const [accessRes, plansRes] = await Promise.all([getMemberAccess(profileId), getAdminPlans()]);
      if (!active) return;
      if (accessRes.data) {
        setAccess(accessRes.data);
        if (accessRes.data.manual?.plan_id) setPlanId(accessRes.data.manual.plan_id);
      }
      if (plansRes.data?.plans) {
        const activePlans = plansRes.data.plans.filter((plan) => plan.is_active);
        setPlans(activePlans);
        setPlanId((current) => current || activePlans[0]?.id || '');
      }
      if (accessRes.error) setError(accessRes.error);
      setIsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [profileId]);

  const handleGrant = async () => {
    if (!planId) {
      setError('Choose a plan to apply.');
      return;
    }
    setError(null);
    setMessage(null);
    setBusy('grant');

    const parsedDays = Number(days);
    const res = await grantMembership({
      profile_id: profileId,
      plan_id: planId,
      ...(Number.isFinite(parsedDays) && parsedDays > 0 ? { days: parsedDays } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });

    setBusy(null);

    if (res.error || !res.data?.ok) {
      setError(res.error || 'Could not apply the upgrade.');
      return;
    }

    setMessage(
      `${profileName} is now on ${res.data.membership.plan_name}${
        res.data.membership.expires_at
          ? ` until ${formatLagosDate(res.data.membership.expires_at)}`
          : ' with no expiry'
      }. It applies the next time they open the app.`
    );
    setDays('');
    setNote('');
    await loadAccess();
  };

  const handleRevoke = async () => {
    setError(null);
    setMessage(null);
    setBusy('revoke');

    const res = await revokeMembership(profileId);
    setBusy(null);

    if (res.error) {
      setError(res.error);
      return;
    }
    setMessage(`${profileName} is back on the free allowance.`);
    await loadAccess();
  };

  const handlePassword = async () => {
    setError(null);
    setMessage(null);
    setTempPassword(null);
    setCopied(false);
    setBusy('password');

    const res = await setMemberPassword(profileId);
    setBusy(null);

    if (res.error || !res.data?.password) {
      setError(res.error || 'Could not set a new password.');
      return;
    }
    setTempPassword(res.data.password);
  };

  const copyPassword = async () => {
    if (!tempPassword) return;
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const manual = access?.manual;
  const manualActive = Boolean(manual?.active);

  return (
    <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-6">
      <div className="flex items-center justify-between border-b border-sunken pb-3">
        <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-brand" />
          Membership &amp; login
        </h2>
        <span className="text-[0.75rem] font-semibold uppercase font-mono text-ink-faint">
          Admin control
        </span>
      </div>

      {isLoading ? (
        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading account…
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                Member login
              </span>
              <span className="font-mono text-ink">
                {access?.has_account ? access.email || 'account linked' : 'No login yet'}
              </span>
            </div>
            <span
              className={`text-[0.75rem] font-bold uppercase tracking-wider px-2 py-1 rounded ${
                manualActive
                  ? 'bg-trust-soft text-emerald-950'
                  : 'bg-sunken text-ink-soft'
              }`}
            >
              {manualActive ? manual?.plan_name || 'Upgraded' : 'Free allowance'}
            </span>
          </div>

          {manual && (
            <p className="text-[0.75rem] text-ink-muted leading-relaxed">
              {manualActive ? 'Upgraded' : manual.revoked_at ? 'Revoked' : 'Expired'} manually
              {manual.granted_by ? ` by ${manual.granted_by}` : ''} on{' '}
              {formatLagosDate(manual.granted_at)}
              {manual.expires_at ? ` · runs to ${formatLagosDate(manual.expires_at)}` : ' · no expiry'}
              {manual.note ? ` · “${manual.note}”` : ''}
            </p>
          )}

          {!access?.has_account && (
            <p className="rounded-md bg-gold-soft border border-gold-line px-3 py-2 text-[0.75rem] text-gold">
              This profile has no login, so an upgrade cannot reach an account yet.
            </p>
          )}

          {/* Manual plan upgrade */}
          <div className="space-y-3 rounded-md border border-hairline bg-sunken/40 p-4">
            <p className="text-[0.75rem] uppercase font-semibold text-ink-faint">
              Approve a plan without payment
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={planId}
                onChange={(event) => setPlanId(event.target.value)}
                className="h-10 w-full rounded-md border border-hairline bg-raised px-3 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
              >
                <option value="">Choose a plan…</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                    {plan.duration_days ? ` · ${plan.duration_days} days` : ' · no expiry'}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={3650}
                value={days}
                onChange={(event) => setDays(event.target.value)}
                placeholder="Days (blank = plan duration)"
                className="h-10 w-full rounded-md border border-hairline bg-raised px-3 text-xs text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
              />
            </div>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Reason (optional, e.g. paid by transfer)"
              maxLength={500}
              className="h-10 w-full rounded-md border border-hairline bg-raised px-3 text-xs text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleGrant}
                disabled={busy !== null || !access?.has_account}
                className="inline-flex items-center gap-2 rounded-md bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
              >
                {busy === 'grant' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                Approve upgrade
              </button>
              {manualActive && (
                <button
                  type="button"
                  onClick={handleRevoke}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-md border border-hairline px-3 py-2 text-xs font-semibold text-ink-soft hover:bg-sunken disabled:opacity-50"
                >
                  {busy === 'revoke' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <X className="w-3.5 h-3.5" />
                  )}
                  Remove upgrade
                </button>
              )}
            </div>
          </div>

          {/* Password reset */}
          <div className="space-y-3 rounded-md border border-hairline bg-sunken/40 p-4">
            <p className="text-[0.75rem] uppercase font-semibold text-ink-faint">
              Set a new password
            </p>
            <p className="text-[0.75rem] leading-relaxed text-ink-muted">
              Creates a fresh temporary password for this member&apos;s login. Send it to them
              yourself — it is shown once and never stored.
            </p>
            <button
              type="button"
              onClick={handlePassword}
              disabled={busy !== null || !access?.has_account}
              className="inline-flex items-center gap-2 rounded-md border border-hairline bg-raised px-3 py-2 text-xs font-semibold text-ink hover:bg-sunken disabled:opacity-50"
            >
              {busy === 'password' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              Reset password
            </button>

            {tempPassword && (
              <div className="rounded-md border border-gold-line bg-gold-soft p-3 space-y-2">
                <p className="text-[0.75rem] font-semibold text-gold">
                  New password — copy it now, it will not be shown again.
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 break-all rounded-sm bg-raised px-2 py-2 font-mono text-xs font-bold text-ink">
                    {tempPassword}
                  </code>
                  <button
                    type="button"
                    onClick={copyPassword}
                    className="inline-flex items-center gap-1 rounded-md bg-ink px-3 py-2 text-[0.75rem] font-semibold text-white"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {message && (
            <p className="rounded-sm bg-trust-soft px-3 py-2 text-[0.75rem] font-semibold text-emerald-950">
              {message}
            </p>
          )}
          {error && (
            <p className="rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] font-semibold text-brand">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
};
