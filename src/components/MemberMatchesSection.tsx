import React, { useState, useEffect } from 'react';
import {
  Heart,
  Shield,
  AlertTriangle,
  Lock,
  MessageCircle,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Flag,
  ChevronDown,
  ChevronUp,
  MapPin,
  Briefcase,
  GraduationCap,
  Sparkles,
  Info
} from 'lucide-react';
import {
  fetchMyMatches,
  respondIntroduction,
  reportIntroduction,
  MemberMatchItem,
  MemberMatchesState
} from '../services/profile';
import { WatermarkedPhotoCanvas } from './WatermarkedPhotoCanvas';
import { getWhatsAppSupportUrl } from '../config';

interface MemberMatchesSectionProps {
  token: string;
  viewerFirstName: string;
}

const REPORT_REASONS = [
  { value: 'fake_profile', label: 'Fake profile' },
  { value: 'inappropriate', label: 'Inappropriate behavior' },
  { value: 'already_married', label: 'Says they are married' },
  { value: 'asked_for_money', label: 'Asked for money' },
  { value: 'other', label: 'Other' },
];

export const MemberMatchesSection: React.FC<MemberMatchesSectionProps> = ({
  token,
  viewerFirstName,
}) => {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<MemberMatchesState>('ok');
  const [items, setItems] = useState<MemberMatchItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Expanded/collapsed state for "Not interested" section
  const [declinedExpanded, setDeclinedExpanded] = useState(false);

  // In-flight response tracking (prevents double tap)
  const [submittingMap, setSubmittingMap] = useState<Record<string, boolean>>({});
  const [responseErrorMap, setResponseErrorMap] = useState<Record<string, string>>({});

  // Editing state ("Change my answer")
  const [editingMap, setEditingMap] = useState<Record<string, boolean>>({});

  // Reporting modal state
  const [reportingIntroId, setReportingIntroId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<string>('fake_profile');
  const [reportDetails, setReportDetails] = useState<string>('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [reportFeedbackMap, setReportFeedbackMap] = useState<Record<string, string>>({});

  const loadMatches = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchMyMatches(token);

    if (res.error && res.state === 'ok') {
      setError(res.error);
    } else {
      setState(res.state);
      setItems(res.items || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadMatches();
  }, [token]);

  const handleRespond = async (introId: string, response: 'interested' | 'declined') => {
    if (submittingMap[introId]) return;

    setSubmittingMap(prev => ({ ...prev, [introId]: true }));
    setResponseErrorMap(prev => ({ ...prev, [introId]: '' }));

    const res = await respondIntroduction(token, introId, response);

    if (res.ok && res.status) {
      setItems(prev =>
        prev.map(item =>
          item.id === introId
            ? { ...item, status: res.status as any }
            : item
        )
      );
      setEditingMap(prev => ({ ...prev, [introId]: false }));
    } else {
      if (res.code === 409) {
        setResponseErrorMap(prev => ({
          ...prev,
          [introId]: 'The matchmaking desk has already reviewed this introduction.',
        }));
      } else {
        setResponseErrorMap(prev => ({
          ...prev,
          [introId]: res.error || 'Failed to submit response. Please retry.',
        }));
      }
    }

    setSubmittingMap(prev => ({ ...prev, [introId]: false }));
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingIntroId || isSubmittingReport) return;

    setIsSubmittingReport(true);
    const introId = reportingIntroId;
    const res = await reportIntroduction(token, introId, reportReason, reportDetails);

    if (res.ok) {
      setReportFeedbackMap(prev => ({
        ...prev,
        [introId]: 'Thank you, we will look into it.',
      }));
      setReportingIntroId(null);
      setReportDetails('');
    } else if (res.alreadyReported) {
      setReportFeedbackMap(prev => ({
        ...prev,
        [introId]: 'You have already reported this profile.',
      }));
      setReportingIntroId(null);
    } else {
      alert(res.error || 'Failed to submit report. Please try again.');
    }
    setIsSubmittingReport(false);
  };

  // Group items by status
  const newItems = items.filter(i => i.status === 'shown');
  const interestedItems = items.filter(i => i.status === 'interested');
  const declinedItems = items.filter(i => i.status === 'declined');

  // Loading state
  if (loading) {
    return (
      <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm text-center space-y-3">
        <RefreshCw className="w-6 h-6 animate-spin text-rose-900 mx-auto" />
        <p className="text-xs font-semibold text-stone-600">
          Loading your introductions…
        </p>
      </div>
    );
  }

  // Non-OK states
  if (state === 'pending_review') {
    return (
      <div className="bg-white rounded-2xl p-6 sm:p-6 border border-stone-200 shadow-sm text-center space-y-3">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-800 flex items-center justify-center mx-auto">
          <Sparkles className="w-6 h-6" />
        </div>
        <h3 className="font-display text-lg font-bold text-stone-900">
          Your introductions
        </h3>
        <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
          Your profile is being reviewed by the matchmaking desk.
        </p>
      </div>
    );
  }

  if (state === 'needs_changes') {
    return (
      <div className="bg-white rounded-2xl p-6 sm:p-6 border border-blue-200 bg-blue-50/20 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-800 flex items-center justify-center mx-auto">
          <Info className="w-6 h-6" />
        </div>
        <h3 className="font-display text-lg font-bold text-stone-900">
          Your introductions
        </h3>
        <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
          The matchmaking desk asked for changes. Please contact us on WhatsApp.
        </p>
        <a
          href={getWhatsAppSupportUrl('Hello MySoulmates team, I am contacting you regarding profile changes needed.')}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold shadow-sm transition-colors"
        >
          <MessageCircle className="w-4 h-4 text-emerald-300" />
          <span>Contact desk on WhatsApp</span>
        </a>
      </div>
    );
  }

  if (state === 'rejected') {
    return (
      <div className="bg-white rounded-2xl p-6 sm:p-6 border border-stone-200 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-stone-100 text-stone-600 flex items-center justify-center mx-auto">
          <XCircle className="w-6 h-6" />
        </div>
        <h3 className="font-display text-lg font-bold text-stone-900">
          Your introductions
        </h3>
        <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
          We could not approve your profile. Please contact us on WhatsApp.
        </p>
        <a
          href={getWhatsAppSupportUrl('Hello MySoulmates team, I am contacting you regarding my profile review status.')}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs font-semibold transition-colors"
        >
          <MessageCircle className="w-4 h-4 text-emerald-600" />
          <span>Speak with Concierge</span>
        </a>
      </div>
    );
  }

  if (state === 'expired') {
    return (
      <div className="bg-white rounded-2xl p-6 sm:p-6 border border-amber-200 bg-amber-50/20 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h3 className="font-display text-lg font-bold text-stone-900">
          Your introductions
        </h3>
        <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
          Your membership period has ended. Contact us on WhatsApp to renew.
        </p>
        <a
          href={getWhatsAppSupportUrl('Hello MySoulmates team, I would like to renew my matchmaking membership.')}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold shadow-sm transition-colors"
        >
          <MessageCircle className="w-4 h-4 text-emerald-300" />
          <span>Renew on WhatsApp</span>
        </a>
      </div>
    );
  }

  // State OK, but no introductions yet
  if (items.length === 0) {
    return (
      <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200 shadow-sm text-center space-y-3">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-800 flex items-center justify-center mx-auto">
          <Heart className="w-6 h-6 text-rose-900" />
        </div>
        <h3 className="font-display text-xl font-bold text-stone-950">
          Your introductions
        </h3>
        <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
          No introductions yet. We will message you on WhatsApp when we have one for you.
        </p>
      </div>
    );
  }

  const renderCard = (item: MemberMatchItem) => {
    const c = item.candidate;
    const isSubmitting = submittingMap[item.id] || false;
    const responseErr = responseErrorMap[item.id];
    const isEditing = editingMap[item.id] || false;
    const reportFeedback = reportFeedbackMap[item.id];

    return (
      <div
        key={item.id}
        className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm space-y-6"
      >
        {/* Top: Header with Name, Age & Report Link */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="font-display text-xl sm:text-2xl font-bold text-stone-950">
              {c.full_name}, {c.age}
            </h4>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600 mt-1">
              <span className="flex items-center gap-1 font-medium text-stone-700">
                <MapPin className="w-3.5 h-3.5 text-rose-900 shrink-0" />
                <span>
                  {c.state_of_residence}
                  {c.country_of_residence && c.country_of_residence !== 'Nigeria'
                    ? `, ${c.country_of_residence}`
                    : ''}
                </span>
              </span>
              <span className="text-stone-300">·</span>
              <span className="font-medium text-stone-700">
                {c.religion}
                {c.denomination ? ` (${c.denomination})` : ''}
              </span>
            </div>
          </div>

          {/* Report Link */}
          <div className="shrink-0">
            {reportFeedback ? (
              <span className="text-[0.75rem] font-medium text-stone-500 italic">
                {reportFeedback}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setReportingIntroId(item.id)}
                className="text-[0.75rem] text-stone-400 hover:text-rose-900 flex items-center gap-1 cursor-pointer transition-colors"
                title="Report this profile confidentially"
              >
                <Flag className="w-3 h-3" />
                <span>Report this profile</span>
              </button>
            )}
          </div>
        </div>

        {/* Photos (Watermarked Canvas) */}
        <WatermarkedPhotoCanvas
          photoUrls={c.photo_urls || []}
          viewerFirstName={viewerFirstName}
          onReload={loadMatches}
        />

        {/* Key Attributes Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
            <span className="text-[0.75rem] font-semibold text-stone-400 uppercase tracking-wider block">
              Genotype
            </span>
            <span className="font-mono font-bold text-stone-900">
              {c.genotype}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
            <span className="text-[0.75rem] font-semibold text-stone-400 uppercase tracking-wider block">
              Education
            </span>
            <span className="font-semibold text-stone-900 truncate block" title={c.education}>
              {c.education}
            </span>
          </div>

          <div className="col-span-2 sm:col-span-1 p-3 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
            <span className="text-[0.75rem] font-semibold text-stone-400 uppercase tracking-wider block">
              Occupation
            </span>
            <span className="font-semibold text-stone-900 truncate block" title={c.occupation}>
              {c.occupation}
            </span>
          </div>
        </div>

        {/* Bio (Plain Text only) */}
        <div className="space-y-2">
          <span className="text-[0.75rem] font-semibold text-stone-500 uppercase tracking-wider">
            About {c.full_name}
          </span>
          <p className="text-xs sm:text-sm text-stone-800 leading-relaxed bg-ivory p-4 rounded-xl border border-stone-200/80 whitespace-pre-wrap">
            {c.bio}
          </p>
        </div>

        {/* Error notification */}
        {responseErr && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {responseErr}
          </div>
        )}

        {/* Action Controls & Status */}
        <div className="pt-2 border-t border-stone-100 space-y-3">
          {item.desk_locked ? (
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-600 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>The matchmaking desk has reviewed your response.</span>
            </div>
          ) : item.status === 'shown' || isEditing ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleRespond(item.id, 'interested')}
                  className="w-full py-4 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Heart className="w-4 h-4 fill-amber-300 stroke-amber-300" />
                  )}
                  <span>Interested</span>
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleRespond(item.id, 'declined')}
                  className="w-full py-4 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 font-semibold text-xs sm:text-sm transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-stone-400" />
                  ) : (
                    <XCircle className="w-4 h-4 text-stone-400" />
                  )}
                  <span>Not interested</span>
                </button>
              </div>

              <p className="text-[0.75rem] text-stone-500 text-center leading-normal">
                If you both are interested, the matchmaking desk will share your WhatsApp numbers with each other.
              </p>

              {isEditing && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingMap(prev => ({ ...prev, [item.id]: false }))}
                    className="text-xs text-stone-500 hover:text-stone-700 underline cursor-pointer"
                  >
                    Cancel change
                  </button>
                </div>
              )}
            </div>
          ) : item.status === 'interested' ? (
            <div className="space-y-2">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Thank you. The matchmaking desk will follow up.</span>
                </div>
                {!item.desk_locked && (
                  <button
                    type="button"
                    onClick={() => setEditingMap(prev => ({ ...prev, [item.id]: true }))}
                    className="text-[0.75rem] font-semibold text-emerald-800 underline hover:text-emerald-950 cursor-pointer shrink-0"
                  >
                    Change my answer
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="p-4 rounded-xl bg-stone-100 border border-stone-200 text-xs text-stone-700 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-medium">
                  <XCircle className="w-4 h-4 text-stone-500 shrink-0" />
                  <span>You replied Not Interested</span>
                </div>
                {!item.desk_locked && (
                  <button
                    type="button"
                    onClick={() => setEditingMap(prev => ({ ...prev, [item.id]: true }))}
                    className="text-[0.75rem] font-semibold text-stone-600 underline hover:text-stone-900 cursor-pointer shrink-0"
                  >
                    Change my answer
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mt-12 space-y-8">
      {/* Top Security & Safety Notice */}
      <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/80 border border-amber-200 text-stone-800 text-xs sm:text-sm leading-relaxed space-y-2">
        <div className="flex items-center gap-2 font-bold text-amber-950">
          <Shield className="w-4 h-4 text-rose-900 shrink-0" />
          <span>Important Member Safety Notice</span>
        </div>
        <p className="text-stone-700">
          Keep this page private. Do not forward your link. Meet in a public place, never send money to anyone you meet here, and tell us if something feels wrong.
        </p>
      </div>

      <div className="space-y-2">
        <span className="text-xs font-semibold text-rose-900 uppercase tracking-widest font-mono">
          Curated For You
        </span>
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-stone-950">
          Your introductions
        </h2>
      </div>

      {/* SECTION 1: NEW INTRODUCTIONS */}
      {newItems.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-900" />
            <h3 className="font-display text-lg font-bold text-stone-900">
              New ({newItems.length})
            </h3>
          </div>
          <div className="space-y-6">
            {newItems.map(renderCard)}
          </div>
        </div>
      )}

      {/* SECTION 2: INTERESTED INTRODUCTIONS */}
      {interestedItems.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <h3 className="font-display text-lg font-bold text-stone-900">
              You said interested ({interestedItems.length})
            </h3>
          </div>
          <div className="space-y-6">
            {interestedItems.map(renderCard)}
          </div>
        </div>
      )}

      {/* SECTION 3: NOT INTERESTED (DECLINED) - COLLAPSED BY DEFAULT */}
      {declinedItems.length > 0 && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setDeclinedExpanded(prev => !prev)}
            className="w-full flex items-center justify-between p-4 rounded-xl bg-stone-100 hover:bg-stone-200/80 text-stone-800 text-xs font-semibold transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-stone-400" />
              <span>Not interested ({declinedItems.length})</span>
            </div>
            <div className="flex items-center gap-1 text-stone-500">
              <span>{declinedExpanded ? 'Hide' : 'Show'}</span>
              {declinedExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>

          {declinedExpanded && (
            <div className="space-y-6 pt-2">
              {declinedItems.map(renderCard)}
            </div>
          )}
        </div>
      )}

      {/* REPORT MODAL */}
      {reportingIntroId && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReportingIntroId(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 space-y-4 shadow-xl border border-stone-200 text-left"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <Flag className="w-4 h-4 text-rose-900" />
                <h4 className="font-display text-lg font-bold text-stone-950">
                  Report this profile
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setReportingIntroId(null)}
                className="text-stone-400 hover:text-stone-600 text-xs font-semibold p-1"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-stone-600 leading-relaxed">
              Our matchmaking desk evaluates reports discreetly. Your identity is never shared with the reported member.
            </p>

            <form onSubmit={handleSendReport} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Reason for report <span className="text-rose-600">*</span>
                </label>
                <select
                  value={reportReason}
                  onChange={e => setReportReason(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-stone-200 text-xs text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
                >
                  {REPORT_REASONS.map(r => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Additional details{' '}
                    <span className="text-stone-400 font-normal lowercase">(optional)</span>
                  </label>
                  <span className="text-[0.75rem] font-mono text-stone-400">
                    {reportDetails.length}/500
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={reportDetails}
                  onChange={e => setReportDetails(e.target.value)}
                  placeholder="Provide context to help our matchmaking desk evaluate this report."
                  className="w-full px-4 py-3 rounded-xl border border-stone-200 text-xs text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setReportingIntroId(null)}
                  disabled={isSubmittingReport}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReport}
                  className="px-4 py-2 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2"
                >
                  {isSubmittingReport && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Submit Report</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
