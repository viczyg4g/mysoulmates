import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Compass,
  Sparkles,
  AlertTriangle,
  Check,
  RefreshCw,
  Heart,
  Shield,
  UserCheck,
  Calendar,
  X,
  SlidersHorizontal,
  ChevronRight,
  Info
} from 'lucide-react';
import {
  getAdminProfile,
  getSuggestedCandidates,
  introduceMember
} from '../../services/adminService';
import { formatLagosDateTime, formatLagosDate } from '../../utils/format';
import {
  ProfileDetailResult,
  SuggestedCandidate,
  MemberEntitlement
} from '../../types/admin';

export const AdminMatchesPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  // Member state
  const [memberData, setMemberData] = useState<ProfileDetailResult | null>(null);
  const [isMemberLoading, setIsMemberLoading] = useState(true);
  const [memberError, setMemberError] = useState<string | null>(null);

  // Candidates & Entitlement state
  const [candidates, setCandidates] = useState<SuggestedCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [entitlement, setEntitlement] = useState<MemberEntitlement | null>(null);
  const [isCandidatesLoading, setIsCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);

  // Relax switches
  const [relaxReligion, setRelaxReligion] = useState(false);
  const [relaxGenotype, setRelaxGenotype] = useState(false);
  const [relaxLocation, setRelaxLocation] = useState(false);

  // Introduce modal state
  const [selectedCandidate, setSelectedCandidate] = useState<SuggestedCandidate | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [isIntroducing, setIsIntroducing] = useState(false);
  const [introduceError, setIntroduceError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Load member profile
  const fetchMember = useCallback(async () => {
    if (!id) return;
    setIsMemberLoading(true);
    setMemberError(null);
    const res = await getAdminProfile(id);
    if (res.error) {
      setMemberError(res.error);
    } else if (res.data) {
      setMemberData(res.data);
    }
    setIsMemberLoading(false);
  }, [id]);

  // Load candidate suggestions
  const fetchCandidates = useCallback(async () => {
    if (!id) return;
    setIsCandidatesLoading(true);
    setCandidatesError(null);

    const relaxList: ('religion' | 'genotype' | 'location')[] = [];
    if (relaxReligion) relaxList.push('religion');
    if (relaxGenotype) relaxList.push('genotype');
    if (relaxLocation) relaxList.push('location');

    const res = await getSuggestedCandidates({
      profile_id: id,
      relax: relaxList,
      page,
      page_size: pageSize,
    });

    if (res.error) {
      setCandidatesError(
        res.error === 'not_approved'
          ? 'Member profile must be approved before searching matches.'
          : res.error
      );
    } else if (res.data) {
      setCandidates(res.data.candidates);
      setTotal(res.data.total);
      if (res.data.entitlement) {
        setEntitlement(res.data.entitlement);
      }
    }
    setIsCandidatesLoading(false);
  }, [id, relaxReligion, relaxGenotype, relaxLocation, page]);

  useEffect(() => {
    fetchMember();
  }, [fetchMember]);

  useEffect(() => {
    fetchCandidates();
  }, [fetchCandidates]);

  // Handle introduce submission
  const handleConfirmIntroduce = async () => {
    if (!id || !selectedCandidate || isIntroducing) return;
    setIsIntroducing(true);
    setIntroduceError(null);

    const res = await introduceMember({
      member_profile_id: id,
      candidate_profile_id: selectedCandidate.id,
      admin_note: adminNote.trim() || undefined,
    });

    if (res.error) {
      let msg = res.error;
      if (res.error === 'already_introduced') {
        msg = 'This candidate has already been introduced to this member.';
      } else if (res.error === 'limit_reached') {
        msg = 'Member has reached their plan limit of introductions.';
      } else if (res.error === 'weekly_cap_reached') {
        msg = 'Member has reached their weekly introduction cap (7-day window).';
      } else if (res.error === 'candidate_membership_expired') {
        msg = 'Candidate membership is no longer active or expired.';
      } else if (res.error === 'membership_expired') {
        msg = "Member's subscription plan has expired.";
      }
      setIntroduceError(msg);
      setIsIntroducing(false);
    } else if (res.data) {
      if (res.data.entitlement) {
        setEntitlement(res.data.entitlement);
      }
      setSelectedCandidate(null);
      setAdminNote('');
      setIsIntroducing(false);

      // Toast notification per requirement
      setToastMessage(
        'Recorded. Members will see introductions on their My matches page once it is released.'
      );
      setTimeout(() => {
        setToastMessage(null);
      }, 5000);

      // Refresh candidates list to exclude the newly introduced candidate
      fetchCandidates();
    }
  };

  if (isMemberLoading) {
    return (
      <div className="space-y-6">
        <div className="h-6 bg-hairline rounded w-1/4 animate-pulse" />
        <div className="h-48 bg-raised rounded-lg border border-hairline p-6 animate-pulse" />
        <div className="h-96 bg-raised rounded-lg border border-hairline p-6 animate-pulse" />
      </div>
    );
  }

  if (memberError || !memberData) {
    return (
      <div className="max-w-md mx-auto my-12 bg-raised rounded-lg p-8 border border-hairline text-center space-y-4 shadow-raise">
        <h2 className="font-serif text-xl font-bold text-ink">
          Unable to Load Member Profile
        </h2>
        <p className="text-xs text-ink-muted">{memberError || 'Profile not found.'}</p>
        <div className="pt-2">
          <Link
            to="/admin/profiles"
            className="px-4 py-2 rounded-md bg-ink text-white text-xs font-semibold"
          >
            Back to Profiles
          </Link>
        </div>
      </div>
    );
  }

  const { profile } = memberData;
  const partnerPref = profile.partner_preferences || {};

  return (
    <div className="space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-ink text-white text-xs sm:text-sm px-5 py-3.5 rounded-md shadow-2xl border border-ink-soft flex items-center gap-3 animate-fade-in max-w-md">
          <Check className="w-5 h-5 text-trust shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Navigation */}
      <div className="flex items-center justify-between">
        <Link
          to={`/admin/profiles/${profile.id}`}
          className="inline-flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {profile.full_name}&apos;s Profile</span>
        </Link>

        <span className="text-xs font-mono text-ink-faint">
          Seeking: {profile.gender === 'woman' ? 'Men' : 'Women'}
        </span>
      </div>

      {/* ========================================================= */}
      {/* MEMBER & CRITERIA HEADER */}
      {/* ========================================================= */}
      <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-sunken pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-soft text-brand border border-brand-soft">
                Member Matchmaking Pool
              </span>
              <span className="text-[11px] font-medium text-sunken0 capitalize">
                {profile.gender} • {profile.age} yrs
              </span>
            </div>
            <h1 className="font-serif text-2xl font-bold text-ink mt-1">
              Curate Matches for {profile.full_name}
            </h1>
            <p className="text-xs text-sunken0 mt-0.5">
              {profile.occupation} • Resides in {profile.state_of_residence} • {profile.religion}
              {profile.denomination ? ` (${profile.denomination})` : ''} • Genotype {profile.genotype}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchCandidates}
              disabled={isCandidatesLoading}
              className="px-3.5 py-2 rounded-md border border-hairline text-xs font-semibold text-ink-soft hover:bg-sunken flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCandidatesLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Pool</span>
            </button>
          </div>
        </div>

        {/* Member Partner Preferences Box */}
        <div className="bg-sunken rounded-md p-4 border border-hairline space-y-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-sunken0 block">
            Member&apos;s Partner Preferences (Curating Criteria)
          </span>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-raised p-3 rounded-md border border-hairline/60">
              <span className="text-[10px] uppercase font-semibold text-ink-faint block">
                Age Window
              </span>
              <span className="font-bold text-ink">
                {partnerPref.age_min ?? 21} – {partnerPref.age_max ?? 70} yrs
              </span>
            </div>

            <div className="bg-raised p-3 rounded-md border border-hairline/60">
              <span className="text-[10px] uppercase font-semibold text-ink-faint block">
                Faith Alignment
              </span>
              <span className="font-bold text-ink">
                {partnerPref.religion_pref === 'same'
                  ? `Same (${profile.religion})`
                  : 'Any Faith'}
              </span>
            </div>

            <div className="bg-raised p-3 rounded-md border border-hairline/60">
              <span className="text-[10px] uppercase font-semibold text-ink-faint block">
                Genotype Requirement
              </span>
              <span className="font-bold text-ink">
                {partnerPref.genotype_compatibility_required
                  ? 'Mandatory AA'
                  : 'No Restriction'}
              </span>
            </div>

            <div className="bg-raised p-3 rounded-md border border-hairline/60">
              <span className="text-[10px] uppercase font-semibold text-ink-faint block">
                Location Preference
              </span>
              <span className="font-bold text-ink capitalize">
                {partnerPref.location_pref || 'Same State'}
              </span>
            </div>
          </div>

          {partnerPref.notes && (
            <div className="text-xs text-ink-muted bg-raised p-3 rounded-md border border-hairline/60">
              <span className="text-[10px] uppercase font-semibold text-ink-faint block mb-0.5">
                Special Partner Notes:
              </span>
              <span>{partnerPref.notes}</span>
            </div>
          )}
        </div>

        {/* Entitlement Summary Bar */}
        {entitlement && (
          <div className="pt-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-bold text-ink uppercase tracking-wider">
                  Plan: {entitlement.plan_name}
                </span>
                <span className="text-sunken0">•</span>
                <span className="text-ink-soft">
                  Total Credits:{' '}
                  <strong>
                    {entitlement.limit !== null
                      ? `${entitlement.remaining} remaining of ${entitlement.limit}`
                      : `${entitlement.used} used (Unlimited)`}
                  </strong>
                </span>
                <span className="text-sunken0">•</span>
                <span className="text-ink-soft">
                  7-Day Window:{' '}
                  <strong>
                    {entitlement.weekly_cap !== null
                      ? `${entitlement.remaining_this_week} of ${entitlement.weekly_cap} remaining`
                      : 'No weekly limit'}
                  </strong>
                </span>
              </div>

              <div>
                {entitlement.expires_at ? (
                  <span className="text-sunken0">
                    Expires {formatLagosDate(entitlement.expires_at)}
                  </span>
                ) : (
                  <span className="text-sunken0">No fixed expiration</span>
                )}
              </div>
            </div>

            {/* Blocked Alert Banner if present */}
            {entitlement.blocked_reason && (
              <div className="p-3 rounded-md bg-gold-soft border border-gold text-gold text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-gold shrink-0" />
                <span className="font-medium">
                  {entitlement.blocked_reason === 'not_approved' &&
                    'This profile is not approved yet. Approving the profile unlocks candidate introduction.'}
                  {entitlement.blocked_reason === 'membership_expired' &&
                    "This member's plan has expired. Please renew the membership before introducing candidates."}
                  {entitlement.blocked_reason === 'limit_reached' &&
                    `Plan limit reached: All ${entitlement.limit} introductions have been used. Member needs to upgrade.`}
                  {entitlement.blocked_reason === 'weekly_cap_reached' && (
                    <>
                      Weekly cap reached: Maximum {entitlement.weekly_cap} introductions allowed
                      per 7-day period.
                      {entitlement.next_available_at && (
                        <span> Next available on {formatLagosDateTime(entitlement.next_available_at)}.</span>
                      )}
                    </>
                  )}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* FILTER & RELAXATION SWITCHES */}
      {/* ========================================================= */}
      <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-sunken0" />
          <span className="text-xs font-bold uppercase tracking-wider text-ink-soft">
            Relax Compatibility Rules:
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Relax Religion */}
          <button
            type="button"
            onClick={() => {
              setRelaxReligion(!relaxReligion);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
              relaxReligion
                ? 'bg-gold-soft text-gold border-gold shadow-raise'
                : 'bg-sunken text-ink-muted border-hairline hover:bg-sunken'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${relaxReligion ? 'bg-amber-600' : 'bg-hairline-strong'}`}
            />
            <span>Relax Religion</span>
          </button>

          {/* Relax Genotype */}
          <button
            type="button"
            onClick={() => {
              setRelaxGenotype(!relaxGenotype);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
              relaxGenotype
                ? 'bg-gold-soft text-gold border-gold shadow-raise'
                : 'bg-sunken text-ink-muted border-hairline hover:bg-sunken'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${relaxGenotype ? 'bg-amber-600' : 'bg-hairline-strong'}`}
            />
            <span>Relax Genotype</span>
          </button>

          {/* Relax Location */}
          <button
            type="button"
            onClick={() => {
              setRelaxLocation(!relaxLocation);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
              relaxLocation
                ? 'bg-gold-soft text-gold border-gold shadow-raise'
                : 'bg-sunken text-ink-muted border-hairline hover:bg-sunken'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${relaxLocation ? 'bg-amber-600' : 'bg-hairline-strong'}`}
            />
            <span>Relax Location</span>
          </button>
        </div>

        <div className="text-xs font-medium text-sunken0">
          {total} compatible {total === 1 ? 'candidate' : 'candidates'} found
        </div>
      </div>

      {/* ========================================================= */}
      {/* CANDIDATES LIST */}
      {/* ========================================================= */}
      {candidatesError && (
        <div className="p-4 rounded-lg bg-brand-soft border border-brand-line text-brand text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-brand shrink-0" />
          <span>{candidatesError}</span>
        </div>
      )}

      {isCandidatesLoading ? (
        <div className="p-16 text-center bg-raised rounded-lg border border-hairline shadow-raise space-y-3">
          <RefreshCw className="w-6 h-6 animate-spin text-brand mx-auto" />
          <p className="text-xs text-sunken0">Analyzing compatibility and fetching candidate pool…</p>
        </div>
      ) : candidates.length === 0 ? (
        <div className="p-16 text-center bg-raised rounded-lg border border-dashed border-hairline-strong shadow-raise space-y-3">
          <div className="w-12 h-12 rounded-full bg-sunken text-ink-faint mx-auto flex items-center justify-center">
            <Compass className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-lg font-bold text-ink">
            No Compatible Candidates Found
          </h3>
          <p className="text-xs text-sunken0 max-w-md mx-auto">
            Try toggling the relaxation switches above to broaden criteria (such as location or
            faith) or check back as more verified members join.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {candidates.map((cand) => {
            const isBlocked = Boolean(entitlement?.blocked_reason);

            return (
              <div
                key={cand.id}
                className="bg-raised rounded-lg p-5 sm:p-6 border border-hairline shadow-raise hover:border-hairline-strong transition-all flex flex-col md:flex-row gap-5 items-start"
              >
                {/* Candidate Photo */}
                <div className="w-full md:w-36 h-48 md:h-44 rounded-md overflow-hidden bg-sunken border border-hairline shrink-0 relative">
                  {cand.first_photo_url ? (
                    <img
                      src={cand.first_photo_url}
                      alt={cand.full_name}
                      onError={(e) => {
                        // Silent fallback on signed URL expiry
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-ink-faint text-xs">
                      <Heart className="w-6 h-6 mb-1 text-hairline-strong" />
                      <span>No Photo</span>
                    </div>
                  )}

                  {/* Times shown chip */}
                  <div className="absolute bottom-2 left-2 right-2 bg-black/70 backdrop-blur-xs text-white text-[10px] font-medium py-1 px-2 rounded-sm text-center">
                    Introduced to {cand.times_shown} other{cand.times_shown === 1 ? '' : 's'}
                  </div>
                </div>

                {/* Candidate Info */}
                <div className="flex-1 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/admin/profiles/${cand.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-serif text-lg font-bold text-ink hover:text-brand hover:underline transition-colors"
                        >
                          {cand.full_name}
                        </Link>
                        <span className="text-xs font-semibold text-sunken0">
                          ({cand.age} yrs)
                        </span>
                      </div>
                      <p className="text-xs text-ink-muted mt-0.5">
                        {cand.occupation} • {cand.education}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-trust bg-trust-soft px-2.5 py-1 rounded-md border border-trust-soft">
                        Match Score: {cand.score} / 5
                      </span>
                    </div>
                  </div>

                  {/* Candidate Bio */}
                  <p className="text-xs text-ink-soft line-clamp-2 leading-relaxed bg-sunken p-2.5 rounded-md border border-sunken">
                    {cand.bio}
                  </p>

                  {/* Compatibility Tags */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {/* Faith Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-sm font-medium ${
                        cleanTag(profile.religion) === cleanTag(cand.religion)
                          ? 'bg-trust-soft text-trust'
                          : 'bg-gold-soft text-gold'
                      }`}
                    >
                      {cand.religion}
                      {cand.denomination ? ` (${cand.denomination})` : ''}
                    </span>

                    {/* State Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-sm font-medium ${
                        cleanTag(profile.state_of_residence) === cleanTag(cand.state_of_residence)
                          ? 'bg-trust-soft text-trust'
                          : 'bg-sunken text-ink-soft'
                      }`}
                    >
                      {cand.state_of_residence}
                    </span>

                    {/* Genotype Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-sm font-medium ${
                        cand.genotype === 'AA'
                          ? 'bg-trust-soft text-trust'
                          : 'bg-sunken text-ink-soft'
                      }`}
                    >
                      Genotype {cand.genotype}
                    </span>

                    {/* Age Difference Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-sm font-medium ${
                        Math.abs(profile.age - cand.age) <= 5
                          ? 'bg-trust-soft text-trust'
                          : 'bg-sunken text-ink-muted'
                      }`}
                    >
                      Age diff: {Math.abs(profile.age - cand.age)} yrs
                    </span>
                  </div>
                </div>

                {/* Introduce Button */}
                <div className="w-full md:w-auto shrink-0 flex md:flex-col items-center justify-end gap-2 pt-2 md:pt-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCandidate(cand);
                      setAdminNote('');
                      setIntroduceError(null);
                    }}
                    disabled={isBlocked}
                    className={`w-full md:w-36 py-2.5 px-4 rounded-md text-xs font-bold transition-all shadow-raise flex items-center justify-center gap-1.5 cursor-pointer ${
                      isBlocked
                        ? 'bg-sunken text-ink-faint border border-hairline cursor-not-allowed'
                        : 'bg-brand hover:bg-brand-deep text-white active:scale-95'
                    }`}
                    title={
                      isBlocked
                        ? entitlement?.blocked_reason || 'Matchmaking paused for this member'
                        : `Introduce ${cand.full_name} to ${profile.full_name}`
                    }
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Introduce</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================= */}
      {/* CONFIRM INTRODUCE MODAL */}
      {/* ========================================================= */}
      {selectedCandidate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-raised rounded-lg p-6 sm:p-7 max-w-md w-full border border-hairline shadow-2xl space-y-4 animate-scale-in">
            <div className="flex items-center justify-between border-b border-sunken pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-brand-soft text-brand flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <h3 className="font-serif text-lg font-bold text-ink">
                  Confirm Introduction
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCandidate(null)}
                disabled={isIntroducing}
                className="text-ink-faint hover:text-ink-soft p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Introduction details */}
            <div className="text-xs text-ink-muted space-y-2">
              <p>
                You are introducing{' '}
                <strong className="text-ink">{selectedCandidate.full_name}</strong> (
                {selectedCandidate.age}, {selectedCandidate.state_of_residence}) to{' '}
                <strong className="text-ink">{profile.full_name}</strong> (
                {profile.age}, {profile.state_of_residence}).
              </p>

              {/* Allowance Impact Box */}
              <div className="bg-sunken border border-hairline rounded-md p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">Credit Deduction:</span>
                  <span className="font-bold text-brand">1 introduction allowance</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">Remaining after:</span>
                  <span className="font-bold text-ink">
                    {entitlement?.limit !== null && typeof entitlement?.remaining === 'number'
                      ? Math.max(0, entitlement.remaining - 1)
                      : 'Unlimited'}
                  </span>
                </div>
              </div>
            </div>

            {/* Matchmaker internal note */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft">
                  Internal Matchmaker Note (Optional)
                </label>
                <span className="text-xs font-mono text-ink-faint">
                  {adminNote.length} / 500
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={500}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Why is this candidate a good fit? (Shared faith, compatibility notes, etc.)"
                className="w-full px-3 py-2 rounded-md border border-hairline text-xs text-ink bg-sunken/50 focus:bg-raised focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </div>

            {introduceError && (
              <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-brand shrink-0" />
                <span>{introduceError}</span>
              </div>
            )}

            {/* Actions */}
            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedCandidate(null)}
                disabled={isIntroducing}
                className="flex-1 py-2.5 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmIntroduce}
                disabled={isIntroducing}
                className="flex-1 py-2.5 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-raise active:scale-95"
              >
                {isIntroducing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isIntroducing ? 'Recording…' : 'Confirm & Introduce'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function cleanTag(str: string | null | undefined): string {
  return (str || '').toLowerCase().trim();
}

export default AdminMatchesPage;
