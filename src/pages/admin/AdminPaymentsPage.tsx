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
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Paid
          </span>
        );
      case 'needs_review':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
            <AlertTriangle className="w-3 h-3 text-rose-600" />
            Needs review
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3 text-amber-600" />
            Pending
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-600 border border-stone-200">
            <XCircle className="w-3 h-3 text-stone-500" />
            Failed
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-500 border border-stone-200">
            Expired
          </span>
        );
      default:
        return <span className="text-xs text-stone-500">{st}</span>;
    }
  };

  const totalPages = Math.ceil(total / pageSize) || 1;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-sm">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
            Transaction Ledger
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
            Payments & Collections
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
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
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50"
          title="Refresh transaction data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRows ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Global error alert */}
      {errorMessage && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={fetchPayments}
            className="px-3 py-1 bg-white border border-rose-300 rounded-lg text-xs font-semibold hover:bg-rose-50 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: FINANCIAL SUMMARY CARDS & PER-PLAN BREAKDOWN                   */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-rose-900" />
            <h2 className="font-serif text-base font-bold text-stone-900">
              Revenue & Volume Summary
            </h2>
          </div>

          {/* 7d / 30d / All toggle */}
          <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
            {(['7d', '30d', 'all'] as const).map((pKey) => (
              <button
                key={pKey}
                type="button"
                onClick={() => setSummaryPeriod(pKey)}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  summaryPeriod === pKey
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-500 hover:text-stone-900'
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
          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
              <span>Paid Count</span>
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-emerald-950">
              {isLoadingSummary ? '—' : summary?.paid_count.toLocaleString() ?? '0'}
            </p>
            <p className="text-[10px] text-emerald-700">Completed payments</p>
          </div>

          {/* Card 2: Revenue */}
          <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-100 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              <span>Gross Revenue</span>
              <CreditCard className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-amber-950 truncate">
              {isLoadingSummary ? '—' : formatNaira(summary?.revenue_ngn ?? 0)}
            </p>
            <p className="text-[10px] text-amber-700">Collected in Naira</p>
          </div>

          {/* Card 3: Needs Review */}
          <div className="p-4 rounded-xl bg-rose-50/60 border border-rose-100 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-rose-800">
              <span>Needs Review</span>
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-rose-950">
              {isLoadingSummary ? '—' : summary?.needs_review_count.toLocaleString() ?? '0'}
            </p>
            <p className="text-[10px] text-rose-700">Amount mismatch</p>
          </div>

          {/* Card 4: Pending */}
          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-stone-600">
              <span>Pending</span>
              <Clock className="w-3.5 h-3.5" />
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
              {isLoadingSummary ? '—' : summary?.pending_count.toLocaleString() ?? '0'}
            </p>
            <p className="text-[10px] text-stone-500">Awaiting checkout</p>
          </div>
        </div>

        {/* Per-Plan Revenue Breakdown Table */}
        {summary && summary.by_plan && summary.by_plan.length > 0 && (
          <div className="pt-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600 mb-2 font-mono">
              Breakdown by Plan ({summaryPeriod === '7d' ? '7 Days' : summaryPeriod === '30d' ? '30 Days' : 'All Time'})
            </h3>
            <div className="rounded-xl border border-stone-200 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 text-stone-600 font-semibold border-b border-stone-200">
                  <tr>
                    <th className="px-4 py-2.5">Plan Name</th>
                    <th className="px-4 py-2.5 text-right">Paid Count</th>
                    <th className="px-4 py-2.5 text-right">Revenue (₦)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 bg-white">
                  {summary.by_plan.map((item, idx) => (
                    <tr key={idx} className="hover:bg-stone-50/50">
                      <td className="px-4 py-2.5 font-medium text-stone-900">
                        {item.plan_name}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-stone-700">
                        {item.paid_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-stone-900">
                        {formatNaira(item.revenue_ngn)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {summary.truncated && (
              <p className="text-[10px] text-stone-400 mt-1 italic">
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
        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-stone-200 text-xs font-semibold">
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
              className={`px-3.5 py-2 rounded-xl transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                status === tab.key
                  ? 'bg-rose-900 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/60'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] ${
                  status === tab.key
                    ? 'bg-white/20 text-white'
                    : 'bg-stone-200 text-stone-700'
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
            <Filter className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            <div className="inline-flex rounded-xl bg-white border border-stone-200 p-1 text-xs font-semibold shadow-xs">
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
                  className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                    period === pItem.key
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {pItem.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search form */}
          <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value.replace(/[^a-zA-Z0-9\s'-]/g, '').slice(0, 50))}
              placeholder="Search member name…"
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-stone-200 bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-900 shadow-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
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
        <div className="bg-white rounded-2xl p-12 text-center border border-stone-200">
          <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-stone-500">Loading payments list…</p>
        </div>
      ) : payments.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 text-center border border-stone-200 space-y-3">
          <CreditCard className="w-8 h-8 text-stone-400 mx-auto" />
          <h3 className="font-serif text-lg font-bold text-stone-900">No payments found</h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto">
            {searchQuery
              ? `No transactions match member "${searchQuery}".`
              : `No payments recorded for period "${period}" with status "${status}".`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table View */}
          <div className="hidden md:block bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 text-stone-600 font-semibold border-b border-stone-200 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-5 py-3.5">Date & Time</th>
                  <th className="px-5 py-3.5">Member</th>
                  <th className="px-5 py-3.5">Plan</th>
                  <th className="px-5 py-3.5">Amount</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {payments.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPayment(p)}
                    className="hover:bg-rose-50/20 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3.5 text-stone-600 whitespace-nowrap">
                      {formatLagosDateTime(p.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      {p.lead ? (
                        <div className="font-semibold text-stone-900 hover:text-rose-900">
                          {p.lead.full_name}
                        </div>
                      ) : (
                        <span className="text-stone-400 italic">Anonymous lead</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-stone-800 font-medium">
                      {p.plan_name}
                    </td>
                    <td className="px-5 py-3.5 font-bold font-mono text-stone-900">
                      {formatNaira(p.amount_ngn)}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      {renderStatusChip(p.status)}
                    </td>
                    <td className="px-5 py-3.5 text-stone-500 max-w-[200px] truncate">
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
                className="bg-white rounded-xl p-4 border border-stone-200 shadow-xs space-y-2.5 active:bg-stone-50 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-stone-500">
                    {formatLagosDateTime(p.created_at)}
                  </span>
                  {renderStatusChip(p.status)}
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-bold text-sm text-stone-900 truncate">
                    {p.lead?.full_name || 'Anonymous lead'}
                  </div>
                  <div className="font-mono font-bold text-stone-900">
                    {formatNaira(p.amount_ngn)}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-stone-600 pt-1 border-t border-stone-100">
                  <span>{p.plan_name}</span>
                  {p.note && <span className="text-stone-400 truncate max-w-[150px]">{p.note}</span>}
                </div>
              </div>
            ))}
          </div>

          {/* Pagination bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-2 text-xs text-stone-500 pt-2">
            <div>
              Showing {total === 0 ? 0 : (page - 1) * pageSize + 1} to{' '}
              {Math.min(page * pageSize, total)} of {total.toLocaleString()} transactions
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                disabled={page <= 1}
                className="p-2 rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono font-semibold text-stone-800">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={page >= totalPages}
                className="p-2 rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-xl space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-900 text-amber-300 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-bold text-stone-900">
                    Payment Details
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    {formatLagosDateTime(selectedPayment.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayment(null)}
                className="text-stone-400 hover:text-stone-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Status and Price Banner */}
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
                  {selectedPayment.plan_name}
                </span>
                <span className="font-serif text-2xl font-bold text-stone-950">
                  {formatNaira(selectedPayment.amount_ngn)}
                </span>
                {selectedPayment.paid_amount !== null && selectedPayment.paid_amount !== undefined && (
                  <span className="text-[11px] text-stone-500 block">
                    Paid amount: {formatNaira(selectedPayment.paid_amount)}
                  </span>
                )}
              </div>
              <div>{renderStatusChip(selectedPayment.status)}</div>
            </div>

            {/* Contextual Warning Notes */}
            {selectedPayment.status === 'needs_review' && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  The amount received did not match the plan price. Check this payment in your Bachs dashboard and contact the customer. Refunds are done in Bachs.
                </p>
              </div>
            )}

            {selectedPayment.status === 'pending' && isPendingOld(selectedPayment.created_at) && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  The customer started checkout but never paid.
                </p>
              </div>
            )}

            {/* Identifiers with Copy button */}
            <div className="space-y-2 text-xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 font-mono block">
                Gateway & Record Identifiers
              </span>

              {/* Payment ID */}
              <div className="p-2.5 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between font-mono">
                <div>
                  <span className="text-stone-400 mr-2">Payment ID:</span>
                  <span className="font-bold text-stone-800">
                    {selectedPayment.id.slice(0, 8)}…
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(selectedPayment.id, 'pid')}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-900 font-semibold cursor-pointer"
                >
                  {copiedKey === 'pid' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'pid' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Bachs Checkout ID */}
              {selectedPayment.bachs_checkout_id && (
                <div className="p-2.5 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between font-mono">
                  <div>
                    <span className="text-stone-400 mr-2">Checkout:</span>
                    <span className="font-bold text-stone-800">
                      {selectedPayment.bachs_checkout_id.slice(0, 8)}…
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedPayment.bachs_checkout_id!, 'cid')}
                    className="inline-flex items-center gap-1 text-[11px] text-rose-900 font-semibold cursor-pointer"
                  >
                    {copiedKey === 'cid' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'cid' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}

              {/* Bachs Charge ID */}
              {selectedPayment.bachs_charge_id && (
                <div className="p-2.5 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between font-mono">
                  <div>
                    <span className="text-stone-400 mr-2">Charge:</span>
                    <span className="font-bold text-stone-800">
                      {selectedPayment.bachs_charge_id.slice(0, 8)}…
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedPayment.bachs_charge_id!, 'chid')}
                    className="inline-flex items-center gap-1 text-[11px] text-rose-900 font-semibold cursor-pointer"
                  >
                    {copiedKey === 'chid' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'chid' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Note in full */}
            {selectedPayment.note && (
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 font-mono block">
                  Transaction Note
                </span>
                <p className="p-3 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-700 whitespace-pre-wrap leading-relaxed">
                  {selectedPayment.note}
                </p>
              </div>
            )}

            {/* Customer Link & Actions */}
            {selectedPayment.lead && (
              <div className="pt-2 border-t border-stone-100 flex items-center gap-2">
                <Link
                  to={`/admin/leads/${selectedPayment.lead.id}`}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-stone-300 text-stone-800 font-semibold text-xs hover:bg-stone-50 transition-colors"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Open member</span>
                </Link>

                <a
                  href={getWhatsAppLink(selectedPayment.lead.whatsapp, selectedPayment.lead.full_name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs transition-colors shadow-sm"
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
