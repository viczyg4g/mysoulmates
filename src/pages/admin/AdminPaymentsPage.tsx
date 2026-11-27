import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  CreditCard,
  Search,
  RefreshCw,
  AlertCircle,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  X,
  ExternalLink,
  MessageCircle,
  TrendingUp,
  User,
  ChevronLeft,
  ChevronRight,
  Filter
} from 'lucide-react';
import {
  getAdminPayments,
  getAdminPaymentsSummary
} from '../../services/adminService';
import {
  AdminPaymentRow,
  AdminPaymentsSummary,
  PaymentFilterStatus,
  PaymentFilterPeriod
} from '../../types/admin';
import { formatNaira, formatLagosDateTime } from '../../utils/format';
import { validateAndNormalizeNigerianPhone } from '../../utils/phone';

export const AdminPaymentsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  // Status & Period filter state from URL or default
  const initialStatus = (searchParams.get('status') as PaymentFilterStatus) || 'all';
  const initialPeriod = (searchParams.get('period') as PaymentFilterPeriod) || '30d';

  const [status, setStatus] = useState<PaymentFilterStatus>(initialStatus);
  const [period, setPeriod] = useState<PaymentFilterPeriod>(initialPeriod);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Payments summary state (toggle 7d / 30d / all)
  const [summaryPeriod, setSummaryPeriod] = useState<'7d' | '30d' | 'all'>('30d');
  const [summary, setSummary] = useState<AdminPaymentsSummary | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);

  // Table rows & counts
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [counts, setCounts] = useState({
    all: 0,
    paid: 0,
    pending: 0,
    needs_review: 0,
    failed: 0,
    expired: 0,
  });
  const [total, setTotal] = useState(0);
  const [isLoadingRows, setIsLoadingRows] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Detail Drawer state
  const [selectedPayment, setSelectedPayment] = useState<AdminPaymentRow | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Fetch Summary
  const fetchSummary = useCallback(async (p: '7d' | '30d' | 'all') => {
    setIsLoadingSummary(true);
    const res = await getAdminPaymentsSummary({ period: p });
    if (res.data) {
      setSummary(res.data);
    }
    setIsLoadingSummary(false);
  }, []);

  useEffect(() => {
    fetchSummary(summaryPeriod);
  }, [summaryPeriod, fetchSummary]);

  // Fetch Rows
  const fetchPayments = useCallback(async () => {
    setIsLoadingRows(true);
    setErrorMessage(null);

    const res = await getAdminPayments({
      status,
      period,
      search: searchQuery.trim(),
      page,
      page_size: pageSize,
    });

    if (res.error) {
      setErrorMessage(res.error);
    } else if (res.data) {
      setPayments(res.data.rows);
      setCounts(res.data.counts);
      setTotal(res.data.total);
    }
    setIsLoadingRows(false);
  }, [status, period, searchQuery, page]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // Sync state to URL params cleanly
  useEffect(() => {
    const nextParams: Record<string, string> = {};
    if (status !== 'all') nextParams.status = status;
    if (period !== '30d') nextParams.period = period;
    if (searchQuery.trim()) nextParams.search = searchQuery.trim();
    if (page > 1) nextParams.page = String(page);
    setSearchParams(nextParams, { replace: true });
  }, [status, period, searchQuery, page, setSearchParams]);

  const handleStatusChange = (newStatus: PaymentFilterStatus) => {
    setStatus(newStatus);
    setPage(1);
  };

  const handlePeriodChange = (newPeriod: PaymentFilterPeriod) => {
    setPeriod(newPeriod);
    setPage(1);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchPayments();
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback
    }
  };

  // Helper for WhatsApp link
  const getWhatsAppLink = (rawPhone: string, memberName: string) => {
    const normalized = validateAndNormalizeNigerianPhone(rawPhone);
    const phoneNum = normalized.isValid ? normalized.normalized : rawPhone.replace(/\D/g, '');
    const msg = encodeURIComponent(`Hello ${memberName}, this is MySoulmates Matchmaking Desk regarding your membership payment.`);
    return `https://wa.me/${phoneNum}?text=${msg}`;
  };

  // Helper for pending older than 2 hours
  const isPendingOld = (createdIso: string) => {
    const createdMs = new Date(createdIso).getTime();
    const twoHoursMs = 2 * 60 * 60 * 1000;
    return Date.now() - createdMs > twoHoursMs;
  };

  // Status chip renderer
  const renderStatusChip = (st: AdminPaymentRow['status']) => {
    switch (st) {
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-trust-soft text-trust border border-trust-soft">
            <CheckCircle2 className="w-3 h-3 text-trust" />
            Paid
          </span>
        );
      case 'needs_review':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-brand-soft text-brand border border-brand-line">
            <AlertTriangle className="w-3 h-3 text-brand" />
            Needs review
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-gold-soft text-gold border border-gold-line">
            <Clock className="w-3 h-3 text-amber-600" />
            Pending
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-sunken text-ink-muted border border-hairline">
            <XCircle className="w-3 h-3 text-sunken0" />
            Failed
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-sunken text-sunken0 border border-hairline">
            Expired
          </span>
        );
      default:
        return <span className="text-xs text-sunken0">{st}</span>;
    }
  };

  const totalPages = Math.ceil(total / pageSize) || 1;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-raised rounded-lg p-6 sm:p-7 border border-hairline shadow-raise">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-brand uppercase tracking-widest font-mono">
            Transaction Ledger
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink">
            Payments & Collections
          </h1>
          <p className="text-xs sm:text-sm text-sunken0">
            Track confirmed memberships, investigate discrepancies, and inspect gateway identifiers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchSummary(summaryPeriod);
            fetchPayments();
          }}
          disabled={isLoadingRows || isLoadingSummary}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold text-ink-soft bg-sunken hover:bg-hairline transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50"
          title="Refresh transaction data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRows ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Global error alert */}
      {errorMessage && (
        <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-brand text-xs sm:text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-brand shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={fetchPayments}
            className="px-3 py-1 bg-raised border border-brand-line rounded-md text-xs font-semibold hover:bg-brand-soft cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: FINANCIAL SUMMARY CARDS & PER-PLAN BREAKDOWN                   */}
      {/* ========================================================================= */}
      <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sunken">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-brand" />
            <h2 className="font-serif text-base font-bold text-ink">
              Revenue & Volume Summary
            </h2>
          </div>

          {/* 7d / 30d / All toggle */}
          <div className="inline-flex rounded-md bg-sunken p-1 text-xs font-semibold">
            {(['7d', '30d', 'all'] as const).map((pKey) => (
              <button
                key={pKey}
                type="button"
                onClick={() => setSummaryPeriod(pKey)}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                  summaryPeriod === pKey
                    ? 'bg-raised text-ink shadow-xs'
                    : 'text-sunken0 hover:text-ink'
                }`}
              >
                {pKey === '7d' ? 'Last 7 days' : pKey === '30d' ? 'Last 30 days' : 'All time'}
              </button>
            ))}
          </div>
        </div>

        {/* 4 Top Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Paid Count */}
          <div className="p-4 rounded-md bg-trust-soft/60 border border-trust-soft space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-trust">
              <span>Paid Count</span>
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-emerald-950">
              {isLoadingSummary ? '—' : summary?.paid_count.toLocaleString() ?? '0'}
            </p>
            <p className="text-[10px] text-trust">Completed payments</p>
          </div>

          {/* Card 2: Revenue */}
          <div className="p-4 rounded-md bg-gold-soft/60 border border-gold-soft space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-gold">
              <span>Gross Revenue</span>
              <CreditCard className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-gold truncate">
              {isLoadingSummary ? '—' : formatNaira(summary?.revenue_ngn ?? 0)}
            </p>
            <p className="text-[10px] text-gold">Collected in Naira</p>
          </div>

          {/* Card 3: Needs Review */}
          <div className="p-4 rounded-md bg-brand-soft/60 border border-brand-soft space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-brand">
              <span>Needs Review</span>
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-brand-deep">
              {isLoadingSummary ? '—' : summary?.needs_review_count.toLocaleString() ?? '0'}
            </p>
            <p className="text-[10px] text-brand">Amount mismatch</p>
          </div>

          {/* Card 4: Pending */}
          <div className="p-4 rounded-md bg-sunken border border-hairline space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <span>Pending</span>
              <Clock className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-ink">
              {isLoadingSummary ? '—' : summary?.pending_count.toLocaleString() ?? '0'}
            </p>
            <p className="text-[10px] text-sunken0">Awaiting checkout</p>
          </div>
        </div>

        {/* Per-Plan Revenue Breakdown Table */}
        {summary && summary.by_plan && summary.by_plan.length > 0 && (
          <div className="pt-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2 font-mono">
              Breakdown by Plan ({summaryPeriod === '7d' ? '7 Days' : summaryPeriod === '30d' ? '30 Days' : 'All Time'})
            </h3>
            <div className="rounded-md border border-hairline overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-sunken text-ink-muted font-semibold border-b border-hairline">
                  <tr>
                    <th className="px-4 py-2.5">Plan Name</th>
                    <th className="px-4 py-2.5 text-right">Paid Count</th>
                    <th className="px-4 py-2.5 text-right">Revenue (₦)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sunken bg-raised">
                  {summary.by_plan.map((item, idx) => (
                    <tr key={idx} className="hover:bg-sunken/50">
                      <td className="px-4 py-2.5 font-medium text-ink">
                        {item.plan_name}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-ink-soft">
                        {item.paid_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-ink">
                        {formatNaira(item.revenue_ngn)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {summary.truncated && (
              <p className="text-[10px] text-ink-faint mt-1 italic">
                * Sample capped at 5,000 recent transactions for performance.
              </p>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION 2: FILTERS & STATUS TABS                                         */}
      {/* ========================================================================= */}
      <div className="space-y-4">
        {/* Status Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-hairline text-xs font-semibold">
          {[
            { key: 'all', label: 'All', count: counts.all },
            { key: 'paid', label: 'Paid', count: counts.paid },
            { key: 'pending', label: 'Pending', count: counts.pending },
            { key: 'needs_review', label: 'Needs review', count: counts.needs_review },
            { key: 'failed', label: 'Failed', count: counts.failed },
            { key: 'expired', label: 'Expired', count: counts.expired },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => handleStatusChange(tab.key as PaymentFilterStatus)}
              className={`px-3.5 py-2 rounded-md transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                status === tab.key
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-ink-muted hover:text-ink hover:bg-hairline/60'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
                  status === tab.key
                    ? 'bg-raised/20 text-white'
                    : 'bg-hairline text-ink-soft'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Period Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Period selector */}
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-ink-faint shrink-0" />
            <div className="inline-flex rounded-md bg-raised border border-hairline p-1 text-xs font-semibold shadow-xs">
              {[
                { key: 'today', label: 'Today' },
                { key: '7d', label: '7 Days' },
                { key: '30d', label: '30 Days' },
                { key: 'all', label: 'All Time' },
              ].map((pItem) => (
                <button
                  key={pItem.key}
                  type="button"
                  onClick={() => handlePeriodChange(pItem.key as PaymentFilterPeriod)}
                  className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                    period === pItem.key
                      ? 'bg-ink text-white'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {pItem.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search form */}
          <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value.replace(/[^a-zA-Z0-9\s'-]/g, '').slice(0, 50))}
              placeholder="Search member name…"
              className="w-full pl-9 pr-8 py-2 rounded-md border border-hairline bg-raised text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand shadow-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink-soft"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION 3: TRANSACTIONS LIST                                              */}
      {/* ========================================================================= */}
      {isLoadingRows ? (
        <div className="bg-raised rounded-lg p-12 text-center border border-hairline">
          <div className="w-8 h-8 border-3 border-brand border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-sunken0">Loading payments list…</p>
        </div>
      ) : payments.length === 0 ? (
        <div className="bg-raised rounded-lg p-12 text-center border border-hairline space-y-3">
          <CreditCard className="w-8 h-8 text-ink-faint mx-auto" />
          <h3 className="font-serif text-lg font-bold text-ink">No payments found</h3>
          <p className="text-xs text-sunken0 max-w-sm mx-auto">
            {searchQuery
              ? `No transactions match member "${searchQuery}".`
              : `No payments recorded for period "${period}" with status "${status}".`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table View */}
          <div className="hidden md:block bg-raised rounded-lg border border-hairline shadow-raise overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-sunken text-ink-muted font-semibold border-b border-hairline uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-5 py-3.5">Date & Time</th>
                  <th className="px-5 py-3.5">Member</th>
                  <th className="px-5 py-3.5">Plan</th>
                  <th className="px-5 py-3.5">Amount</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sunken bg-raised">
                {payments.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPayment(p)}
                    className="hover:bg-brand-soft/20 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3.5 text-ink-muted whitespace-nowrap">
                      {formatLagosDateTime(p.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      {p.lead ? (
                        <div className="font-semibold text-ink hover:text-brand">
                          {p.lead.full_name}
                        </div>
                      ) : (
                        <span className="text-ink-faint italic">Anonymous lead</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-ink-soft font-medium">
                      {p.plan_name}
                    </td>
                    <td className="px-5 py-3.5 font-bold font-mono text-ink">
                      {formatNaira(p.amount_ngn)}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      {renderStatusChip(p.status)}
                    </td>
                    <td className="px-5 py-3.5 text-sunken0 max-w-[200px] truncate">
                      {p.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List View */}
          <div className="md:hidden space-y-3">
            {payments.map((p) => (
              <div
                key={p.id}
                onClick={() => setSelectedPayment(p)}
                className="bg-raised rounded-md p-4 border border-hairline shadow-xs space-y-2.5 active:bg-sunken cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-sunken0">
                    {formatLagosDateTime(p.created_at)}
                  </span>
                  {renderStatusChip(p.status)}
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-bold text-sm text-ink truncate">
                    {p.lead?.full_name || 'Anonymous lead'}
                  </div>
                  <div className="font-mono font-bold text-ink">
                    {formatNaira(p.amount_ngn)}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-ink-muted pt-1 border-t border-sunken">
                  <span>{p.plan_name}</span>
                  {p.note && <span className="text-ink-faint truncate max-w-[150px]">{p.note}</span>}
                </div>
              </div>
            ))}
          </div>

          {/* Pagination bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-2 text-xs text-sunken0 pt-2">
            <div>
              Showing {total === 0 ? 0 : (page - 1) * pageSize + 1} to{' '}
              {Math.min(page * pageSize, total)} of {total.toLocaleString()} transactions
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                disabled={page <= 1}
                className="p-2 rounded-md border border-hairline-strong bg-raised text-ink-soft hover:bg-sunken disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono font-semibold text-ink-soft">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={page >= totalPages}
                className="p-2 rounded-md border border-hairline-strong bg-raised text-ink-soft hover:bg-sunken disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DETAIL DRAWER / MODAL FOR SELECTED PAYMENT                                */}
      {/* ========================================================================= */}
      {selectedPayment && (
        <div className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-raised rounded-lg p-6 sm:p-7 border border-hairline shadow-lift space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-sunken">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-brand text-gold-soft flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-bold text-ink">
                    Payment Details
                  </h3>
                  <p className="text-[11px] text-sunken0">
                    {formatLagosDateTime(selectedPayment.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayment(null)}
                className="text-ink-faint hover:text-ink-soft p-1 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Status and Price Banner */}
            <div className="p-4 rounded-md bg-sunken border border-hairline flex items-center justify-between">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-sunken0 block">
                  {selectedPayment.plan_name}
                </span>
                <span className="font-serif text-2xl font-bold text-ink">
                  {formatNaira(selectedPayment.amount_ngn)}
                </span>
                {selectedPayment.paid_amount !== null && selectedPayment.paid_amount !== undefined && (
                  <span className="text-[11px] text-sunken0 block">
                    Paid amount: {formatNaira(selectedPayment.paid_amount)}
                  </span>
                )}
              </div>
              <div>{renderStatusChip(selectedPayment.status)}</div>
            </div>

            {/* Contextual Warning Notes */}
            {selectedPayment.status === 'needs_review' && (
              <div className="p-3.5 rounded-md bg-brand-soft border border-brand-line text-brand-deep text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  The amount received did not match the plan price. Check this payment in your Bachs dashboard and contact the customer. Refunds are done in Bachs.
                </p>
              </div>
            )}

            {selectedPayment.status === 'pending' && isPendingOld(selectedPayment.created_at) && (
              <div className="p-3.5 rounded-md bg-gold-soft border border-gold-line text-gold text-xs flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  The customer started checkout but never paid.
                </p>
              </div>
            )}

            {/* Identifiers with Copy button */}
            <div className="space-y-2 text-xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-sunken0 font-mono block">
                Gateway & Record Identifiers
              </span>

              {/* Payment ID */}
              <div className="p-2.5 rounded-md bg-sunken border border-hairline flex items-center justify-between font-mono">
                <div>
                  <span className="text-ink-faint mr-2">Payment ID:</span>
                  <span className="font-bold text-ink-soft">
                    {selectedPayment.id.slice(0, 8)}…
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(selectedPayment.id, 'pid')}
                  className="inline-flex items-center gap-1 text-[11px] text-brand font-semibold cursor-pointer"
                >
                  {copiedKey === 'pid' ? <Check className="w-3 h-3 text-trust" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'pid' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Bachs Checkout ID */}
              {selectedPayment.bachs_checkout_id && (
                <div className="p-2.5 rounded-md bg-sunken border border-hairline flex items-center justify-between font-mono">
                  <div>
                    <span className="text-ink-faint mr-2">Checkout:</span>
                    <span className="font-bold text-ink-soft">
                      {selectedPayment.bachs_checkout_id.slice(0, 8)}…
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedPayment.bachs_checkout_id!, 'cid')}
                    className="inline-flex items-center gap-1 text-[11px] text-brand font-semibold cursor-pointer"
                  >
                    {copiedKey === 'cid' ? <Check className="w-3 h-3 text-trust" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'cid' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}

              {/* Bachs Charge ID */}
              {selectedPayment.bachs_charge_id && (
                <div className="p-2.5 rounded-md bg-sunken border border-hairline flex items-center justify-between font-mono">
                  <div>
                    <span className="text-ink-faint mr-2">Charge:</span>
                    <span className="font-bold text-ink-soft">
                      {selectedPayment.bachs_charge_id.slice(0, 8)}…
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedPayment.bachs_charge_id!, 'chid')}
                    className="inline-flex items-center gap-1 text-[11px] text-brand font-semibold cursor-pointer"
                  >
                    {copiedKey === 'chid' ? <Check className="w-3 h-3 text-trust" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'chid' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Note in full */}
            {selectedPayment.note && (
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-sunken0 font-mono block">
                  Transaction Note
                </span>
                <p className="p-3 bg-sunken rounded-md border border-hairline text-xs text-ink-soft whitespace-pre-wrap leading-relaxed">
                  {selectedPayment.note}
                </p>
              </div>
            )}

            {/* Customer Link & Actions */}
            {selectedPayment.lead && (
              <div className="pt-2 border-t border-sunken flex items-center gap-2">
                <Link
                  to={`/admin/leads/${selectedPayment.lead.id}`}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-md border border-hairline-strong text-ink-soft font-semibold text-xs hover:bg-sunken transition-colors"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Open member</span>
                </Link>

                <a
                  href={getWhatsAppLink(selectedPayment.lead.whatsapp, selectedPayment.lead.full_name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-md bg-trust hover:bg-trust text-white font-semibold text-xs transition-colors shadow-raise"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPaymentsPage;
