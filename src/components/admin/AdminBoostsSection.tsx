import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Power,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  deleteAdminBoostPackage,
  endAdminBoost,
  findAdminMember,
  getAdminActiveBoosts,
  getAdminBoostCredits,
  getAdminBoostPackages,
  getAdminBoostPayments,
  getAdminPaymentsSummary,
  grantAdminBoost,
  saveAdminBoostPackage,
  type AdminActiveBoost,
  type AdminBoostCredit,
  type AdminBoostPackage,
  type AdminBoostPaymentRow,
  type AdminMemberHit,
} from '../../services/adminService';
import { formatNaira } from '../../utils/format';

interface DraftPackage {
  key: string;
  id: string | null;
  label: string;
  duration_minutes: number;
  price_naira: number;
  is_active: boolean;
  sort_order: number;
  badge_text: string;
}

const toDraft = (pkg: AdminBoostPackage): DraftPackage => ({
  key: pkg.id,
  id: pkg.id,
  label: pkg.label,
  duration_minutes: pkg.duration_minutes,
  price_naira: pkg.price_ngn,
  is_active: pkg.is_active,
  sort_order: pkg.sort_order,
  badge_text: pkg.badge_text ?? '',
});

const inputClass =
  'w-full rounded-md border border-hairline-strong bg-raised px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand';

