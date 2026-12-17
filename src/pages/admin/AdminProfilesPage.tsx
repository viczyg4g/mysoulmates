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
import { supabaseAdmin } from '../../lib/supabaseAdmin';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { formatLagosDateTime } from '../../utils/format';
import { ProfileListItem, ProfileStatus, BulkDeletePeopleResult } from '../../types/admin';

/**
 * The list a desk member was just looking at, kept for the session.
 *
 * Opening a profile and pressing back used to unmount this page, so the
 * counts rendered as "All 0" while the list reloaded and the scroll position
 * was lost. The last view is now painted from memory first and refreshed
 * quietly in the background.
 */
interface ProfilesViewCache {
  rows: ProfileListItem[];
  total: number;
  statusCounts: { all: number; submitted: number; needs_changes: number; approved: number; rejected: number };
  badgeMap: Record<string, any>;
}

const viewCache = new Map<string, ProfilesViewCache>();
const scrollCache = new Map<string, number>();

export const AdminProfilesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const currentStatusParam = searchParams.get('status') || 'all';
  const currentPageParam = parseInt(searchParams.get('page') || '1', 10);
  const currentSearchParam = searchParams.get('search') || '';
  const cacheKey = `${currentStatusParam}|${currentPageParam}|${currentSearchParam}`;
  const cachedView = viewCache.get(cacheKey);

  const [profiles, setProfiles] = useState<ProfileListItem[]>(() => cachedView?.rows || []);
  const [badgeMap, setBadgeMap] = useState<Record<string, any>>(() => cachedView?.badgeMap || {});
  const [totalCount, setTotalCount] = useState(() => cachedView?.total || 0);
  const [statusCounts, setStatusCounts] = useState(() =>
    cachedView?.statusCounts || {
      all: 0,
      submitted: 0,
      needs_changes: 0,
      approved: 0,
      rejected: 0,
    }
  );

  const [searchInput, setSearchInput] = useState(currentSearchParam);
  const [isLoading, setIsLoading] = useState(() => !cachedView);
  const [error, setError] = useState<string | null>(null);

  // Stage 6D: Selection & Bulk Delete state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkIncludePaid, setBulkIncludePaid] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [bulkDeleteSummary, setBulkDeleteSummary] = useState<string | null>(null);

  const pageSize = 20;

  const fetchProfiles = async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    setError(null);

    const res = await listAdminProfiles({
      status: currentStatusParam !== 'all' ? currentStatusParam : undefined,
      search: currentSearchParam || undefined,
      page: currentPageParam,
      page_size: pageSize,
    });

    if (res.error) {
      setError(res.error);
      // A quiet refresh must never wipe a list that is already on screen.
      if (!quiet) {
        setProfiles([]);
        setTotalCount(0);
      }
    } else if (res.data) {
      setProfiles(res.data.rows);
      setTotalCount(res.data.total);
      setStatusCounts(res.data.status_counts);
      let map: Record<string, any> = {};
      // Badge overview for this page.
      if (supabaseAdmin) {
        const ids = res.data.rows.map((p: any) => p.id);
        const { data: badges } = await supabaseAdmin.rpc('admin_badge_overview', { p_profile_ids: ids });
        (badges || []).forEach((b: any) => { map[b.profile_id] = b; });
        setBadgeMap(map);
      }
      viewCache.set(cacheKey, {
        rows: res.data.rows,
        total: res.data.total,
        statusCounts: res.data.status_counts,
        badgeMap: map,
      });
    }

    setIsLoading(false);
  };

  useEffect(() => {
    const key = cacheKey;
    const cached = viewCache.get(key);
    if (cached) {
      setProfiles(cached.rows);
      setTotalCount(cached.total);
      setStatusCounts(cached.statusCounts);
      setBadgeMap(cached.badgeMap);
      setIsLoading(false);
      const y = scrollCache.get(key);
      if (typeof y === 'number') {
        requestAnimationFrame(() => window.scrollTo({ top: y }));
      }
    }

    fetchProfiles(Boolean(cached));

    return () => {
      scrollCache.set(key, window.scrollY);
    };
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

    // selectedIds are profile ids (the checkboxes store profile.id).
    const res = await bulkDeletePeople({
      profile_ids: selectedIds,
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
          <span className="inline-flex items-center gap-1 text-[0.75rem] font-semibold bg-gold-soft text-gold border border-gold/80 px-2 py-1 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse" />
            <span>New</span>
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 text-[0.75rem] font-semibold bg-trust-soft text-trust border border-emerald-300/80 px-2 py-1 rounded-full">
            <CheckCircle2 className="w-3 h-3 text-trust" />
            <span>Approved</span>
          </span>
        );
      case 'needs_changes':
        return (
          <span className="inline-flex items-center gap-1 text-[0.75rem] font-semibold bg-blue-100 text-blue-900 border border-blue-300/80 px-2 py-1 rounded-full">
            <HelpCircle className="w-3 h-3 text-blue-700" />
            <span>Needs Changes</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 text-[0.75rem] font-semibold bg-sunken text-ink-soft border border-hairline-strong px-2 py-1 rounded-full">
            <XCircle className="w-3 h-3 text-sunken0" />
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
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
            Confidential Member Profiles
          </h1>
          <p className="text-xs sm:text-sm text-sunken0 mt-1">
            Evaluate, verify, and manage intentional matchmaking applications.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchProfiles()}
          disabled={isLoading}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-3 py-2 rounded-md border border-hairline bg-raised text-ink-soft hover:bg-sunken text-xs font-semibold shadow-raise transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Status Filter Tabs */}
      <div className="border-b border-hairline overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 min-w-max pb-2">
          {tabs.map((tab) => {
            const isSelected = currentStatusParam === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabChange(tab.key)}
                className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-brand text-white shadow-raise'
                    : 'text-ink-muted hover:text-ink hover:bg-sunken bg-raised border border-hairline'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[0.75rem] font-mono px-2 py-0.2 rounded-full ${
                    isSelected
                      ? 'bg-raised/20 text-white'
                      : tab.isNew && tab.count > 0
                      ? 'bg-gold-soft text-gold font-bold'
                      : 'bg-sunken text-ink-muted'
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
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-faint" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search profiles by full name…"
            className="w-full pl-8 pr-8 py-3 rounded-md border border-hairline bg-raised text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand"
          />
          {searchInput && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-faint hover:text-ink-soft"
            >
              Clear
            </button>
          )}
        </div>
        <button
          type="submit"
          className="px-4 py-3 rounded-md bg-ink hover:bg-ink text-white font-semibold text-xs transition-colors cursor-pointer"
        >
          Search
        </button>
      </form>

      {/* ERROR STATE */}
      {!isLoading && error && (
        <div className="bg-raised rounded-lg p-6 border border-brand-line shadow-raise text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-brand mx-auto" />
          <h3 className="font-display text-lg font-bold text-ink">
            Error Loading Profiles
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted max-w-md mx-auto">{error}</p>
          <button
            type="button"
            onClick={() => fetchProfiles()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-ink text-white font-semibold text-xs"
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
            <div key={i} className="bg-raised rounded-lg p-5 border border-hairline space-y-2">
              <div className="h-5 bg-hairline rounded w-1/4" />
              <div className="h-4 bg-sunken rounded w-1/2" />
            </div>
          ))}
        </div>
      )}

      {/* EMPTY STATE */}
      {!isLoading && !error && profiles.length === 0 && (
        <div className="bg-raised rounded-lg p-8 border border-hairline shadow-raise text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-sunken text-ink-faint mx-auto flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-display text-lg font-bold text-ink">
            No Profiles Found
          </h3>
          <p className="text-xs sm:text-sm text-sunken0 max-w-sm mx-auto">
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
              className="px-4 py-2 rounded-md bg-ink text-white text-xs font-semibold"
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
          <div className="hidden md:block bg-raised rounded-lg border border-hairline shadow-raise overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-sunken border-b border-hairline text-[0.75rem] font-semibold text-sunken0 uppercase tracking-wider">
                  <th className="py-4 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = isPartiallySelected;
                      }}
                      onChange={handleToggleSelectAll}
                      className="rounded border-hairline-strong text-brand focus:ring-brand cursor-pointer"
                      title="Select all on this page"
                    />
                  </th>
                  <th className="py-4 px-5">Member</th>
                  <th className="py-4 px-4">Gender & Age</th>
                  <th className="py-4 px-4">Residence</th>
                  <th className="py-4 px-4">Genotype</th>
                  <th className="py-4 px-4">Plan</th>
                  <th className="py-4 px-4">Badge</th>
                  <th className="py-4 px-4">Status</th>
                  <th className="py-4 px-4">Submitted</th>
                  <th className="py-4 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sunken text-xs text-ink-soft">
                {profiles.map((profile) => (
                  <tr
                    key={profile.id}
                    onClick={() => navigate(`/admin/profiles/${profile.id}`)}
                    className={`transition-colors cursor-pointer ${
                      selectedIds.includes(profile.id)
                        ? 'bg-brand-soft/60 hover:bg-brand-soft/80'
                        : 'hover:bg-gold-soft/40'
                    }`}
                  >
                    <td className="py-4 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(profile.id)}
                        onChange={(e) => handleToggleSelectRow(profile.id, e as unknown as React.MouseEvent)}
                        className="rounded border-hairline-strong text-brand focus:ring-brand cursor-pointer"
                      />
                    </td>
                    <td className="py-4 px-5 font-semibold text-ink">
                      <div className="flex items-center gap-2">
                        <span>{profile.full_name}</span>
                        {profile.photo_count > 0 && (
                          <span
                            className="inline-flex items-center gap-1 text-[0.75rem] text-sunken0 bg-sunken px-2 py-1 rounded font-mono"
                            title={`${profile.photo_count} photo(s)`}
                          >
                            <ImageIcon className="w-2.5 h-2.5 text-ink-faint" />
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
                    <td className="py-4 px-4 font-medium text-ink">
                      {profile.plan_name}
                    </td>
                    <td className="py-4 px-4">
                      {(() => {
                        const b = badgeMap[profile.id];
                        if (!b) return <span className="text-sunken0">—</span>;
                        if (b.hidden_by_admin) {
                          return (
                            <div className="flex items-center gap-2">
                              <span className="text-[0.75rem] text-sunken0">Removed by admin</span>
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!supabaseAdmin || !b.user_id) return;
                                  await supabaseAdmin.rpc('admin_set_member_badge', { p_user_id: b.user_id, p_hidden: false });
                                  fetchProfiles();
                                }}
                                className="text-[0.75rem] text-brand font-semibold"
                              >
                                Restore
                              </button>
                            </div>
                          );
                        }
                        if (b.has_badge) {
                          const ends = b.ends_at ? new Date(b.ends_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'no end';
                          return (
                            <div className="flex items-center gap-2">
                              <BadgeCheck
                                size={13}
                                color={b.badge_color || '#3B82F6'}
                                checkColor={b.badge_check_color || '#FFFFFF'}
                              />
                              <span className="text-[0.75rem] text-trust font-semibold">
                                {b.badge_name || 'Badge'} · Active until {ends}
                              </span>
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!supabaseAdmin || !b.user_id) return;
                                  await supabaseAdmin.rpc('admin_set_member_badge', { p_user_id: b.user_id, p_hidden: true });
                                  fetchProfiles();
                                }}
                                className="text-[0.75rem] text-brand font-semibold"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!supabaseAdmin || !b.user_id) return;
                                  const current = b.ends_at ? new Date(b.ends_at).toISOString().slice(0, 10) : '';
                                  const val = window.prompt('New plan end date (YYYY-MM-DD). Leave blank to clear override.', current);
                                  if (val === null) return;
                                  if (val.trim() === '') {
                                    await supabaseAdmin.rpc('admin_set_member_plan_end', { p_user_id: b.user_id, p_clear: true });
                                  } else {
                                    await supabaseAdmin.rpc('admin_set_member_plan_end', { p_user_id: b.user_id, p_ends_at: new Date(val).toISOString(), p_clear: false });
                                  }
                                  fetchProfiles();
                                }}
                                className="text-[0.75rem] text-ink-muted font-semibold"
                              >
                                Edit end
                              </button>
                            </div>
                          );
                        }
                        return <span className="text-[0.75rem] text-sunken0">None</span>;
                      })()}
                    </td>
                    <td className="py-4 px-4">{getStatusBadge(profile.status)}</td>
                    <td className="py-4 px-4 text-sunken0 font-mono text-[0.75rem]">
                      {formatLagosDateTime(profile.submitted_at)}
                    </td>
                    <td className="py-4 px-4 text-right">
                      <Link
                        to={`/admin/profiles/${profile.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-semibold text-brand hover:text-brand-deep"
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
                className={`bg-raised rounded-lg p-4 border transition-all cursor-pointer shadow-raise active:scale-[0.99] ${
                  selectedIds.includes(profile.id)
                    ? 'border-brand-line bg-brand-soft/40 ring-1 ring-brand-line'
                    : profile.status === 'submitted'
                    ? 'border-gold ring-1 ring-gold-soft/30'
                    : 'border-hairline'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <div onClick={(e) => e.stopPropagation()} className="pt-1">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(profile.id)}
                        onChange={(e) => handleToggleSelectRow(profile.id, e as unknown as React.MouseEvent)}
                        className="rounded border-hairline-strong text-brand focus:ring-brand cursor-pointer"
                      />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-bold text-base text-ink truncate">
                        {profile.full_name}
                      </h3>
                      <p className="text-xs text-sunken0 capitalize">
                        {profile.gender}, {profile.age} yrs · {profile.state_of_residence}
                      </p>
                    </div>
                  </div>
                  <div>{getStatusBadge(profile.status)}</div>
                </div>

                <div className="grid grid-cols-2 gap-2 py-2 border-y border-sunken text-xs">
                  <div>
                    <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                      Genotype
                    </span>
                    <span className="font-mono font-medium text-ink-soft">
                      {profile.genotype}
                    </span>
                  </div>
                  <div>
                    <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                      Membership Plan
                    </span>
                    <span className="font-medium text-ink-soft">
                      {profile.plan_name}
                    </span>
                  </div>
                  <div>
                    <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                      Badge
                    </span>
                    <span className="font-medium text-ink-soft">
                      {badgeMap[profile.id]?.has_badge
                        ? `${badgeMap[profile.id].badge_name || 'Badge'} · Active until ${badgeMap[profile.id].ends_at ? new Date(badgeMap[profile.id].ends_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'no end'}`
                        : badgeMap[profile.id]?.hidden_by_admin
                        ? 'Removed by admin'
                        : 'None'}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-[0.75rem] text-sunken0">
                  <div className="flex items-center gap-1">
                    <ImageIcon className="w-3 h-3 text-ink-faint" />
                    <span>{profile.photo_count} photo(s)</span>
                  </div>
                  <span className="font-semibold text-brand flex items-center gap-1">
                    <span>Review details</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="bg-raised rounded-lg p-4 border border-hairline shadow-raise flex items-center justify-between gap-4">
              <button
                type="button"
                disabled={currentPageParam <= 1}
                onClick={() => handlePageChange(currentPageParam - 1)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-hairline text-xs font-semibold text-ink-soft hover:bg-sunken disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <span className="text-xs text-ink-muted font-mono">
                Page {currentPageParam} of {totalPages} ({totalCount} total)
              </span>

              <button
                type="button"
                disabled={currentPageParam >= totalPages}
                onClick={() => handlePageChange(currentPageParam + 1)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-hairline text-xs font-semibold text-ink-soft hover:bg-sunken disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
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
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-ink text-white px-5 py-3 rounded-lg shadow-2xl flex items-center gap-4 border border-ink-soft">
          <span className="text-xs font-semibold">
            {selectedIds.length} person{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <button
            type="button"
            onClick={handleDeselectAll}
            className="text-xs text-hairline-strong hover:text-white underline cursor-pointer"
          >
            Deselect all
          </button>
          <button
            type="button"
            onClick={handleOpenBulkDelete}
            className="py-2 px-4 rounded-md bg-brand hover:bg-brand text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-raise"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected</span>
          </button>
        </div>
      )}

      {/* Bulk Delete Modal */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-raised rounded-lg p-6 sm:p-6 max-w-md w-full border border-hairline shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-brand-soft text-brand mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-xl font-bold text-ink">
                Delete {selectedIds.length} Person{selectedIds.length > 1 ? 's' : ''} Completely?
              </h3>
              <p className="text-xs text-ink-muted leading-relaxed">
                This will permanently delete the selected member records, including leads, submitted profiles, storage photos, payments, and introduction history.
              </p>
            </div>

            {/* Selected names preview */}
            <div className="p-3 rounded-md bg-sunken border border-hairline text-xs space-y-1">
              <span className="text-[0.75rem] font-semibold text-sunken0 uppercase tracking-wider block">
                Selected candidates:
              </span>
              <p className="text-ink-soft font-medium leading-relaxed">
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
            <label className="flex items-start gap-3 p-3 rounded-md bg-gold-soft/70 border border-gold-line text-xs text-gold cursor-pointer">
              <input
                type="checkbox"
                checked={bulkIncludePaid}
                onChange={(e) => setBulkIncludePaid(e.target.checked)}
                className="mt-1 rounded border-gold text-brand focus:ring-brand"
              />
              <span className="leading-relaxed">
                <strong>Also delete people with paid payments.</strong> If left unchecked, members with paid payments will be skipped safely.
              </span>
            </label>

            {bulkDeleteError && (
              <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs">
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
                className="flex-1 py-3 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                disabled={isBulkDeleting}
                className="flex-1 py-3 rounded-md bg-brand hover:bg-brand-deep disabled:bg-hairline disabled:text-ink-faint text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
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
        <div className="fixed top-20 right-6 z-50 bg-ink text-white px-5 py-3 rounded-md shadow-lift text-xs font-semibold flex items-center gap-2 border border-ink-soft">
          <CheckCircle2 className="w-4 h-4 text-trust shrink-0" />
          <span>{bulkDeleteSummary}</span>
        </div>
      )}
    </div>
  );
};

export default AdminProfilesPage;
