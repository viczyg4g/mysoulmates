import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import {
  Users,
  Search,
  ChevronLeft,
  ChevronRight,
  Filter,
  RefreshCw,
  AlertCircle,
  Clock,
  CheckCircle2,
  HelpCircle,
  XCircle,
  Image as ImageIcon,
  ArrowRight,
  Trash2
} from 'lucide-react';
import { listAdminProfiles, bulkDeletePeople } from '../../services/adminService';
import { formatLagosDateTime } from '../../utils/format';
import { ProfileListItem, ProfileStatus, BulkDeletePeopleResult } from '../../types/admin';

export const AdminProfilesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const currentStatusParam = searchParams.get('status') || 'all';
  const currentPageParam = parseInt(searchParams.get('page') || '1', 10);
  const currentSearchParam = searchParams.get('search') || '';

  const [profiles, setProfiles] = useState<ProfileListItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [statusCounts, setStatusCounts] = useState({
    all: 0,
    submitted: 0,
    needs_changes: 0,
    approved: 0,
    rejected: 0,
  });

  const [searchInput, setSearchInput] = useState(currentSearchParam);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stage 6D: Selection & Bulk Delete state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkIncludePaid, setBulkIncludePaid] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [bulkDeleteSummary, setBulkDeleteSummary] = useState<string | null>(null);

  const pageSize = 20;

  const fetchProfiles = async () => {
    setIsLoading(true);
    setError(null);

    const res = await listAdminProfiles({
      status: currentStatusParam !== 'all' ? currentStatusParam : undefined,
      search: currentSearchParam || undefined,
      page: currentPageParam,
      page_size: pageSize,
    });

    if (res.error) {
      setError(res.error);
      setProfiles([]);
    } else if (res.data) {
      setProfiles(res.data.rows);
      setTotalCount(res.data.total);
      setStatusCounts(res.data.status_counts);
    }

    setIsLoading(false);
  };

  useEffect(() => {
    fetchProfiles();
  }, [currentStatusParam, currentPageParam, currentSearchParam]);

  const handleTabChange = (status: string) => {
    const params = new URLSearchParams(searchParams);
    if (status === 'all') {
      params.delete('status');
    } else {
      params.set('status', status);
    }
    params.set('page', '1');
    setSearchParams(params);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams(searchParams);
    const cleaned = searchInput.trim();
    if (cleaned) {
      params.set('search', cleaned);
    } else {
      params.delete('search');
    }
    params.set('page', '1');
    setSearchParams(params);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    const params = new URLSearchParams(searchParams);
    params.delete('search');
    params.set('page', '1');
    setSearchParams(params);
  };

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchParams);
    params.set('page', newPage.toString());
    setSearchParams(params);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Stage 6D: Selection helpers
  const isAllSelected = profiles.length > 0 && profiles.every((p) => selectedIds.includes(p.id));
  const isPartiallySelected = profiles.some((p) => selectedIds.includes(p.id)) && !isAllSelected;

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      const pageIds = profiles.map((p) => p.id);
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
      fetchProfiles();
      setTimeout(() => {
        setBulkDeleteSummary(null);
      }, 6000);
    }
  };

  const getStatusBadge = (status: ProfileStatus) => {
    switch (status) {
      case 'submitted':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300/80 px-2 py-0.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse" />
            <span>New</span>
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-100 text-emerald-900 border border-emerald-300/80 px-2 py-0.5 rounded-full">
            <CheckCircle2 className="w-3 h-3 text-emerald-700" />
            <span>Approved</span>
          </span>
        );
      case 'needs_changes':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-blue-100 text-blue-900 border border-blue-300/80 px-2 py-0.5 rounded-full">
            <HelpCircle className="w-3 h-3 text-blue-700" />
            <span>Needs Changes</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-300 px-2 py-0.5 rounded-full">
            <XCircle className="w-3 h-3 text-stone-500" />
            <span>Rejected</span>
          </span>
        );
    }
  };

  const tabs = [
    { key: 'all', label: 'All', count: statusCounts.all },
    { key: 'submitted', label: 'Submitted', count: statusCounts.submitted, isNew: true },
    { key: 'needs_changes', label: 'Needs Changes', count: statusCounts.needs_changes },
    { key: 'approved', label: 'Approved', count: statusCounts.approved },
    { key: 'rejected', label: 'Rejected', count: statusCounts.rejected },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
            Confidential Member Profiles
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
            Evaluate, verify, and manage intentional matchmaking applications.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchProfiles}
          disabled={isLoading}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Status Filter Tabs */}
      <div className="border-b border-stone-200 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 min-w-max pb-2">
          {tabs.map((tab) => {
            const isSelected = currentStatusParam === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabChange(tab.key)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-rose-900 text-white shadow-sm'
                    : 'text-stone-600 hover:text-stone-950 hover:bg-stone-100 bg-white border border-stone-200'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : tab.isNew && tab.count > 0
                      ? 'bg-amber-100 text-amber-900 font-bold'
                      : 'bg-stone-100 text-stone-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Search Input Bar */}
      <form onSubmit={handleSearchSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search profiles by full name…"
            className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-stone-200 bg-white text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-900"
          />
          {searchInput && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-400 hover:text-stone-700"
            >
              Clear
            </button>
          )}
        </div>
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-950 text-white font-semibold text-xs transition-colors cursor-pointer"
        >
          Search
        </button>
      </form>

      {/* ERROR STATE */}
      {!isLoading && error && (
        <div className="bg-white rounded-2xl p-6 border border-rose-200 shadow-sm text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-700 mx-auto" />
          <h3 className="font-serif text-lg font-bold text-stone-900">
            Error Loading Profiles
          </h3>
          <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">{error}</p>
          <button
            type="button"
            onClick={fetchProfiles}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* LOADING SKELETON */}
      {isLoading && (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-white rounded-2xl p-5 border border-stone-200 space-y-2">
              <div className="h-5 bg-stone-200 rounded w-1/4" />
              <div className="h-4 bg-stone-100 rounded w-1/2" />
            </div>
          ))}
        </div>
      )}

      {/* EMPTY STATE */}
      {!isLoading && !error && profiles.length === 0 && (
        <div className="bg-white rounded-2xl p-10 border border-stone-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-stone-100 text-stone-400 mx-auto flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            No Profiles Found
          </h3>
          <p className="text-xs sm:text-sm text-stone-500 max-w-sm mx-auto">
            {currentSearchParam
              ? `No profile records matched "${currentSearchParam}".`
              : currentStatusParam !== 'all'
              ? `No profiles currently marked as "${currentStatusParam}".`
              : 'No member profiles have been submitted yet.'}
          </p>
          {currentSearchParam && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold"
            >
              Clear Search Filter
            </button>
          )}
        </div>
      )}

      {/* PROFILES LIST: DESKTOP TABLE & MOBILE CARDS */}
      {!isLoading && !error && profiles.length > 0 && (
        <div className="space-y-4">
          {/* Desktop Table View (md and up) */}
          <div className="hidden md:block bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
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
                  <th className="py-3.5 px-5">Member</th>
                  <th className="py-3.5 px-4">Gender & Age</th>
                  <th className="py-3.5 px-4">Residence</th>
                  <th className="py-3.5 px-4">Genotype</th>
                  <th className="py-3.5 px-4">Plan</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Submitted</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-xs text-stone-700">
                {profiles.map((profile) => (
                  <tr
                    key={profile.id}
                    onClick={() => navigate(`/admin/profiles/${profile.id}`)}
                    className={`transition-colors cursor-pointer ${
                      selectedIds.includes(profile.id)
                        ? 'bg-rose-50/60 hover:bg-rose-50/80'
                        : 'hover:bg-amber-50/40'
                    }`}
                  >
                    <td className="py-4 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(profile.id)}
                        onChange={(e) => handleToggleSelectRow(profile.id, e as unknown as React.MouseEvent)}
                        className="rounded border-stone-300 text-rose-900 focus:ring-rose-900 cursor-pointer"
                      />
                    </td>
                    <td className="py-4 px-5 font-semibold text-stone-950">
                      <div className="flex items-center gap-2">
                        <span>{profile.full_name}</span>
                        {profile.photo_count > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] text-stone-500 bg-stone-100 px-1.5 py-0.5 rounded font-mono"
                            title={`${profile.photo_count} photo(s)`}
                          >
                            <ImageIcon className="w-2.5 h-2.5 text-stone-400" />
                            <span>{profile.photo_count}</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-4 capitalize">
                      {profile.gender}, {profile.age} yrs
                    </td>
                    <td className="py-4 px-4">{profile.state_of_residence}</td>
                    <td className="py-4 px-4 font-mono font-medium">{profile.genotype}</td>
                    <td className="py-4 px-4 font-medium text-stone-900">
                      {profile.plan_name}
                    </td>
                    <td className="py-4 px-4">{getStatusBadge(profile.status)}</td>
                    <td className="py-4 px-4 text-stone-500 font-mono text-[11px]">
                      {formatLagosDateTime(profile.submitted_at)}
                    </td>
                    <td className="py-4 px-4 text-right">
                      <Link
                        to={`/admin/profiles/${profile.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-semibold text-rose-900 hover:text-rose-950"
                      >
                        <span>Review</span>
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards View (sm and down) */}
          <div className="md:hidden space-y-3">
            {profiles.map((profile) => (
              <div
                key={profile.id}
                onClick={() => navigate(`/admin/profiles/${profile.id}`)}
                className={`bg-white rounded-2xl p-4 border transition-all cursor-pointer shadow-sm active:scale-[0.99] ${
                  selectedIds.includes(profile.id)
                    ? 'border-rose-400 bg-rose-50/40 ring-1 ring-rose-400'
                    : profile.status === 'submitted'
                    ? 'border-amber-300 ring-1 ring-amber-300/30'
                    : 'border-stone-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div onClick={(e) => e.stopPropagation()} className="pt-0.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(profile.id)}
                        onChange={(e) => handleToggleSelectRow(profile.id, e as unknown as React.MouseEvent)}
                        className="rounded border-stone-300 text-rose-900 focus:ring-rose-900 cursor-pointer"
                      />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-serif font-bold text-base text-stone-950 truncate">
                        {profile.full_name}
                      </h3>
                      <p className="text-xs text-stone-500 capitalize">
                        {profile.gender}, {profile.age} yrs · {profile.state_of_residence}
                      </p>
                    </div>
                  </div>
                  <div>{getStatusBadge(profile.status)}</div>
                </div>

                <div className="grid grid-cols-2 gap-2 py-2 border-y border-stone-100 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                      Genotype
                    </span>
                    <span className="font-mono font-medium text-stone-800">
                      {profile.genotype}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                      Membership Plan
                    </span>
                    <span className="font-medium text-stone-800">
                      {profile.plan_name}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] text-stone-500">
                  <div className="flex items-center gap-1">
                    <ImageIcon className="w-3 h-3 text-stone-400" />
                    <span>{profile.photo_count} photo(s)</span>
                  </div>
                  <span className="font-semibold text-rose-900 flex items-center gap-1">
                    <span>Review details</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="bg-white rounded-2xl p-4 border border-stone-200 shadow-sm flex items-center justify-between gap-4">
              <button
                type="button"
                disabled={currentPageParam <= 1}
                onClick={() => handlePageChange(currentPageParam - 1)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <span className="text-xs text-stone-600 font-mono">
                Page {currentPageParam} of {totalPages} ({totalCount} total)
              </span>

              <button
                type="button"
                disabled={currentPageParam >= totalPages}
                onClick={() => handlePageChange(currentPageParam + 1)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Sticky selection bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-stone-900 text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-4 border border-stone-700">
          <span className="text-xs font-semibold">
            {selectedIds.length} person{selectedIds.length > 1 ? 's' : ''} selected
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
                This will permanently delete the selected member records, including leads, submitted profiles, storage photos, payments, and introduction history.
              </p>
            </div>

            {/* Selected names preview */}
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs space-y-1">
              <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block">
                Selected candidates:
              </span>
              <p className="text-stone-800 font-medium leading-relaxed">
                {(() => {
                  const names = profiles
                    .filter((p) => selectedIds.includes(p.id))
                    .map((p) => p.full_name.trim().split(/\s+/)[0]);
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
                <strong>Also delete people with paid payments.</strong> If left unchecked, members with paid payments will be skipped safely.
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

export default AdminProfilesPage;
