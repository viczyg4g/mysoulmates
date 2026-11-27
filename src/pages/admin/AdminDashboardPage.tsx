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
  Heart,
  MessageCircle,
  Sparkles
} from 'lucide-react';
import { getAdminOverview } from '../../services/adminService';
import { getMemberInterestCounts, type InterestCounts } from '../../services/adminInterests';
import { formatNaira } from '../../utils/format';
import { AdminOverview, AdminUser } from '../../types/admin';

interface AdminDashboardPageProps {
  admin: AdminUser;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({ admin }) => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [interests, setInterests] = useState<InterestCounts | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = async () => {
    setIsLoading(true);
    setError(null);
    const [res, interestRes] = await Promise.all([
      getAdminOverview(),
      getMemberInterestCounts(),
    ]);
    if (res.error) {
      setError(res.error);
    } else {
      setOverview(res.data);
    }
    if (interestRes.data) setInterests(interestRes.data);
    setIsLoading(false);
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  return (
    <div className="space-y-8">
      {/* Top Banner / Welcome */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-raised rounded-lg p-6 sm:p-7 border border-hairline shadow-raise">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-brand uppercase tracking-widest font-mono">
            Admin Console
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink">
            Welcome back, {admin.display_name}
          </h1>
          <p className="text-xs sm:text-sm text-sunken0">
            Current system metrics, lead follow-up pipeline, and verified conversions.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={fetchOverview}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh statistics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <Link
            to="/admin/leads?tab=unpaid"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold shadow-raise transition-all"
          >
            <span>Follow Up Leads</span>
            <ArrowRight className="w-3.5 h-3.5 text-gold-soft" />
          </Link>
        </div>
      </div>

      {/* ERROR STATE */}
      {!isLoading && error && (
        <div className="bg-raised rounded-lg p-6 border border-brand-line shadow-raise text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-brand-soft text-brand mx-auto flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-lg font-bold text-ink">
            Failed to Load Statistics
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted max-w-md mx-auto">
            {error}
          </p>
          <button
            type="button"
            onClick={fetchOverview}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-ink text-white font-semibold text-xs cursor-pointer"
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
              <div key={i} className="bg-raised rounded-lg p-6 border border-hairline space-y-3">
                <div className="h-4 bg-hairline rounded w-1/2" />
                <div className="h-8 bg-hairline-strong rounded w-3/4" />
                <div className="h-3 bg-sunken rounded w-full" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="bg-raised rounded-lg p-5 border border-hairline space-y-3">
                <div className="h-4 bg-hairline rounded w-1/2" />
                <div className="h-7 bg-hairline-strong rounded w-3/4" />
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
            <h2 className="text-xs font-semibold text-sunken0 uppercase tracking-wider font-mono">
              Action Priority & Conversions
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card A: Unpaid Leads (7 Days) */}
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-brand uppercase tracking-wider">
                      Unpaid Leads (7d)
                    </span>
                    <div className="w-8 h-8 rounded-md bg-brand-soft text-brand flex items-center justify-center">
                      <UserX className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-ink">
                      {overview.unpaid_leads_7d.toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Finished quiz but haven't selected a plan
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/leads?tab=unpaid"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-brand-deep group"
                  >
                    <span>View unpaid leads</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              {/* Card B: Paid but Profile Pending */}
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gold uppercase tracking-wider">
                      Paid · Profile Pending
                    </span>
                    <div className="w-8 h-8 rounded-md bg-gold-soft text-gold flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-gold">
                      {overview.paid_pending_profile.toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Paid members yet to submit confidential profile
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/leads?tab=paid_pending_profile"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold hover:text-gold group"
                  >
                    <span>Send profile reminder</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              {/* Card C: 30-Day Funnel Conversion */}
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-trust uppercase tracking-wider">
                      30-Day Conversion
                    </span>
                    <div className="w-8 h-8 rounded-md bg-trust-soft text-trust flex items-center justify-center">
                      <Percent className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-emerald-950">
                      {overview.conversion_30d}%
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Leads converted to paid members in 30 days
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/campaigns"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-trust hover:text-emerald-950 group"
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
            <h2 className="text-xs font-semibold text-sunken0 uppercase tracking-wider font-mono">
              Matchmaking Desk & Safety Queue
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card 0: Mutual matches ready (Stage 8C) */}
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-brand uppercase tracking-wider">
                      Mutual matches ready
                    </span>
                    <div className="w-8 h-8 rounded-md bg-brand-soft text-brand flex items-center justify-center">
                      <Sparkles className="w-4 h-4 text-brand" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-ink">
                      {(overview.mutual_ready ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Both members answered interested; ready for contact release
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/matches"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-brand-deep group"
                  >
                    <span>Open mutual matches</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
              {/* Card 1: Interested responses waiting */}
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-brand uppercase tracking-wider">
                      Interested responses waiting
                    </span>
                    <div className="w-8 h-8 rounded-md bg-brand-soft text-brand flex items-center justify-center">
                      <HeartHandshake className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-ink">
                      {(overview.responses_pending ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Members interested in an introduced candidate
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/responses"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-brand-deep group"
                  >
                    <span>View interested responses</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              {/* Card 2: Open reports */}
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gold uppercase tracking-wider">
                      Open reports
                    </span>
                    <div className="w-8 h-8 rounded-md bg-gold-soft text-gold flex items-center justify-center">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-gold">
                      {(overview.reports_open ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Candidate introductions flagged for safety or policy review
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/responses?tab=reports"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold hover:text-gold group"
                  >
                    <span>Review open reports</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* MEMBER INTERESTS: who showed interest, who has replied */}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold text-sunken0 uppercase tracking-wider font-mono">
              Member interests
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gold uppercase tracking-wider">
                      Awaiting reply
                    </span>
                    <div className="w-8 h-8 rounded-md bg-gold-soft text-gold flex items-center justify-center">
                      <Heart className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-gold">
                      {(interests?.awaiting ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Interests sent that the other member has not answered yet
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/interests"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold hover:text-gold group"
                  >
                    <span>See who is waiting</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-trust uppercase tracking-wider">
                      Interest returned
                    </span>
                    <div className="w-8 h-8 rounded-md bg-trust-soft text-trust flex items-center justify-center">
                      <HeartHandshake className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-emerald-950">
                      {(interests?.accepted ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Both members said yes and can now talk on WhatsApp
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/interests"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-trust hover:text-emerald-950 group"
                  >
                    <span>Open interest log</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>

              <div className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise flex flex-col justify-between hover:border-hairline-strong transition-all">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                      Not interested
                    </span>
                    <div className="w-8 h-8 rounded-md bg-sunken text-ink-soft flex items-center justify-center">
                      <XCircle className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="font-serif text-3xl font-bold text-ink">
                      {(interests?.declined ?? 0).toLocaleString()}
                    </div>
                    <p className="text-xs text-sunken0 mt-1">
                      Declined, plus {(interests?.expired ?? 0).toLocaleString()} expired with no reply
                    </p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-sunken">
                  <Link
                    to="/admin/interests"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink group"
                  >
                    <span className="flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5" />
                      Follow up on WhatsApp
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* OVERVIEW METRICS: Revenue & Totals */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Total Leads */}
            <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sunken0 uppercase tracking-wider">
                  Total Leads
                </span>
                <div className="w-8 h-8 rounded-md bg-sunken text-ink-soft flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-ink">
                  {overview.leads_total.toLocaleString()}
                </div>
                <p className="text-[11px] text-sunken0 mt-0.5">
                  All-time registered quiz leads
                </p>
              </div>
            </div>

            {/* Card 2: Paid Members */}
            <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sunken0 uppercase tracking-wider">
                  Paid Members
                </span>
                <div className="w-8 h-8 rounded-md bg-trust-soft text-trust flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-trust">
                  {overview.leads_paid.toLocaleString()}
                </div>
                <p className="text-[11px] text-sunken0 mt-0.5">
                  Verified payment status
                </p>
              </div>
            </div>

            {/* Card 3: Revenue (Naira) */}
            <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sunken0 uppercase tracking-wider">
                  Total Revenue
                </span>
                <div className="w-8 h-8 rounded-md bg-gold-soft text-gold flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-ink truncate">
                  {formatNaira(overview.revenue_ngn)}
                </div>
                <p className="text-[11px] text-sunken0 mt-0.5">
                  {overview.payments_paid} confirmed transactions
                </p>
              </div>
            </div>

            {/* Card 4: New Profiles Waiting */}
            <div className="bg-raised rounded-lg p-5 border border-brand/20 bg-brand-soft/10 shadow-raise flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-brand-deep uppercase tracking-wider">
                  Profiles to Review
                </span>
                <div className="w-8 h-8 rounded-md bg-brand text-gold-soft flex items-center justify-center">
                  <FileCheck2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3">
                <div className="font-serif text-2xl sm:text-3xl font-bold text-brand-deep">
                  {overview.profiles_by_status.submitted}
                </div>
                <p className="text-[11px] text-brand font-medium mt-0.5">
                  Pending desk evaluation
                </p>
              </div>
            </div>
          </div>

          {/* LOWER SECTION: Two Detailed Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Last 7 Days Activity */}
            <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-4">
              <div className="flex items-center justify-between border-b border-sunken pb-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-sunken0" />
                  <h2 className="font-serif text-lg font-bold text-ink">
                    Last 7 Days Velocity
                  </h2>
                </div>
                <span className="text-[11px] text-ink-faint font-mono">Rolling window</span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1">
                <div className="p-4 rounded-md bg-sunken border border-sunken space-y-1">
                  <span className="text-[11px] font-semibold text-sunken0 uppercase tracking-wider">
                    New Leads
                  </span>
                  <p className="font-serif text-2xl font-bold text-ink">
                    {overview.last_7_days.new_leads}
                  </p>
                  <p className="text-[10px] text-ink-faint">Captured quiz leads</p>
                </div>

                <div className="p-4 rounded-md bg-trust-soft/60 border border-trust-soft space-y-1">
                  <span className="text-[11px] font-semibold text-trust uppercase tracking-wider">
                    New Paid
                  </span>
                  <p className="font-serif text-2xl font-bold text-emerald-950">
                    {overview.last_7_days.new_paid}
                  </p>
                  <p className="text-[10px] text-trust">Confirmed transactions</p>
                </div>

                <div className="p-4 rounded-md bg-gold-soft/60 border border-gold-soft space-y-1">
                  <span className="text-[11px] font-semibold text-gold uppercase tracking-wider">
                    New Profiles
                  </span>
                  <p className="font-serif text-2xl font-bold text-gold">
                    {overview.last_7_days.new_profiles}
                  </p>
                  <p className="text-[10px] text-gold">Forms submitted</p>
                </div>
              </div>
            </div>

            {/* Profile Status Breakdown */}
            <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-4">
              <div className="flex items-center justify-between border-b border-sunken pb-3">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-sunken0" />
                  <h2 className="font-serif text-lg font-bold text-ink">
                    Profile Review Pipeline
                  </h2>
                </div>
                <Link
                  to="/admin/profiles"
                  className="text-xs font-semibold text-brand hover:text-brand-deep flex items-center gap-1"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {/* Submitted */}
                <Link
                  to="/admin/profiles?status=submitted"
                  className="p-3.5 rounded-md bg-gold-soft/70 border border-gold-line/80 hover:border-gold transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-gold">
                      Submitted
                    </span>
                    <Clock className="w-3.5 h-3.5 text-gold" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-gold mt-1">
                    {overview.profiles_by_status.submitted}
                  </p>
                  <span className="text-[10px] text-gold font-medium group-hover:underline">
                    Needs review →
                  </span>
                </Link>

                {/* Approved */}
                <Link
                  to="/admin/profiles?status=approved"
                  className="p-3.5 rounded-md bg-trust-soft/70 border border-trust-soft/80 hover:border-emerald-300 transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-trust">
                      Approved
                    </span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-trust" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-emerald-950 mt-1">
                    {overview.profiles_by_status.approved}
                  </p>
                  <span className="text-[10px] text-trust font-medium group-hover:underline">
                    In pool →
                  </span>
                </Link>

                {/* Needs Changes */}
                <Link
                  to="/admin/profiles?status=needs_changes"
                  className="p-3.5 rounded-md bg-blue-50/70 border border-blue-200/80 hover:border-blue-300 transition-all text-left group"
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
                  className="p-3.5 rounded-md bg-sunken border border-hairline hover:border-hairline-strong transition-all text-left group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                      Rejected
                    </span>
                    <XCircle className="w-3.5 h-3.5 text-sunken0" />
                  </div>
                  <p className="font-serif text-2xl font-bold text-ink mt-1">
                    {overview.profiles_by_status.rejected}
                  </p>
                  <span className="text-[10px] text-ink-muted font-medium group-hover:underline">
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
