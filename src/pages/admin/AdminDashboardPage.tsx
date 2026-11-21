import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  CreditCard,
  TrendingUp,
  AlertTriangle,
  FileCheck2,
  Clock,
  ArrowRight,
  RefreshCw,
  AlertCircle,
  Calendar,
  CheckCircle2,
  XCircle,
  HelpCircle,
  UserX,
  UserCheck,
  Percent,
  BarChart3,
  HeartHandshake,
  Sparkles
} from 'lucide-react';
import { getAdminOverview } from '../../services/adminService';
import { formatNaira } from '../../utils/format';
import { AdminOverview, AdminUser } from '../../types/admin';

interface AdminDashboardPageProps {
  admin: AdminUser;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({ admin }) => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = async () => {
    setIsLoading(true);
    setError(null);
    const res = await getAdminOverview();
    if (res.error) {
      setError(res.error);
    } else {
      setOverview(res.data);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  return (
    <div className="space-y-8">
      {/* Top Banner / Welcome */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 sm:p-7 border border-stone-200 shadow-sm">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
            Admin Console
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
            Welcome back, {admin.display_name}
          </h1>
          <p className="text-xs sm:text-sm text-stone-500">
            Current system metrics, lead follow-up pipeline, and verified conversions.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={fetchOverview}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh statistics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <Link
            to="/admin/leads?tab=unpaid"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold shadow-sm transition-all"
          >
            <span>Follow Up Leads</span>
            <ArrowRight className="w-3.5 h-3.5 text-amber-300" />
          </Link>
        </div>
      </div>

      {/* ERROR STATE */}
      {!isLoading && error && (
        <div className="bg-white rounded-2xl p-6 border border-rose-200 shadow-sm text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            Failed to Load Statistics
          </h3>
          <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
            {error}
          </p>
          <button
            type="button"
            onClick={fetchOverview}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* LOADING SKELETON */}
      {isLoading && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-white rounded-2xl p-6 border border-stone-200 space-y-3">
                <div className="h-4 bg-stone-200 rounded w-1/2" />
                <div className="h-8 bg-stone-300 rounded w-3/4" />
                <div className="h-3 bg-stone-100 rounded w-full" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="bg-white rounded-2xl p-5 border border-stone-200 space-y-3">
                <div className="h-4 bg-stone-200 rounded w-1/2" />
                <div className="h-7 bg-stone-300 rounded w-3/4" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STATS CONTENT */}
      {!isLoading && overview && (
        <>
          {/* STAGE 6B ACTION CARDS: Lead Follow-up & Conversion Pipeline */}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold text-stone-500 uppercase tracking-wider font-mono">
              Action Priority & Conversions
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card A: Unpaid Leads (7 Days) */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm flex flex-col justify-between hover:border-stone-300 transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-rose-900 uppercase tracking-wider">
                      Unpaid Leads (7d)
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-800 flex items-center justify-center">
                      <UserX className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-stone-950">
                      {overview.unpaid_leads_7d.toLocaleString()}
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      Finished quiz but haven't selected a plan
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-stone-100">
                  <Link
                    to="/admin/leads?tab=unpaid"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-900 hover:text-rose-950 group"
                  >
                    <span>View unpaid leads</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              {/* Card B: Paid but Profile Pending */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm flex flex-col justify-between hover:border-stone-300 transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-900 uppercase tracking-wider">
                      Paid · Profile Pending
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-amber-950">
                      {overview.paid_pending_profile.toLocaleString()}
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      Paid members yet to submit confidential profile
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-stone-100">
                  <Link
                    to="/admin/leads?tab=paid_pending_profile"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:text-amber-950 group"
                  >
                    <span>Send profile reminder</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              {/* Card C: 30-Day Funnel Conversion */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm flex flex-col justify-between hover:border-stone-300 transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-900 uppercase tracking-wider">
                      30-Day Conversion
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-800 flex items-center justify-center">
                      <Percent className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-emerald-950">
                      {overview.conversion_30d}%
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      Leads converted to paid members in 30 days
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-stone-100">
                  <Link
                    to="/admin/campaigns"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900 hover:text-emerald-950 group"
                  >
                    <span>View campaign analytics</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* STAGE 8B & 8C: Matchmaking Desk & Safety Queue */}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold text-stone-500 uppercase tracking-wider font-mono">
              Matchmaking Desk & Safety Queue
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card 0: Mutual matches ready (Stage 8C) */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm flex flex-col justify-between hover:border-stone-300 transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-rose-900 uppercase tracking-wider">
                      Mutual matches ready
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-800 flex items-center justify-center">
                      <Sparkles className="w-4 h-4 text-rose-900" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-stone-950">
                      {(overview.mutual_ready ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      Both members answered interested; ready for contact release
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-stone-100">
                  <Link
                    to="/admin/matches"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-900 hover:text-rose-950 group"
                  >
                    <span>Open mutual matches</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
              {/* Card 1: Interested responses waiting */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm flex flex-col justify-between hover:border-stone-300 transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-rose-900 uppercase tracking-wider">
                      Interested responses waiting
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-800 flex items-center justify-center">
                      <HeartHandshake className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-stone-950">
                      {(overview.responses_pending ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      Members interested in an introduced candidate
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-stone-100">
                  <Link
                    to="/admin/responses"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-900 hover:text-rose-950 group"
                  >
                    <span>View interested responses</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              {/* Card 2: Open reports */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm flex flex-col justify-between hover:border-stone-300 transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-900 uppercase tracking-wider">
                      Open reports
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-amber-950">
                      {(overview.reports_open ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      Candidate introductions flagged for safety or policy review
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-stone-100">
                  <Link
                    to="/admin/responses?tab=reports"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:text-amber-950 group"
                  >
                    <span>Review open reports</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* OVERVIEW METRICS: Revenue & Totals */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Total Leads */}
            <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  Total Leads
                </span>
                <div className="w-8 h-8 rounded-lg bg-stone-100 text-stone-700 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
                  {overview.leads_total.toLocaleString()}
                </div>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  All-time registered quiz leads
                </p>
              </div>
            </div>

            {/* Card 2: Paid Members */}
            <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  Paid Members
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-800 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-emerald-900">
                  {overview.leads_paid.toLocaleString()}
                </div>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  Verified payment status
                </p>
              </div>
            </div>

            {/* Card 3: Revenue (Naira) */}
            <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                  Total Revenue
                </span>
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-stone-950 truncate">
                  {formatNaira(overview.revenue_ngn)}
                </div>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  {overview.payments_paid} confirmed transactions
                </p>
              </div>
            </div>

            {/* Card 4: New Profiles Waiting */}
            <div className="bg-white rounded-2xl p-5 border border-rose-900/20 bg-rose-50/10 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-rose-950 uppercase tracking-wider">
                  Profiles to Review
                </span>
                <div className="w-8 h-8 rounded-lg bg-rose-900 text-amber-300 flex items-center justify-center">
                  <FileCheck2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-rose-950">
                  {overview.profiles_by_status.submitted}
                </div>
                <p className="text-[11px] text-rose-800 font-medium mt-0.5">
                  Pending desk evaluation
                </p>
              </div>
            </div>
          </div>

          {/* LOWER SECTION: Two Detailed Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Last 7 Days Activity */}
            <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-stone-500" />
                  <h2 className="font-serif text-lg font-bold text-stone-900">
                    Last 7 Days Velocity
                  </h2>
                </div>
                <span className="text-[11px] text-stone-400 font-mono">Rolling window</span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1">
                <div className="p-4 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
                  <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    New Leads
                  </span>
                  <p className="font-serif text-2xl font-bold text-stone-900">
                    {overview.last_7_days.new_leads}
                  </p>
                  <p className="text-[10px] text-stone-400">Captured quiz leads</p>
                </div>

                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-1">
                  <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">
                    New Paid
                  </span>
                  <p className="font-serif text-2xl font-bold text-emerald-950">
                    {overview.last_7_days.new_paid}
                  </p>
                  <p className="text-[10px] text-emerald-700">Confirmed transactions</p>
                </div>

                <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-100 space-y-1">
                  <span className="text-[11px] font-semibold text-amber-800 uppercase tracking-wider">
                    New Profiles
                  </span>
                  <p className="font-serif text-2xl font-bold text-amber-950">
                    {overview.last_7_days.new_profiles}
                  </p>
                  <p className="text-[10px] text-amber-700">Forms submitted</p>
                </div>
              </div>
            </div>

            {/* Profile Status Breakdown */}
            <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-stone-500" />
                  <h2 className="font-serif text-lg font-bold text-stone-900">
                    Profile Review Pipeline
                  </h2>
                </div>
                <Link
                  to="/admin/profiles"
                  className="text-xs font-semibold text-rose-900 hover:text-rose-950 flex items-center gap-1"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {/* Submitted */}
                <Link
                  to="/admin/profiles?status=submitted"
                  className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 hover:border-amber-300 transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900">
                      Submitted
                    </span>
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-amber-950 mt-1">
                    {overview.profiles_by_status.submitted}
                  </p>
                  <span className="text-[10px] text-amber-800 font-medium group-hover:underline">
                    Needs review →
                  </span>
                </Link>

                {/* Approved */}
                <Link
                  to="/admin/profiles?status=approved"
                  className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 hover:border-emerald-300 transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-900">
                      Approved
                    </span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-emerald-950 mt-1">
                    {overview.profiles_by_status.approved}
                  </p>
                  <span className="text-[10px] text-emerald-800 font-medium group-hover:underline">
                    In pool →
                  </span>
                </Link>

                {/* Needs Changes */}
                <Link
                  to="/admin/profiles?status=needs_changes"
                  className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 hover:border-blue-300 transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-900">
                      Changes
                    </span>
                    <HelpCircle className="w-3.5 h-3.5 text-blue-700" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-blue-950 mt-1">
                    {overview.profiles_by_status.needs_changes}
                  </p>
                  <span className="text-[10px] text-blue-800 font-medium group-hover:underline">
                    Follow up →
                  </span>
                </Link>

                {/* Rejected */}
                <Link
                  to="/admin/profiles?status=rejected"
                  className="p-3.5 rounded-xl bg-stone-100 border border-stone-200 hover:border-stone-300 transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-700">
                      Rejected
                    </span>
                    <XCircle className="w-3.5 h-3.5 text-stone-500" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-stone-900 mt-1">
                    {overview.profiles_by_status.rejected}
                  </p>
                  <span className="text-[10px] text-stone-600 font-medium group-hover:underline">
                    Archived →
                  </span>
                </Link>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AdminDashboardPage;
