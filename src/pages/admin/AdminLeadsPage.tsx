import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  UserCheck,
  Search,
  Filter,
  RefreshCw,
  AlertCircle,
  MessageCircle,
  Clock,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  PhoneCall,
  UserX,
  Sparkles,
  Trash2
} from 'lucide-react';
import { listAdminLeads, bulkDeletePeople } from '../../services/adminService';
import { formatLagosDateTime, formatLagosDate } from '../../utils/format';
import { LeadListItem, FollowupStatus, BulkDeletePeopleResult } from '../../types/admin';

type TabType = 'unpaid' | 'paid_pending_profile' | 'all';
type PeriodType = 'today' | '7d' | '30d' | 'all';

export const AdminLeadsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // URL state
  const tabParam = (searchParams.get('tab') as TabType) || 'unpaid';
  const periodParam = (searchParams.get('period') as PeriodType) || '7d';
  const followupParam = searchParams.get('followup') || '';
  const searchParam = searchParams.get('search') || '';
  const pageParam = Math.max(1, parseInt(searchParams.get('page') || '1', 10));

  // Local state
  const [tab, setTab] = useState<TabType>(tabParam);
  const [period, setPeriod] = useState<PeriodType>(periodParam);
  const [followupStatus, setFollowupStatus] = useState<string>(followupParam);
  const [searchInput, setSearchInput] = useState<string>(searchParam);
  const [page, setPage] = useState<number>(pageParam);

  const [leads, setLeads] = useState<LeadListItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [tabCounts, setTabCounts] = useState<{ unpaid: number; paid_pending_profile: number; all: number }>({
    unpaid: 0,
    paid_pending_profile: 0,
    all: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const pageSize = 20;

  // Stage 6D: Selection & Bulk Delete state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkIncludePaid, setBulkIncludePaid] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [bulkDeleteSummary, setBulkDeleteSummary] = useState<string | null>(null);

  // Sync state from URL
  useEffect(() => {
    const urlTab = (searchParams.get('tab') as TabType) || 'unpaid';
    const urlPeriod = (searchParams.get('period') as PeriodType) || '7d';
    const urlFollowup = searchParams.get('followup') || '';
    const urlSearch = searchParams.get('search') || '';
    const urlPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10));

    setTab(urlTab);
    setPeriod(urlPeriod);
    setFollowupStatus(urlFollowup);
    setSearchInput(urlSearch);
    setPage(urlPage);
  }, [searchParams]);

  const updateFilters = useCallback(
    (newParams: Record<string, string>) => {
      const updated = new URLSearchParams(searchParams);
      Object.entries(newParams).forEach(([k, v]) => {
        if (!v) {
          updated.delete(k);
        } else {
          updated.set(k, v);
        }
      });
      setSearchParams(updated);
    },
    [searchParams, setSearchParams]
  );

  const fetchLeads = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    const res = await listAdminLeads({
      tab,
      period,
      followup_status: followupStatus || undefined,
      search: searchInput.trim() || undefined,
      page,
      page_size: pageSize,
    });

    if (res.error) {
      setError(res.error);
    } else if (res.data) {
      setLeads(res.data.rows);
      setTotalCount(res.data.total);
      setTabCounts(res.data.tab_counts);
    }
    setIsLoading(false);
  }, [tab, period, followupStatus, searchInput, page]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  const handleTabChange = (newTab: TabType) => {
    setTab(newTab);
    setPage(1);
    updateFilters({ tab: newTab, page: '1' });
  };

  const handlePeriodChange = (newPeriod: PeriodType) => {
    setPeriod(newPeriod);
    setPage(1);
    updateFilters({ period: newPeriod, page: '1' });
  };

  const handleFollowupChange = (status: string) => {
    setFollowupStatus(status);
    setPage(1);
    updateFilters({ followup: status, page: '1' });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    updateFilters({ search: searchInput.trim(), page: '1' });
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Stage 6D: Selection helpers
  const isAllSelected = leads.length > 0 && leads.every((l) => selectedIds.includes(l.id));
  const isPartiallySelected = leads.some((l) => selectedIds.includes(l.id)) && !isAllSelected;

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      const pageIds = leads.map((l) => l.id);
      setSelectedIds(Array.from(new Set([...selectedIds, ...pageIds])));
    }
  };

  const handleToggleSelectRow = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleDeselectAll = () => {
    setSelectedIds([]);
  };

  const handleOpenBulkDelete = () => {
    if (selectedIds.length === 0) return;
    setShowBulkDeleteModal(true);
    setBulkIncludePaid(false);
    setBulkDeleteError(null);
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0 || isBulkDeleting) return;

    const confirmed = window.confirm(
      'Are you sure you want to permanently delete this person? This cannot be undone.'
    );
    if (!confirmed) return;

    setIsBulkDeleting(true);
    setBulkDeleteError(null);

    const res = await bulkDeletePeople({
      lead_ids: selectedIds,
      confirm: 'DELETE',
      include_paid: bulkIncludePaid,
    });

    if (res.error) {
      setBulkDeleteError(res.error);
      setIsBulkDeleting(false);
    } else if (res.data) {
      const { deleted_count, skipped_paid_count, error_count } = res.data;
      const parts: string[] = [`Deleted ${deleted_count} person(s).`];
      if (skipped_paid_count > 0) {
        parts.push(`Skipped ${skipped_paid_count} with paid payments.`);
      }
      if (error_count > 0) {
        parts.push(`${error_count} failed.`);
      }
      setBulkDeleteSummary(parts.join(' '));
      setSelectedIds([]);
      setShowBulkDeleteModal(false);
      setIsBulkDeleting(false);
      fetchLeads();
      setTimeout(() => {
        setBulkDeleteSummary(null);
      }, 6000);
    }
  };

  const getFollowupBadge = (status: FollowupStatus) => {
    switch (status) {
      case 'new':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-200">
            New
          </span>
        );
      case 'contacted':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            Contacted
          </span>
        );
      case 'replied':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            Replied
          </span>
        );
      case 'converted':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
            Converted
          </span>
        );
      case 'not_interested':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200">
            Not Interested
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
              Lead Follow-up Desk
            </span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
            Matchmaking Funnel Leads
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
            Direct follow-up pipeline for unpaid quiz completions and pending paid profiles.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchLeads}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh lead data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* TABS WITH REAL COUNTS */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3">
        <button
          type="button"
          onClick={() => handleTabChange('unpaid')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            tab === 'unpaid'
              ? 'bg-rose-900 text-white shadow-sm'
              : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200'
          }`}
        >
          <span>Didn't Pay</span>
          <span
            className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${
              tab === 'unpaid' ? 'bg-amber-300 text-stone-950' : 'bg-stone-100 text-stone-700'
            }`}
          >
            {tabCounts.unpaid}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('paid_pending_profile')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            tab === 'paid_pending_profile'
              ? 'bg-rose-900 text-white shadow-sm'
              : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200'
          }`}
        >
          <span>Paid, Profile Pending</span>
          <span
            className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${
              tab === 'paid_pending_profile' ? 'bg-amber-300 text-stone-950' : 'bg-stone-100 text-stone-700'
            }`}
          >
            {tabCounts.paid_pending_profile}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('all')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            tab === 'all'
              ? 'bg-rose-900 text-white shadow-sm'
              : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200'
          }`}
        >
          <span>All Leads</span>
          <span
            className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${
              tab === 'all' ? 'bg-amber-300 text-stone-950' : 'bg-stone-100 text-stone-700'
            }`}
          >
            {tabCounts.all}
          </span>
        </button>
      </div>

      {/* FILTER CONTROLS BAR */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-stone-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        {/* Search */}
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-md relative">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by full name..."
            className="w-full pl-9 pr-20 py-2.5 rounded-xl border border-stone-200 text-xs sm:text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
          />
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-3" />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setPage(1);
                updateFilters({ search: '', page: '1' });
              }}
              className="absolute right-12 top-2.5 text-xs text-stone-400 hover:text-stone-600 px-1 cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="submit"
            className="absolute right-1.5 top-1.5 px-3 py-1 bg-stone-900 hover:bg-stone-950 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Find
          </button>
        </form>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {/* Period Filter */}
          <div className="flex items-center gap-1.5 bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-stone-500" />
            <span className="text-stone-500 font-medium">Period:</span>
            <select
              value={period}
              onChange={(e) => handlePeriodChange(e.target.value as PeriodType)}
              className="bg-transparent text-stone-800 font-semibold focus:outline-none cursor-pointer"
            >
              <option value="today">Today (Lagos)</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="all">All Time</option>
            </select>
          </div>

          {/* Followup Filter */}
          <div className="flex items-center gap-1.5 bg-stone-50 border border-stone-200 rounded-xl px-2.5 py-1.5">
            <Filter className="w-3.5 h-3.5 text-stone-500" />
            <span className="text-stone-500 font-medium">Status:</span>
            <select
              value={followupStatus}
              onChange={(e) => handleFollowupChange(e.target.value)}
              className="bg-transparent text-stone-800 font-semibold focus:outline-none cursor-pointer"
            >
              <option value="">All Statuses</option>
              <option value="new">New (Uncontacted)</option>
              <option value="contacted">Contacted</option>
              <option value="replied">Replied</option>
              <option value="converted">Converted</option>
              <option value="not_interested">Not Interested</option>
            </select>
          </div>
        </div>
      </div>

      {/* ERROR STATE */}
      {error && !isLoading && (
        <div className="bg-white rounded-2xl p-6 border border-rose-200 shadow-sm text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            Failed to Load Leads
          </h3>
          <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
            {error}
          </p>
          <button
            type="button"
            onClick={fetchLeads}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* LOADING STATE */}
      {isLoading && (
        <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm text-center space-y-4">
          <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-stone-500 font-medium">
            Fetching matchmaking leads and follow-up history…
          </p>
        </div>
      )}

      {/* EMPTY STATE */}
      {!isLoading && !error && leads.length === 0 && (
        <div className="bg-white rounded-2xl p-10 border border-stone-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-stone-100 text-stone-400 mx-auto flex items-center justify-center">
            <UserCheck className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            No Leads Found
          </h3>
          <p className="text-xs sm:text-sm text-stone-500 max-w-sm mx-auto">
            No records matched the selected period, tab, and filter criteria.
          </p>
          {(searchInput || followupStatus) && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setFollowupStatus('');
                setPage(1);
                updateFilters({ search: '', followup: '', page: '1' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* LEADS LIST CONTENT */}
      {!isLoading && !error && leads.length > 0 && (
        <>
          {/* DESKTOP TABLE (Hidden on small screens) */}
          <div className="hidden lg:block bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-stone-50/75 border-b border-stone-200 text-stone-600 font-semibold uppercase tracking-wider">
                  <th className="py-3.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = isPartiallySelected;
                      }}
                      onChange={handleToggleSelectAll}
                      className="rounded border-stone-300 text-rose-900 focus:ring-rose-900 cursor-pointer"
                      title="Select all on this page"
                    />
                  </th>
                  <th className="py-3.5 px-4">Lead Name</th>
                  <th className="py-3.5 px-4">Seeking</th>
                  <th className="py-3.5 px-4">Quiz Highlights</th>
                  <th className="py-3.5 px-4">Signed Up</th>
                  <th className="py-3.5 px-4">Campaign</th>
                  <th className="py-3.5 px-4">Follow-up</th>
                  <th className="py-3.5 px-4 text-center">Contacted</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-800">
                {leads.map((lead) => (
                  <tr
                    key={lead.id}
                    className={`transition-colors ${
                      selectedIds.includes(lead.id)
                        ? 'bg-rose-50/60 hover:bg-rose-50/80'
                        : 'hover:bg-stone-50/60'
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        onChange={(e) => handleToggleSelectRow(lead.id, e as unknown as React.MouseEvent)}
                        className="rounded border-stone-300 text-rose-900 focus:ring-rose-900 cursor-pointer"
                      />
                    </td>

                    {/* Name & Phone */}
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-stone-950 font-serif text-sm">
                        {lead.full_name}
                      </div>
                      <div className="font-mono text-[11px] text-stone-500 mt-0.5">
                        +{lead.whatsapp}
                      </div>
                      {lead.plan_name && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{lead.plan_name}</span>
                        </div>
                      )}
                    </td>

                    {/* Seeking */}
                    <td className="py-3.5 px-4">
                      <span className="capitalize font-medium text-stone-700">
                        {lead.seeking_gender === 'husband' ? 'Husband' : 'Wife'}
                      </span>
                    </td>

                    {/* Highlights */}
                    <td className="py-3.5 px-4 max-w-xs">
                      <div className="space-y-1 text-[11px]">
                        {lead.quiz_highlights.timeline && (
                          <div className="truncate text-stone-700">
                            <span className="text-stone-400">Timeline:</span> {lead.quiz_highlights.timeline}
                          </div>
                        )}
                        {lead.quiz_highlights.hardest && (
                          <div className="truncate text-stone-600">
                            <span className="text-stone-400">Hardest:</span> {lead.quiz_highlights.hardest}
                          </div>
                        )}
                        {lead.quiz_highlights.readiness && (
                          <div className="truncate text-stone-500">
                            <span className="text-stone-400">Readiness:</span> {lead.quiz_highlights.readiness}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Sign-up Time */}
                    <td className="py-3.5 px-4 text-stone-600 whitespace-nowrap">
                      {formatLagosDateTime(lead.created_at)}
                    </td>

                    {/* Campaign */}
                    <td className="py-3.5 px-4 text-stone-600 whitespace-nowrap">
                      <div className="font-mono text-[11px] text-stone-700">
                        {lead.utm_source || 'direct'}
                      </div>
                      <div className="text-[10px] text-stone-400 truncate max-w-[120px]">
                        {lead.utm_campaign || '(none)'}
                      </div>
                    </td>

                    {/* Followup Badge */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {getFollowupBadge(lead.followup.status)}
                      {lead.followup.last_contacted_at && (
                        <div className="text-[10px] text-stone-400 mt-1">
                          Last: {formatLagosDate(lead.followup.last_contacted_at)}
                        </div>
                      )}
                    </td>

                    {/* Contact Count */}
                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                      <span
                        className={`inline-block font-mono text-xs font-semibold px-2 py-0.5 rounded-full ${
                          lead.followup.contact_count >= 3
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : lead.followup.contact_count > 0
                            ? 'bg-stone-100 text-stone-800'
                            : 'text-stone-400'
                        }`}
                      >
                        {lead.followup.contact_count}×
                      </span>
                    </td>

                    {/* WhatsApp Button opens lead detail */}
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => navigate(`/admin/leads/${lead.id}`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs shadow-sm transition-all cursor-pointer"
                        title="Open lead contact desk"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* MOBILE CARDS (Visible on small screens) */}
          <div className="lg:hidden space-y-3">
            {leads.map((lead) => (
              <div
                key={lead.id}
                className={`bg-white rounded-2xl p-4 border shadow-sm space-y-3 transition-all ${
                  selectedIds.includes(lead.id)
                    ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                    : 'border-stone-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div onClick={(e) => e.stopPropagation()} className="pt-0.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        onChange={(e) => handleToggleSelectRow(lead.id, e as unknown as React.MouseEvent)}
                        className="rounded border-stone-300 text-rose-900 focus:ring-rose-900 cursor-pointer"
                      />
                    </div>
                    <div>
                      <h3 className="font-serif font-bold text-stone-950 text-base">
                        {lead.full_name}
                      </h3>
                      <div className="font-mono text-xs text-stone-500 mt-0.5">
                        +{lead.whatsapp} · Seeking {lead.seeking_gender === 'husband' ? 'Husband' : 'Wife'}
                      </div>
                    </div>
                  </div>
                  <div>{getFollowupBadge(lead.followup.status)}</div>
                </div>

                {lead.plan_name && (
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Paid: {lead.plan_name}</span>
                  </div>
                )}

                {/* Highlights */}
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100 text-xs space-y-1">
                  {lead.quiz_highlights.timeline && (
                    <div className="text-stone-700">
                      <span className="text-stone-400">Timeline:</span> {lead.quiz_highlights.timeline}
                    </div>
                  )}
                  {lead.quiz_highlights.hardest && (
                    <div className="text-stone-600">
                      <span className="text-stone-400">Hardest:</span> {lead.quiz_highlights.hardest}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-stone-500 pt-1 border-t border-stone-100">
                  <div>
                    <span>Signed: {formatLagosDate(lead.created_at)}</span>
                    <span className="ml-2 font-mono text-stone-400">({lead.utm_source || 'direct'})</span>
                  </div>
                  <div className="font-mono">
                    Contacted: {lead.followup.contact_count}×
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/admin/leads/${lead.id}`)}
                  className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Open WhatsApp Lead Desk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* PAGINATION */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
            <p className="text-xs text-stone-500">
              Showing <span className="font-semibold text-stone-800">{leads.length}</span> of{' '}
              <span className="font-semibold text-stone-800">{totalCount}</span> leads (Page {page} of{' '}
              {totalPages})
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const newPage = Math.max(1, page - 1);
                  setPage(newPage);
                  updateFilters({ page: String(newPage) });
                }}
                disabled={page <= 1}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed bg-stone-50 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const newPage = Math.min(totalPages, page + 1);
                  setPage(newPage);
                  updateFilters({ page: String(newPage) });
                }}
                disabled={page >= totalPages}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed bg-stone-50 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Sticky selection bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-stone-900 text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-4 border border-stone-700">
          <span className="text-xs font-semibold">
            {selectedIds.length} lead{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <button
            type="button"
            onClick={handleDeselectAll}
            className="text-xs text-stone-300 hover:text-white underline cursor-pointer"
          >
            Deselect all
          </button>
          <button
            type="button"
            onClick={handleOpenBulkDelete}
            className="py-1.5 px-3.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-md"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected</span>
          </button>
        </div>
      )}

      {/* Bulk Delete Modal */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-md w-full border border-stone-200 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-900 mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-xl font-bold text-stone-950">
                Delete {selectedIds.length} Person{selectedIds.length > 1 ? 's' : ''} Completely?
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                This will permanently delete the selected leads, any submitted profiles, photos from storage, and associated records.
              </p>
            </div>

            {/* Selected names preview */}
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs space-y-1">
              <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block">
                Selected candidates:
              </span>
              <p className="text-stone-800 font-medium leading-relaxed">
                {(() => {
                  const names = leads
                    .filter((l) => selectedIds.includes(l.id))
                    .map((l) => l.full_name.trim().split(/\s+/)[0]);
                  if (names.length <= 10) {
                    return names.join(', ');
                  }
                  return `${names.slice(0, 10).join(', ')} and ${names.length - 10} more`;
                })()}
              </p>
            </div>

            {/* Checkbox: Also delete people with paid payments */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={bulkIncludePaid}
                onChange={(e) => setBulkIncludePaid(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-rose-900 focus:ring-rose-900"
              />
              <span className="leading-relaxed">
                <strong>Also delete people with paid payments.</strong> If left unchecked, leads with paid payments will be skipped safely.
              </span>
            </label>

            {bulkDeleteError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {bulkDeleteError}
              </div>
            )}

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowBulkDeleteModal(false);
                  setBulkDeleteError(null);
                }}
                disabled={isBulkDeleting}
                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                disabled={isBulkDeleting}
                className="flex-1 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                {isBulkDeleting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isBulkDeleting ? 'Deleting...' : 'Delete Selected'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Summary toast banner */}
      {bulkDeleteSummary && (
        <div className="fixed top-20 right-6 z-50 bg-stone-900 text-white px-5 py-3 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 border border-stone-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{bulkDeleteSummary}</span>
        </div>
      )}
    </div>
  );
};

export default AdminLeadsPage;