/** Packages, purchases, live boosts and grants — all inside the Plans section. */
export const AdminBoostsSection: React.FC = () => {
  const [drafts, setDrafts] = useState<DraftPackage[]>([]);
  const [packageError, setPackageError] = useState<string | null>(null);
  const [packageToast, setPackageToast] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [loadingPackages, setLoadingPackages] = useState(true);

  const today = new Date();
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => today.toISOString().slice(0, 10));
  const [paymentSearch, setPaymentSearch] = useState('');
  const [payments, setPayments] = useState<AdminBoostPaymentRow[]>([]);
  const [paidTotal, setPaidTotal] = useState(0);
  const [refundedTotal, setRefundedTotal] = useState(0);
  const [planRevenue, setPlanRevenue] = useState<number | null>(null);
  const [loadingPayments, setLoadingPayments] = useState(true);

  const [activeBoosts, setActiveBoosts] = useState<AdminActiveBoost[]>([]);
  const [boostCredits, setBoostCredits] = useState<AdminBoostCredit[]>([]);
  const [loadingActive, setLoadingActive] = useState(true);

  const [memberSearch, setMemberSearch] = useState('');
  const [memberHits, setMemberHits] = useState<AdminMemberHit[]>([]);
  const [selectedMember, setSelectedMember] = useState<AdminMemberHit | null>(null);
  const [grantHours, setGrantHours] = useState(1);
  const [grantNote, setGrantNote] = useState<string | null>(null);
  const [grantBusy, setGrantBusy] = useState(false);

  const loadPackages = useCallback(async () => {
    setLoadingPackages(true);
    const res = await getAdminBoostPackages();
    if (res.error) setPackageError(res.error);
    else setDrafts((res.data ?? []).map(toDraft));
    setLoadingPackages(false);
  }, []);

  const loadPayments = useCallback(async () => {
    setLoadingPayments(true);
    const fromIso = new Date(`${from}T00:00:00`).toISOString();
    const toDate = new Date(`${to}T00:00:00`);
    toDate.setDate(toDate.getDate() + 1);
    const res = await getAdminBoostPayments({
      from: fromIso,
      to: toDate.toISOString(),
      search: paymentSearch,
    });

    if (res.error) {
      setPackageError(res.error);
    } else if (res.data) {
      setPayments(res.data.rows ?? []);
      setPaidTotal(Number(res.data.paid_total ?? 0));
      setRefundedTotal(Number(res.data.refunded_total ?? 0));
    }

    const planSummary = await getAdminPaymentsSummary({ period: '30d' });
    setPlanRevenue(planSummary.data ? Number(planSummary.data.revenue_ngn ?? 0) : null);
    setLoadingPayments(false);
  }, [from, to, paymentSearch]);

  const loadActive = useCallback(async () => {
    setLoadingActive(true);
    const [res, creditRes] = await Promise.all([
      getAdminActiveBoosts(),
      getAdminBoostCredits(),
    ]);
    if (res.error) setPackageError(res.error);
    else setActiveBoosts(res.data ?? []);
    setBoostCredits(creditRes.data ?? []);
    setLoadingActive(false);
  }, []);

  useEffect(() => {
    void loadPackages();
    void loadActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadPayments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const updateDraft = (key: string, patch: Partial<DraftPackage>) => {
    setDrafts((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const addDraft = () => {
    setDrafts((current) => [
      ...current,
      {
        key: `new-${Date.now()}`,
        id: null,
        label: '',
        duration_minutes: 60,
        price_naira: 300,
        is_active: true,
        sort_order: (current.length + 1) * 10,
        badge_text: '',
      },
    ]);
  };

  const saveDraft = async (row: DraftPackage) => {
    setSavingKey(row.key);
    setPackageError(null);
    setPackageToast(null);

    const res = await saveAdminBoostPackage({
      id: row.id,
      label: row.label,
      duration_minutes: Number(row.duration_minutes),
      price_naira: Number(row.price_naira),
      is_active: row.is_active,
      sort_order: Number(row.sort_order),
      badge_text: row.badge_text.trim() || null,
    });

    setSavingKey(null);

    if (res.error || !res.data?.ok) {
      setPackageError(res.data?.error || res.error || 'Could not save the package.');
      return;
    }

    setPackageToast('Boost packages updated. The Boost screen shows this immediately.');
    await loadPackages();
  };

  const deactivate = async (row: DraftPackage) => {
    if (!row.id) {
      setDrafts((current) => current.filter((item) => item.key !== row.key));
      return;
    }

    setSavingKey(row.key);
    const res = await deleteAdminBoostPackage(row.id);
    setSavingKey(null);

    if (res.error) {
      setPackageError(res.error);
      return;
    }
    setPackageToast('Package turned off. Existing purchases are untouched.');
    await loadPackages();
  };

  const runMemberSearch = async () => {
    if (!memberSearch.trim()) {
      setMemberHits([]);
      return;
    }
    const res = await findAdminMember(memberSearch);
    setMemberHits(res.data ?? []);
  };

  const grant = async () => {
    if (!selectedMember) return;
    setGrantBusy(true);
    setGrantNote(null);
    const res = await grantAdminBoost(selectedMember.id, Math.round(grantHours * 60));
    setGrantBusy(false);

    if (res.error || !res.data?.ok) {
      setGrantNote(res.data?.error || res.error || 'Could not grant the Boost.');
      return;
    }

    setGrantNote(`Boost granted to ${selectedMember.full_name}.`);
    setSelectedMember(null);
    setMemberHits([]);
    setMemberSearch('');
    await loadActive();
    await loadPayments();
  };

  const endBoost = async (id: string) => {
    const res = await endAdminBoost(id);
    if (res.error) {
      setPackageError(res.error);
      return;
    }
    await loadActive();
  };

  const statusStyles = useMemo(
    () => ({
      paid: 'bg-trust-soft text-trust',
      pending: 'bg-gold-soft text-gold',
      failed: 'bg-brand-soft text-brand',
      refunded: 'bg-sunken text-ink-muted',
    }),
    []
  );

  return (
    <div className="space-y-6">
      {packageError && (
        <div className="flex items-center gap-2 rounded-md border border-brand-line bg-brand-soft px-4 py-3 text-xs text-brand">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{packageError}</span>
        </div>
      )}
      {packageToast && (
        <div className="flex items-center gap-2 rounded-md border border-trust-soft bg-trust-soft px-4 py-3 text-xs text-trust">
          <Check className="h-4 w-4 shrink-0" />
          <span>{packageToast}</span>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Boost packages                                                    */}
      {/* ---------------------------------------------------------------- */}
      <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-serif text-lg font-bold text-ink">
              <Zap className="h-4 w-4 text-gold" fill="currentColor" />
              Boost packages
            </h2>
            <p className="mt-0.5 text-xs text-sunken0">
              Prices and durations on the member Boost screen. Turning a package off hides it.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadPackages()}
              disabled={loadingPackages}
              className="inline-flex items-center gap-1.5 rounded-md bg-sunken px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-hairline disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingPackages ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={addDraft}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              New package
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {drafts.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-2 gap-3 rounded-md border border-hairline bg-ivory p-3 lg:grid-cols-7"
            >
              <label className="col-span-2 text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
                Label
                <input
                  value={row.label}
                  onChange={(event) => updateDraft(row.key, { label: event.target.value })}
                  maxLength={40}
                  placeholder="2 hours"
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
                Duration (min)
                <input
                  type="number"
                  min={15}
                  max={43200}
                  value={row.duration_minutes}
                  onChange={(event) =>
                    updateDraft(row.key, { duration_minutes: Number(event.target.value) })
                  }
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
                Price (₦)
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  value={row.price_naira}
                  onChange={(event) =>
                    updateDraft(row.key, { price_naira: Number(event.target.value) })
                  }
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
                Badge
                <input
                  value={row.badge_text}
                  onChange={(event) => updateDraft(row.key, { badge_text: event.target.value })}
                  maxLength={24}
                  placeholder="Best value"
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
                Order
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={row.sort_order}
                  onChange={(event) =>
                    updateDraft(row.key, { sort_order: Number(event.target.value) })
                  }
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateDraft(row.key, { is_active: !row.is_active })
                  }
                  title={row.is_active ? 'Turned on' : 'Turned off'}
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                    row.is_active
                      ? 'border-trust-soft bg-trust-soft text-trust'
                      : 'border-hairline bg-sunken text-ink-faint'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void saveDraft(row)}
                  disabled={savingKey === row.key || !row.label.trim()}
                  className="inline-flex h-8 flex-1 items-center justify-center rounded-md bg-brand px-2 text-[0.7rem] font-semibold text-white disabled:opacity-50"
                >
                  {savingKey === row.key ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => void deactivate(row)}
                  title="Turn off / remove"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-hairline text-brand hover:bg-brand-soft"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}

          {!loadingPackages && drafts.length === 0 && (
            <p className="rounded-md border border-dashed border-hairline-strong px-4 py-6 text-center text-xs text-sunken0">
              No boost packages yet. Add one so members can buy a Boost.
            </p>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Boost payments                                                    */}
      {/* ---------------------------------------------------------------- */}
      <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-bold text-ink">Boost payments</h2>
            <p className="mt-0.5 text-xs text-sunken0">
              Every boost purchase, with the reference the gateway sent.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
              From
              <input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
              To
              <input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <div className="flex items-end gap-1">
              <input
                value={paymentSearch}
                onChange={(event) => setPaymentSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void loadPayments();
                }}
                placeholder="Search member or reference"
                className={`${inputClass} w-48`}
              />
              <button
                type="button"
                onClick={() => void loadPayments()}
                className="inline-flex h-8 items-center gap-1 rounded-md bg-sunken px-2.5 text-xs font-semibold text-ink-soft"
              >
                <Search className="h-3.5 w-3.5" />
                Search
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-md border border-gold-line bg-gold-soft p-3">
            <p className="text-[0.66rem] font-semibold uppercase tracking-wide text-gold">
              Boost revenue
            </p>
            <p className="mt-1 font-serif text-lg font-bold text-ink">{formatNaira(paidTotal)}</p>
            {refundedTotal > 0 && (
              <p className="text-[0.66rem] text-ink-muted">
                {formatNaira(refundedTotal)} refunded
              </p>
            )}
          </div>
          <div className="rounded-md border border-hairline bg-sunken p-3">
            <p className="text-[0.66rem] font-semibold uppercase tracking-wide text-sunken0">
              Plan revenue (30 days)
            </p>
            <p className="mt-1 font-serif text-lg font-bold text-ink">
              {planRevenue === null ? '—' : formatNaira(planRevenue)}
            </p>
          </div>
          <div className="rounded-md border border-hairline bg-sunken p-3">
            <p className="text-[0.66rem] font-semibold uppercase tracking-wide text-sunken0">
              Purchases shown
            </p>
            <p className="mt-1 font-serif text-lg font-bold text-ink">{payments.length}</p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-hairline text-[0.66rem] uppercase tracking-wide text-sunken0">
              <tr>
                <th className="py-2 pr-3">Member</th>
                <th className="py-2 pr-3">Package</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Reference</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((row) => (
                <tr key={row.id} className="border-b border-hairline last:border-0">
                  <td className="py-2 pr-3 font-medium text-ink">{row.member}</td>
                  <td className="py-2 pr-3 text-ink-muted">{row.package_label}</td>
                  <td className="py-2 pr-3 font-semibold text-ink">
                    {formatNaira(Number(row.amount_naira))}
                  </td>
                  <td className="py-2 pr-3 text-ink-muted">
                    {new Date(row.paid_at || row.created_at).toLocaleString('en-NG', {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[0.66rem] text-ink-faint">
                    {row.payment_ref ? row.payment_ref.slice(0, 8).toUpperCase() : '—'}
                  </td>
                  <td className="py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[0.64rem] font-semibold capitalize ${
                        statusStyles[row.status] || 'bg-sunken text-ink-muted'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!loadingPayments && payments.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sunken0">
                    No boost payments in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Active boosts + grant                                             */}
      {/* ---------------------------------------------------------------- */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-bold text-ink">Active boosts</h2>
              <p className="mt-0.5 text-xs text-sunken0">Who is first in Discover right now.</p>
            </div>
            <button
              type="button"
              onClick={() => void loadActive()}
              disabled={loadingActive}
              className="inline-flex items-center gap-1.5 rounded-md bg-sunken px-2.5 py-1.5 text-[0.7rem] font-semibold text-ink-soft"
            >
              <RefreshCw className={`h-3 w-3 ${loadingActive ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {activeBoosts.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 rounded-md border border-hairline bg-ivory px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink">{row.member}</p>
                  <p className="text-[0.68rem] text-sunken0">
                    {row.state_of_residence || '—'} · {row.source.replace('_', ' ')} ·{' '}
                    {row.minutes_left >= 60
                      ? `${Math.floor(row.minutes_left / 60)}h ${row.minutes_left % 60}m left`
                      : `${row.minutes_left}m left`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void endBoost(row.id)}
                  className="shrink-0 rounded-md border border-brand-line px-2 py-1 text-[0.68rem] font-semibold text-brand hover:bg-brand-soft"
                >
                  End boost
                </button>
              </div>
            ))}
            {!loadingActive && activeBoosts.length === 0 && (
              <p className="rounded-md border border-dashed border-hairline-strong px-4 py-6 text-center text-xs text-sunken0">
                Nobody is boosted right now.
              </p>
            )}
          </div>

          <div className="mt-4 border-t border-hairline pt-3">
            <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-sunken0">
              Free boosts not used yet ({boostCredits.length})
            </p>
            <p className="mt-0.5 text-[0.66rem] text-ink-faint">
              Included with a plan. Each one expires with that plan.
            </p>
            <div className="mt-2 space-y-1.5">
              {boostCredits.map((credit) => (
                <div
                  key={credit.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-gold-line bg-gold-soft/40 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[0.72rem] font-semibold text-ink">
                      {credit.member}
                    </p>
                    <p className="text-[0.64rem] text-sunken0">
                      {Math.round(credit.minutes / 60) >= 1
                        ? `${Math.round(credit.minutes / 60)}h`
                        : `${credit.minutes}m`}{' '}
                      · {credit.source === 'plan' ? 'plan included' : credit.source} ·{' '}
                      {credit.expires_at
                        ? `expires ${new Date(credit.expires_at).toLocaleDateString('en-NG', {
                            day: 'numeric',
                            month: 'short',
                          })}`
                        : 'no expiry'}
                    </p>
                  </div>
                </div>
              ))}
              {!loadingActive && boostCredits.length === 0 && (
                <p className="text-[0.68rem] text-ink-faint">None waiting.</p>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-hairline bg-raised p-5 shadow-raise">
          <h2 className="font-serif text-lg font-bold text-ink">Grant free boost</h2>
          <p className="mt-0.5 text-xs text-sunken0">
            For a goodwill Boost or a support fix. It starts immediately.
          </p>

          <div className="mt-3 flex gap-2">
            <input
              value={memberSearch}
              onChange={(event) => setMemberSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void runMemberSearch();
              }}
              placeholder="Search member by name"
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => void runMemberSearch()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sunken px-3 text-xs font-semibold text-ink-soft"
            >
              <Search className="h-3.5 w-3.5" />
              Find
            </button>
          </div>

          {memberHits.length > 0 && (
            <div className="mt-2 max-h-44 overflow-y-auto rounded-md border border-hairline">
              {memberHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => setSelectedMember(hit)}
                  className={`block w-full border-b border-hairline px-3 py-2 text-left text-xs last:border-0 hover:bg-ivory ${
                    selectedMember?.id === hit.id ? 'bg-gold-soft' : ''
                  }`}
                >
                  <span className="font-semibold text-ink">{hit.full_name}</span>
                  <span className="ml-2 text-ink-faint">{hit.state_of_residence || '—'}</span>
                  {(hit.free_boosts_available ?? 0) > 0 && (
                    <span className="ml-2 rounded-full bg-gold-soft px-1.5 py-0.5 text-[0.62rem] font-semibold text-gold">
                      {hit.free_boosts_available} free
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {selectedMember && (
            <div className="mt-3 rounded-md border border-hairline bg-ivory p-3">
              <p className="text-xs font-semibold text-ink">
                {selectedMember.full_name}
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  className="ml-2 text-[0.68rem] font-medium text-ink-faint hover:text-brand"
                >
                  change
                </button>
              </p>
              <div className="mt-2 flex items-end gap-2">
                <label className="text-[0.66rem] font-semibold uppercase tracking-wide text-sunken0">
                  Hours
                  <input
                    type="number"
                    min={0.25}
                    max={720}
                    step={0.25}
                    value={grantHours}
                    onChange={(event) => setGrantHours(Number(event.target.value))}
                    className={`mt-1 ${inputClass} w-24`}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void grant()}
                  disabled={grantBusy}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {grantBusy ? 'Granting…' : 'Grant boost'}
                </button>
              </div>
            </div>
          )}

          {grantNote && <p className="mt-2 text-[0.72rem] text-ink-muted">{grantNote}</p>}
        </section>
      </div>
    </div>
  );
};
