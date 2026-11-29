import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  HeartHandshake,
  Flag,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ExternalLink,
  Sparkles,
  RotateCcw,
  UserCheck,
  ShieldAlert
} from 'lucide-react';
import {
  listAdminResponses,
  markAdminResponse,
  listAdminReports,
  resolveAdminReport,
  introduceMember,
  getMemberIntroductions
} from '../../services/adminService';
import { formatLagosDateTime } from '../../utils/format';
import {
  AdminResponseItem,
  AdminReportItem,
  MemberEntitlement
} from '../../types/admin';

const REASON_LABELS: Record<string, string> = {
  fake_profile: 'Fake profile',
  inappropriate: 'Inappropriate behavior',
  already_married: 'Says they are married',
  asked_for_money: 'Asked for money',
  other: 'Other',
};

export const AdminResponsesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = searchParams.get('tab') === 'reports' ? 'reports' : 'interested';

  // Interested Tab state
  const [responseFilter, setResponseFilter] = useState<'pending' | 'all'>('pending');
  const [responsePage, setResponsePage] = useState(1);
  const [responses, setResponses] = useState<AdminResponseItem[]>([]);
  const [responseCounts, setResponseCounts] = useState({ pending: 0, all: 0 });
  const [isResponsesLoading, setIsResponsesLoading] = useState(true);
  const [responseError, setResponseError] = useState<string | null>(null);

  // Reports Tab state
  const [reportFilter, setReportFilter] = useState<'open' | 'all'>('open');
  const [reportPage, setReportPage] = useState(1);
  const [reports, setReports] = useState<AdminReportItem[]>([]);
  const [reportCounts, setReportCounts] = useState({ open: 0, all: 0 });
  const [isReportsLoading, setIsReportsLoading] = useState(true);
  const [reportError, setReportError] = useState<string | null>(null);

  // Introduce confirmation modal state
  const [introduceTarget, setIntroduceTarget] = useState<AdminResponseItem | null>(null);
  const [candidateEntitlement, setCandidateEntitlement] = useState<MemberEntitlement | null>(null);
  const [isCandidateEntitlementLoading, setIsCandidateEntitlementLoading] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [isIntroducing, setIsIntroducing] = useState(false);
  const [introduceError, setIntroduceError] = useState<string | null>(null);

  // Toast / feedback message
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fetchResponses = async () => {
    setIsResponsesLoading(true);
    setResponseError(null);
    const res = await listAdminResponses({
      status: responseFilter,
      page: responsePage,
      page_size: 20,
    });

    if (res.error) {
      setResponseError(res.error);
    } else if (res.data) {
      setResponses(res.data.rows);
      setResponseCounts(res.data.counts);
    }
    setIsResponsesLoading(false);
  };

  const fetchReports = async () => {
    setIsReportsLoading(true);
    setReportError(null);
    const res = await listAdminReports({
      status: reportFilter,
      page: reportPage,
      page_size: 20,
    });

    if (res.error) {
      setReportError(res.error);
    } else if (res.data) {
      setReports(res.data.rows);
      setReportCounts(res.data.counts);
    }
    setIsReportsLoading(false);
  };

  useEffect(() => {
    if (currentTab === 'interested') {
      fetchResponses();
    } else {
      fetchReports();
    }
  }, [currentTab, responseFilter, responsePage, reportFilter, reportPage]);

  const handleTabChange = (tab: 'interested' | 'reports') => {
    setSearchParams({ tab });
  };

  // Open Introduce Confirmation Modal
  const openIntroduceModal = async (item: AdminResponseItem) => {
    setIntroduceTarget(item);
    setIntroduceError(null);
    setAdminNote('');
    setCandidateEntitlement(null);
    setIsCandidateEntitlementLoading(true);

    // Fetch candidate entitlement to display remaining count
    const res = await getMemberIntroductions(item.candidate.id);
    if (res.data?.entitlement) {
      setCandidateEntitlement(res.data.entitlement);
    }
    setIsCandidateEntitlementLoading(false);
  };

  const handleExecuteIntroduce = async () => {
    if (!introduceTarget || isIntroducing) return;

    setIsIntroducing(true);
    setIntroduceError(null);

    // Prompt rule: member_profile_id = the candidate of the response, candidate_profile_id = the member who answered
    const res = await introduceMember({
      member_profile_id: introduceTarget.candidate.id,
      candidate_profile_id: introduceTarget.member.id,
      admin_note: adminNote.trim() || undefined,
    });

    if (res.error) {
      let msg = res.error;
      if (res.error === 'already_introduced') {
        msg = 'This member has already been introduced to this candidate.';
      } else if (res.error === 'limit_reached') {
        msg = 'Candidate has reached their plan limit of introductions.';
      } else if (res.error === 'weekly_cap_reached') {
        msg = 'Candidate has reached their weekly introduction cap (7-day window).';
      } else if (res.error === 'candidate_membership_expired') {
        msg = 'Member membership is no longer active or expired.';
      } else if (res.error === 'membership_expired') {
        msg = "Candidate's subscription plan has expired.";
      }
      setIntroduceError(msg);
      setIsIntroducing(false);
      return;
    }

    // On success, mark response as forwarded
    await markAdminResponse({
      introduction_id: introduceTarget.id,
      desk_status: 'forwarded',
    });

    setIsIntroducing(false);
    setIntroduceTarget(null);
    setToastMessage('Mutual introduction created and response marked as forwarded.');
    setTimeout(() => setToastMessage(null), 5000);
    fetchResponses();
  };

  const handleMarkDeskStatus = async (
    introId: string,
    status: 'forwarded' | 'dismissed' | 'pending'
  ) => {
    const res = await markAdminResponse({
      introduction_id: introId,
      desk_status: status,
    });

    if (res.error) {
      alert(res.error);
    } else {
      fetchResponses();
    }
  };

  const handleResolveReport = async (reportId: string) => {
    const res = await resolveAdminReport(reportId);
    if (res.error) {
      alert(res.error);
    } else {
      fetchReports();
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-ink text-white text-xs sm:text-sm px-5 py-3.5 rounded-md shadow-2xl border border-ink-soft flex items-center gap-3 animate-fade-in max-w-md">
          <CheckCircle2 className="w-5 h-5 text-trust shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-raised rounded-lg p-6 border border-hairline shadow-raise">
        <div>
          <span className="text-xs font-semibold text-brand uppercase tracking-widest font-mono">
            Matchmaking Operations
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink mt-1">
            Responses & Reports Queue
          </h1>
          <p className="text-xs sm:text-sm text-sunken0 mt-0.5">
            Follow up on member interest, coordinate mutual introductions, and review safety reports.
          </p>
        </div>

        <button
          type="button"
          onClick={currentTab === 'interested' ? fetchResponses : fetchReports}
          disabled={isResponsesLoading || isReportsLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold transition-colors cursor-pointer self-start sm:self-center disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${(isResponsesLoading || isReportsLoading) ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Primary Tab Navigation */}
      <div className="flex items-center gap-2 border-b border-hairline pb-2">
        <button
          type="button"
          onClick={() => handleTabChange('interested')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            currentTab === 'interested'
              ? 'bg-brand text-white shadow-raise'
              : 'bg-raised text-ink-muted hover:bg-sunken border border-hairline'
          }`}
        >
          <HeartHandshake className="w-4 h-4" />
          <span>Interested Responses</span>
          {responseCounts.pending > 0 && (
            <span className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full ${
              currentTab === 'interested' ? 'bg-gold text-ink' : 'bg-brand-soft text-brand'
            }`}>
              {responseCounts.pending}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('reports')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            currentTab === 'reports'
              ? 'bg-brand text-white shadow-raise'
              : 'bg-raised text-ink-muted hover:bg-sunken border border-hairline'
          }`}
        >
          <Flag className="w-4 h-4" />
          <span>Member Reports</span>
          {reportCounts.open > 0 && (
            <span className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full ${
              currentTab === 'reports' ? 'bg-gold text-ink' : 'bg-brand-soft text-brand'
            }`}>
              {reportCounts.open}
            </span>
          )}
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: INTERESTED RESPONSES */}
      {/* ========================================================================= */}
      {currentTab === 'interested' && (
        <div className="space-y-4">
          {/* Sub-filter: Pending vs All */}
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded-md bg-hairline/70 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setResponseFilter('pending');
                  setResponsePage(1);
                }}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer ${
                  responseFilter === 'pending'
                    ? 'bg-raised text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Pending ({responseCounts.pending})
              </button>
              <button
                type="button"
                onClick={() => {
                  setResponseFilter('all');
                  setResponsePage(1);
                }}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer ${
                  responseFilter === 'all'
                    ? 'bg-raised text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                All Responses ({responseCounts.all})
              </button>
            </div>
          </div>

          {/* Error State */}
          {responseError && (
            <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-brand text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-brand shrink-0" />
                <span>{responseError}</span>
              </div>
              <button
                type="button"
                onClick={fetchResponses}
                className="px-3 py-1 rounded-md bg-ink text-white text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {isResponsesLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="bg-raised rounded-lg p-6 border border-hairline animate-pulse space-y-3">
                  <div className="h-5 bg-hairline rounded w-1/3" />
                  <div className="h-4 bg-sunken rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : responses.length === 0 ? (
            <div className="bg-raised rounded-lg p-10 border border-hairline text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-trust mx-auto" />
              <h3 className="font-serif text-lg font-bold text-ink">
                No Responses in this Queue
              </h3>
              <p className="text-xs text-sunken0">
                {responseFilter === 'pending'
                  ? 'All interested responses have been acted upon.'
                  : 'No member responses recorded yet.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {responses.map((item) => (
                <div
                  key={item.id}
                  className={`bg-raised rounded-lg p-5 sm:p-6 border transition-all ${
                    item.desk_status === 'dismissed'
                      ? 'border-hairline opacity-60 bg-sunken/50'
                      : 'border-hairline shadow-raise'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    {/* Left: Summary & Details */}
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-serif text-lg font-bold text-ink">
                          <Link
                            to={`/admin/profiles/${item.member.id}`}
                            className="text-brand hover:underline"
                          >
                            {item.member.full_name}
                          </Link>{' '}
                          <span className="text-sunken0 font-sans text-sm font-normal">
                            ({item.member.age})
                          </span>{' '}
                          <span className="text-ink-faint font-sans text-sm font-normal">is interested in</span>{' '}
                          <Link
                            to={`/admin/profiles/${item.candidate.id}`}
                            className="text-brand hover:underline"
                          >
                            {item.candidate.full_name}
                          </Link>{' '}
                          <span className="text-sunken0 font-sans text-sm font-normal">
                            ({item.candidate.age})
                          </span>
                        </span>

                        {item.mutual && (
                          <span className="bg-trust-soft text-trust text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-trust" />
                            <span>Mutual interest</span>
                          </span>
                        )}

                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          item.desk_status === 'forwarded'
                            ? 'bg-blue-100 text-blue-800'
                            : item.desk_status === 'dismissed'
                            ? 'bg-hairline text-ink-muted'
                            : 'bg-gold-soft text-gold'
                        }`}>
                          Desk: {item.desk_status}
                        </span>
                      </div>

                      <div className="text-xs text-sunken0 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>Responded: {formatLagosDateTime(item.responded_at)}</span>
                        {item.reverse.exists && (
                          <span className="font-semibold text-ink-soft">
                            Reverse introduction exists: {item.reverse.status}
                          </span>
                        )}
                      </div>

                      {item.admin_note && (
                        <div className="p-2.5 rounded-md bg-sunken border border-hairline text-xs text-ink-soft leading-relaxed max-w-2xl">
                          <span className="font-semibold text-sunken0 block text-[10px] uppercase">
                            Original Matchmaker Note:
                          </span>
                          {item.admin_note}
                        </div>
                      )}
                    </div>

                    {/* Right: Actions */}
                    <div className="flex flex-wrap items-center gap-2 sm:self-center shrink-0">
                      {item.desk_status === 'dismissed' ? (
                        <button
                          type="button"
                          onClick={() => handleMarkDeskStatus(item.id, 'pending')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-hairline bg-raised hover:bg-sunken text-ink-soft text-xs font-semibold cursor-pointer shadow-2xs"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Undo Dismiss</span>
                        </button>
                      ) : (
                        <>
                          {item.mutual ? (
                            <Link
                              to="/admin/matches"
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold shadow-xs bg-trust hover:bg-trust text-white transition-colors cursor-pointer"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-gold-soft" />
                              <span>Open mutual match</span>
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled={item.reverse.exists}
                              onClick={() => openIntroduceModal(item)}
                              title={
                                item.reverse.exists
                                  ? `Reverse introduction already exists (${item.reverse.status})`
                                  : undefined
                              }
                              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold shadow-xs transition-colors cursor-pointer ${
                                item.reverse.exists
                                  ? 'bg-sunken text-ink-faint border border-hairline cursor-not-allowed'
                                  : 'bg-brand hover:bg-brand-deep text-white'
                              }`}
                            >
                              <UserCheck className="w-3.5 h-3.5 text-gold-soft" />
                              <span>Show {item.member.full_name}&apos;s profile to {item.candidate.full_name}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleMarkDeskStatus(item.id, 'dismissed')}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-hairline bg-raised hover:bg-sunken text-ink-soft text-xs font-semibold cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5 text-ink-faint" />
                            <span>Dismiss</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: MEMBER REPORTS */}
      {/* ========================================================================= */}
      {currentTab === 'reports' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded-md bg-hairline/70 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setReportFilter('open');
                  setReportPage(1);
                }}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer ${
                  reportFilter === 'open'
                    ? 'bg-raised text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Open Reports ({reportCounts.open})
              </button>
              <button
                type="button"
                onClick={() => {
                  setReportFilter('all');
                  setReportPage(1);
                }}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer ${
                  reportFilter === 'all'
                    ? 'bg-raised text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                All Reports ({reportCounts.all})
              </button>
            </div>
          </div>

          {/* Error State */}
          {reportError && (
            <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-brand text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-brand shrink-0" />
                <span>{reportError}</span>
              </div>
              <button
                type="button"
                onClick={fetchReports}
                className="px-3 py-1 rounded-md bg-ink text-white text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {isReportsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="bg-raised rounded-lg p-6 border border-hairline animate-pulse space-y-3">
                  <div className="h-5 bg-hairline rounded w-1/3" />
                  <div className="h-4 bg-sunken rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : reports.length === 0 ? (
            <div className="bg-raised rounded-lg p-10 border border-hairline text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-trust mx-auto" />
              <h3 className="font-serif text-lg font-bold text-ink">
                No Reports in this Queue
              </h3>
              <p className="text-xs text-sunken0">
                {reportFilter === 'open'
                  ? 'Zero open incident reports pending review.'
                  : 'No member reports submitted.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {reports.map((r) => (
                <div
                  key={r.id}
                  className={`bg-raised rounded-lg p-5 sm:p-6 border transition-all ${
                    r.status === 'reviewed'
                      ? 'border-hairline opacity-60 bg-sunken/50'
                      : 'border-hairline shadow-raise'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-ink">
                          Reporter: <span className="font-bold">{r.reporter.full_name}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-ink-faint" />
                        <span className="font-semibold text-sm text-brand-deep">
                          Reported: <span className="font-bold">{r.reported.full_name}</span>
                        </span>
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          r.status === 'open'
                            ? 'bg-brand-soft text-brand'
                            : 'bg-hairline text-ink-soft'
                        }`}>
                          {r.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-sunken0">
                        <span className="font-semibold text-ink-soft bg-sunken px-2 py-0.5 rounded">
                          Reason: {REASON_LABELS[r.reason] || r.reason}
                        </span>
                        <span>Logged: {formatLagosDateTime(r.created_at)}</span>
                      </div>

                      {r.details && (
                        <div className="p-3 rounded-md bg-sunken border border-hairline text-xs text-ink-soft leading-relaxed whitespace-pre-wrap max-w-2xl">
                          {r.details}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:self-center shrink-0">
                      <Link
                        to={`/admin/profiles/${r.reported.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-hairline bg-raised hover:bg-sunken text-ink-soft text-xs font-semibold cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-ink-faint" />
                        <span>Open reported profile</span>
                      </Link>

                      {r.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleResolveReport(r.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-trust hover:bg-trust text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark reviewed</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* INTRODUCE MUTUAL CONFIRMATION SHEET / MODAL */}
      {/* ========================================================================= */}
      {introduceTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isIntroducing && setIntroduceTarget(null)}
        >
          <div
            className="bg-raised rounded-lg max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-2xl border border-hairline text-left"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-sunken pb-3">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-brand" />
                <h3 className="font-serif text-xl font-bold text-ink">
                  Confirm Mutual Introduction
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !isIntroducing && setIntroduceTarget(null)}
                className="text-ink-faint hover:text-ink-muted text-xs font-semibold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 rounded-md bg-gold-soft/70 border border-gold-line/80 space-y-2 text-xs text-ink-soft leading-relaxed">
              <p>
                <span className="font-bold">{introduceTarget.member.full_name}</span> indicated interest in{' '}
                <span className="font-bold">{introduceTarget.candidate.full_name}</span>.
              </p>
              <p>
                This action introduces <span className="font-bold">{introduceTarget.member.full_name}</span> to{' '}
                <span className="font-bold">{introduceTarget.candidate.full_name}</span>.
              </p>
              {isCandidateEntitlementLoading ? (
                <p className="text-[11px] text-sunken0 italic">
                  Checking {introduceTarget.candidate.full_name}&apos;s introduction allowance…
                </p>
              ) : candidateEntitlement?.remaining !== null && typeof candidateEntitlement?.remaining !== 'undefined' ? (
                <p className="font-semibold text-brand-deep">
                  This will use 1 of {candidateEntitlement.remaining} of {introduceTarget.candidate.full_name}&apos;s remaining introductions.
                </p>
              ) : (
                <p className="font-semibold text-brand-deep">
                  This will use 1 introduction from {introduceTarget.candidate.full_name}&apos;s plan allowance.
                </p>
              )}
            </div>

            {introduceError && (
              <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs">
                {introduceError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft">
                Matchmaker Note{' '}
                <span className="text-ink-faint font-normal lowercase">(optional, max 500)</span>
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={adminNote}
                onChange={e => setAdminNote(e.target.value)}
                placeholder="e.g. Mutual faith and location alignment. Introduced following member's interested response."
                className="w-full px-3.5 py-2.5 rounded-md border border-hairline text-xs text-ink bg-sunken/50 focus:bg-raised focus:outline-none focus:ring-2 focus:ring-brand leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-sunken">
              <button
                type="button"
                onClick={() => setIntroduceTarget(null)}
                disabled={isIntroducing}
                className="px-4 py-2 rounded-md text-xs font-semibold text-ink-muted hover:bg-sunken transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteIntroduce}
                disabled={isIntroducing}
                className="px-5 py-2.5 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold shadow-raise transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isIntroducing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm & Introduce</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminResponsesPage;
