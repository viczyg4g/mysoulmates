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
        <div className="h-6 bg-stone-200 rounded w-1/4 animate-pulse" />
        <div className="h-48 bg-white rounded-2xl border border-stone-200 p-6 animate-pulse" />
        <div className="h-96 bg-white rounded-2xl border border-stone-200 p-6 animate-pulse" />
      </div>
    );
  }

  if (memberError || !memberData) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white rounded-2xl p-8 border border-stone-200 text-center space-y-4 shadow-sm">
        <h2 className="font-serif text-xl font-bold text-stone-900">
          Unable to Load Member Profile
        </h2>
        <p className="text-xs text-stone-600">{memberError || 'Profile not found.'}</p>
        <div className="pt-2">
          <Link
            to="/admin/profiles"
            className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold"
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
        <div className="fixed top-6 right-6 z-50 bg-stone-900 text-white text-xs sm:text-sm px-5 py-3.5 rounded-xl shadow-2xl border border-stone-700 flex items-center gap-3 animate-fade-in max-w-md">
          <Check className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Navigation */}
      <div className="flex items-center justify-between">
        <Link
          to={`/admin/profiles/${profile.id}`}
          className="inline-flex items-center gap-2 text-xs font-semibold text-stone-600 hover:text-stone-950 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {profile.full_name}&apos;s Profile</span>
        </Link>

        <span className="text-xs font-mono text-stone-400">
          Seeking: {profile.gender === 'woman' ? 'Men' : 'Women'}
        </span>
      </div>

      {/* ========================================================= */}
      {/* MEMBER & CRITERIA HEADER */}
      {/* ========================================================= */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-stone-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-50 text-rose-900 border border-rose-100">
                Member Matchmaking Pool
              </span>
              <span className="text-[11px] font-medium text-stone-500 capitalize">
                {profile.gender} • {profile.age} yrs
              </span>
            </div>
            <h1 className="font-serif text-2xl font-bold text-stone-950 mt-1">
              Curate Matches for {profile.full_name}
            </h1>
            <p className="text-xs text-stone-500 mt-0.5">
              {profile.occupation} • Resides in {profile.state_of_residence} • {profile.religion}
              {profile.denomination ? ` (${profile.denomination})` : ''} • Genotype {profile.genotype}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchCandidates}
              disabled={isCandidatesLoading}
              className="px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCandidatesLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Pool</span>
            </button>
          </div>
        </div>

        {/* Member Partner Preferences Box */}
        <div className="bg-stone-50 rounded-xl p-4 border border-stone-200 space-y-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
            Member&apos;s Partner Preferences (Curating Criteria)
          </span>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-white p-3 rounded-lg border border-stone-200/60">
              <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                Age Window
              </span>
              <span className="font-bold text-stone-900">
                {partnerPref.age_min ?? 21} – {partnerPref.age_max ?? 70} yrs
              </span>
            </div>

            <div className="bg-white p-3 rounded-lg border border-stone-200/60">
              <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                Faith Alignment
              </span>
              <span className="font-bold text-stone-900">
                {partnerPref.religion_pref === 'same'
                  ? `Same (${profile.religion})`
                  : 'Any Faith'}
              </span>
            </div>

            <div className="bg-white p-3 rounded-lg border border-stone-200/60">
              <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                Genotype Requirement
              </span>
              <span className="font-bold text-stone-900">
                {partnerPref.genotype_compatibility_required
                  ? 'Mandatory AA'
                  : 'No Restriction'}
              </span>
            </div>

            <div className="bg-white p-3 rounded-lg border border-stone-200/60">
              <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                Location Preference
              </span>
              <span className="font-bold text-stone-900 capitalize">
                {partnerPref.location_pref || 'Same State'}
              </span>
            </div>
          </div>

          {partnerPref.notes && (
            <div className="text-xs text-stone-600 bg-white p-3 rounded-lg border border-stone-200/60">
              <span className="text-[10px] uppercase font-semibold text-stone-400 block mb-0.5">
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
                <span className="font-bold text-stone-900 uppercase tracking-wider">
                  Plan: {entitlement.plan_name}
                </span>
                <span className="text-stone-500">•</span>
                <span className="text-stone-700">
                  Total Credits:{' '}
                  <strong>
                    {entitlement.limit !== null
                      ? `${entitlement.remaining} remaining of ${entitlement.limit}`
                      : `${entitlement.used} used (Unlimited)`}
                  </strong>
                </span>
                <span className="text-stone-500">•</span>
                <span className="text-stone-700">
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
                  <span className="text-stone-500">
                    Expires {formatLagosDate(entitlement.expires_at)}
                  </span>
                ) : (
                  <span className="text-stone-500">No fixed expiration</span>
                )}
              </div>
            </div>

            {/* Blocked Alert Banner if present */}
            {entitlement.blocked_reason && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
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
      <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-stone-500" />
          <span className="text-xs font-bold uppercase tracking-wider text-stone-800">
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
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
              relaxReligion
                ? 'bg-amber-100 text-amber-900 border-amber-300 shadow-sm'
                : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${relaxReligion ? 'bg-amber-600' : 'bg-stone-300'}`}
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
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
              relaxGenotype
                ? 'bg-amber-100 text-amber-900 border-amber-300 shadow-sm'
                : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${relaxGenotype ? 'bg-amber-600' : 'bg-stone-300'}`}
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
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
              relaxLocation
                ? 'bg-amber-100 text-amber-900 border-amber-300 shadow-sm'
                : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
            }`}
          >
            <div
              className={`w-2 h-2 rounded-full ${relaxLocation ? 'bg-amber-600' : 'bg-stone-300'}`}
            />
            <span>Relax Location</span>
          </button>
        </div>

        <div className="text-xs font-medium text-stone-500">
          {total} compatible {total === 1 ? 'candidate' : 'candidates'} found
        </div>
      </div>

      {/* ========================================================= */}
      {/* CANDIDATES LIST */}
      {/* ========================================================= */}
      {candidatesError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{candidatesError}</span>
        </div>
      )}

      {isCandidatesLoading ? (
        <div className="p-16 text-center bg-white rounded-2xl border border-stone-200 shadow-sm space-y-3">
          <RefreshCw className="w-6 h-6 animate-spin text-rose-900 mx-auto" />
          <p className="text-xs text-stone-500">Analyzing compatibility and fetching candidate pool…</p>
        </div>
      ) : candidates.length === 0 ? (
        <div className="p-16 text-center bg-white rounded-2xl border border-dashed border-stone-300 shadow-sm space-y-3">
          <div className="w-12 h-12 rounded-full bg-stone-100 text-stone-400 mx-auto flex items-center justify-center">
            <Compass className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-lg font-bold text-stone-900">
            No Compatible Candidates Found
          </h3>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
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
                className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-sm hover:border-stone-300 transition-all flex flex-col md:flex-row gap-5 items-start"
              >
                {/* Candidate Photo */}
                <div className="w-full md:w-36 h-48 md:h-44 rounded-xl overflow-hidden bg-stone-100 border border-stone-200 shrink-0 relative">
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
                    <div className="w-full h-full flex flex-col items-center justify-center text-stone-400 text-xs">
                      <Heart className="w-6 h-6 mb-1 text-stone-300" />
                      <span>No Photo</span>
                    </div>
                  )}

                  {/* Times shown chip */}
                  <div className="absolute bottom-2 left-2 right-2 bg-black/70 backdrop-blur-xs text-white text-[10px] font-medium py-1 px-2 rounded-md text-center">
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
                          className="font-serif text-lg font-bold text-stone-950 hover:text-rose-900 hover:underline transition-colors"
                        >
                          {cand.full_name}
                        </Link>
                        <span className="text-xs font-semibold text-stone-500">
                          ({cand.age} yrs)
                        </span>
                      </div>
                      <p className="text-xs text-stone-600 mt-0.5">
                        {cand.occupation} • {cand.education}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                        Match Score: {cand.score} / 5
                      </span>
                    </div>
                  </div>

                  {/* Candidate Bio */}
                  <p className="text-xs text-stone-700 line-clamp-2 leading-relaxed bg-stone-50 p-2.5 rounded-lg border border-stone-100">
                    {cand.bio}
                  </p>

                  {/* Compatibility Tags */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {/* Faith Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-md font-medium ${
                        cleanTag(profile.religion) === cleanTag(cand.religion)
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {cand.religion}
                      {cand.denomination ? ` (${cand.denomination})` : ''}
                    </span>

                    {/* State Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-md font-medium ${
                        cleanTag(profile.state_of_residence) === cleanTag(cand.state_of_residence)
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-100 text-stone-700'
                      }`}
                    >
                      {cand.state_of_residence}
                    </span>

                    {/* Genotype Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-md font-medium ${
                        cand.genotype === 'AA'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-100 text-stone-700'
                      }`}
                    >
                      Genotype {cand.genotype}
                    </span>

                    {/* Age Difference Tag */}
                    <span
                      className={`px-2 py-0.5 rounded-md font-medium ${
                        Math.abs(profile.age - cand.age) <= 5
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-100 text-stone-600'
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
                    className={`w-full md:w-36 py-2.5 px-4 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer ${
                      isBlocked
                        ? 'bg-stone-100 text-stone-400 border border-stone-200 cursor-not-allowed'
                        : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-95'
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
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-md w-full border border-stone-200 shadow-2xl space-y-4 animate-scale-in">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-rose-50 text-rose-900 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <h3 className="font-serif text-lg font-bold text-stone-950">
                  Confirm Introduction
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCandidate(null)}
                disabled={isIntroducing}
                className="text-stone-400 hover:text-stone-700 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Introduction details */}
            <div className="text-xs text-stone-600 space-y-2">
              <p>
                You are introducing{' '}
                <strong className="text-stone-900">{selectedCandidate.full_name}</strong> (
                {selectedCandidate.age}, {selectedCandidate.state_of_residence}) to{' '}
                <strong className="text-stone-900">{profile.full_name}</strong> (
                {profile.age}, {profile.state_of_residence}).
              </p>

              {/* Allowance Impact Box */}
              <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-stone-600">Credit Deduction:</span>
                  <span className="font-bold text-rose-900">1 introduction allowance</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-600">Remaining after:</span>
                  <span className="font-bold text-stone-900">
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
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Internal Matchmaker Note (Optional)
                </label>
                <span className="text-xs font-mono text-stone-400">
                  {adminNote.length} / 500
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={500}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Why is this candidate a good fit? (Shared faith, compatibility notes, etc.)"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
              />
            </div>

            {introduceError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{introduceError}</span>
              </div>
            )}

            {/* Actions */}
            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedCandidate(null)}
                disabled={isIntroducing}
                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmIntroduce}
                disabled={isIntroducing}
                className="flex-1 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm active:scale-95"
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
