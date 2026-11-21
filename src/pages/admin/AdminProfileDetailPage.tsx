import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  X,
  MessageCircle,
  Copy,
  Check,
  Mail,
  Calendar,
  CreditCard,
  Heart,
  Shield,
  AlertTriangle,
  RefreshCw,
  Sparkles,
  Info,
  Maximize2,
  Compass,
  RotateCcw,
  ExternalLink,
  Link as LinkIcon,
  Trash2,
  AlertOctagon
} from 'lucide-react';
import {
  getAdminProfile,
  updateAdminProfile,
  getMemberIntroductions,
  withdrawIntroduction,
  getMemberLink,
  getDeletePreview,
  resetProfile,
  deletePerson
} from '../../services/adminService';
import { formatNaira, formatLagosDateTime, formatLagosDate } from '../../utils/format';
import {
  ProfileDetailResult,
  ProfileStatus,
  MemberEntitlement,
  MemberIntroduction,
  DeletePreviewResult
} from '../../types/admin';

export const AdminProfileDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [data, setData] = useState<ProfileDetailResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Gallery state
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0);
  const [isLightBoxOpen, setIsLightBoxOpen] = useState(false);
  const [photoExpiryNotice, setPhotoExpiryNotice] = useState<string | null>(null);

  // Form management state
  const [status, setStatus] = useState<ProfileStatus>('submitted');
  const [adminNotes, setAdminNotes] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Copy feedback state
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Rejection confirmation modal
  const [showRejectModal, setShowRejectModal] = useState(false);

  // Stage 8A: Introductions & Matching
  const [entitlement, setEntitlement] = useState<MemberEntitlement | null>(null);
  const [introductions, setIntroductions] = useState<MemberIntroduction[]>([]);
  const [isIntrosLoading, setIsIntrosLoading] = useState(false);
  const [introsError, setIntrosError] = useState<string | null>(null);

  // Stage 8B: Member Link state
  const [memberLink, setMemberLink] = useState<string | null>(null);
  const [isLinkLoading, setIsLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  // Withdraw introduction modal
  const [withdrawTarget, setWithdrawTarget] = useState<MemberIntroduction | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  // Stage 6D: Danger Zone State
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmInput, setResetConfirmInput] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteNameInput, setDeleteNameInput] = useState('');
  const [includePaidCheckbox, setIncludePaidCheckbox] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePreview, setDeletePreview] = useState<DeletePreviewResult | null>(null);
  const [isDeletePreviewLoading, setIsDeletePreviewLoading] = useState(false);

  const handleOpenDeleteModal = async () => {
    if (!data?.profile?.lead_id) return;
    setShowDeleteModal(true);
    setDeleteNameInput('');
    setIncludePaidCheckbox(false);
    setDeleteError(null);
    setIsDeletePreviewLoading(true);

    const res = await getDeletePreview(data.profile.lead_id);
    if (res.error) {
      setDeleteError(res.error);
    } else if (res.data) {
      setDeletePreview(res.data);
    }
    setIsDeletePreviewLoading(false);
  };

  const handleConfirmReset = async () => {
    if (!data?.profile?.id || isResetting || resetConfirmInput.trim() !== 'DELETE') return;
    setIsResetting(true);
    setResetError(null);

    const res = await resetProfile(data.profile.id, 'DELETE');
    if (res.error) {
      setResetError(
        res.error === 'storage_failed'
          ? 'Could not remove photos from storage. Reset aborted to keep data consistent.'
          : res.error
      );
      setIsResetting(false);
    } else {
      setShowResetModal(false);
      navigate(`/admin/leads/${data.profile.lead_id}`);
    }
  };

  const handleConfirmDeletePerson = async () => {
    if (!data?.profile?.lead_id || isDeleting) return;

    const confirmed = window.confirm(
      'Are you sure you want to permanently delete this person? This cannot be undone.'
    );
    if (!confirmed) return;

    setIsDeleting(true);
    setDeleteError(null);

    const res = await deletePerson({
      lead_id: data.profile.lead_id,
      confirm: 'DELETE',
      confirm_name: deleteNameInput.trim(),
      include_paid: includePaidCheckbox,
    });

    if (res.error) {
      if (res.error === 'storage_failed') {
        setDeleteError('Could not delete photos from storage. Person deletion aborted.');
      } else if (res.error === 'paid_confirmation_required') {
        setDeleteError('This person has paid payments. You must check the confirmation box and type their first name.');
      } else if (res.error === 'partial_failure') {
        setDeleteError('Partial failure during deletion. Please refresh and check remaining records.');
      } else {
        setDeleteError(res.error);
      }
      setIsDeleting(false);
    } else {
      setShowDeleteModal(false);
      navigate('/admin/profiles');
    }
  };

  const fetchMemberLink = async (profileId: string) => {
    setIsLinkLoading(true);
    setLinkError(null);
    const res = await getMemberLink(profileId);
    if (res.data?.link) {
      setMemberLink(res.data.link);
    } else {
      setLinkError(res.error || 'Failed to load member link');
    }
    setIsLinkLoading(false);
  };

  const fetchProfile = async () => {
    if (!id) return;
    setIsLoading(true);
    setError(null);
    setPhotoExpiryNotice(null);

    const res = await getAdminProfile(id);
    if (res.error) {
      setError(res.error);
    } else if (res.data) {
      setData(res.data);
      setStatus(res.data.profile.status);
      setAdminNotes(res.data.profile.admin_notes || '');
      setSelectedPhotoIndex(0);
      if (res.data.profile.status === 'approved') {
        fetchMemberLink(res.data.profile.id);
      }
    }
    setIsLoading(false);
  };

  const fetchIntroductions = async () => {
    if (!id) return;
    setIsIntrosLoading(true);
    setIntrosError(null);
    const res = await getMemberIntroductions(id);
    if (res.data) {
      setEntitlement(res.data.entitlement);
      setIntroductions(res.data.introductions);
    } else if (res.error) {
      setIntrosError(res.error);
    }
    setIsIntrosLoading(false);
  };

  useEffect(() => {
    fetchProfile();
    fetchIntroductions();
  }, [id]);

  const handleWithdrawConfirm = async () => {
    if (!withdrawTarget || isWithdrawing) return;
    setIsWithdrawing(true);
    setWithdrawError(null);
    const res = await withdrawIntroduction(withdrawTarget.id);
    if (res.error) {
      setWithdrawError(
        res.error === 'cannot_withdraw'
          ? 'This introduction can no longer be withdrawn (already responded or withdrawn).'
          : res.error
      );
    } else {
      setWithdrawTarget(null);
      setSaveToast('Introduction withdrawn and credit refunded to member.');
      setTimeout(() => {
        setSaveToast(null);
      }, 3500);
      await fetchIntroductions();
    }
    setIsWithdrawing(false);
  };

  // Handle photo failure / expiration
  const handlePhotoLoadError = () => {
    setPhotoExpiryNotice('Photo links expire after 10 minutes. Refreshing signed image links…');
    // Auto refresh profile to get fresh signed URLs
    fetchProfile();
  };

  const handleCopyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(label);
    setTimeout(() => {
      setCopiedField(null);
    }, 2500);
  };

  const handleStatusChange = (newStatus: ProfileStatus) => {
    setStatus(newStatus);
    setSaveError(null);
  };

  const handleSaveClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'rejected' && data?.profile.status !== 'rejected') {
      setShowRejectModal(true);
    } else {
      performSave();
    }
  };

  const performSave = async () => {
    if (!id || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    setShowRejectModal(false);

    const res = await updateAdminProfile(id, status, adminNotes);

    if (res.error) {
      setSaveError(res.error);
    } else if (res.data) {
      setSaveToast('Profile status and notes updated successfully.');
      setTimeout(() => {
        setSaveToast(null);
      }, 3500);
      if (data) {
        setData({
          ...data,
          profile: {
            ...data.profile,
            status: res.data.status,
            admin_notes: res.data.admin_notes,
          },
        });
      }
      fetchIntroductions();
      if (res.data.status === 'approved') {
        fetchMemberLink(id);
      }
    }
    setIsSaving(false);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-6 bg-stone-200 rounded w-1/4 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-pulse">
          <div className="h-96 bg-white rounded-2xl border border-stone-200 p-6 space-y-4" />
          <div className="lg:col-span-2 h-96 bg-white rounded-2xl border border-stone-200 p-6 space-y-4" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white rounded-2xl p-8 border border-stone-200 text-center space-y-4 shadow-sm">
        <h2 className="font-serif text-xl font-bold text-stone-900">
          Unable to Load Profile
        </h2>
        <p className="text-xs text-stone-600">{error || 'Profile not found.'}</p>
        <div className="pt-2 flex justify-center gap-3">
          <Link
            to="/admin/profiles"
            className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700"
          >
            Back to Profiles
          </Link>
          <button
            type="button"
            onClick={fetchProfile}
            className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { profile, lead, payment, photo_urls } = data;
  const firstName = profile.full_name.trim().split(/\s+/)[0] || 'Member';
  const cleanPhone = lead?.whatsapp ? lead.whatsapp.replace(/[^0-9]/g, '') : '';
  const whatsAppDirectMessage = `Hello ${firstName}, this is the MySoulmates matchmaking desk.`;
  const whatsAppDirectUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(whatsAppDirectMessage)}`
    : '';

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <Link
          to="/admin/profiles"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-950 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to All Profiles</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchProfile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50"
            title="Refresh profile details"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* SUCCESS TOAST */}
      {saveToast && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs font-semibold flex items-center gap-2 shadow-sm animate-fadeIn">
          <Check className="w-4 h-4 text-emerald-700" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* EXPIRY NOTICE */}
      {photoExpiryNotice && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-700 shrink-0" />
          <span>{photoExpiryNotice}</span>
        </div>
      )}

      {/* Main Grid: Left Column (Photos & Contacts), Right Column (Details & Review Form) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ========================================================= */}
        {/* LEFT COLUMN: Photos & Direct Contact Box */}
        {/* ========================================================= */}
        <div className="space-y-6">
          {/* Photos Gallery Card */}
          <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                Photographs ({photo_urls.length})
              </span>
              <span className="text-[11px] text-stone-400 font-mono">
                10-min signed link
              </span>
            </div>

            {photo_urls.length > 0 ? (
              <div className="space-y-3">
                {/* Main Selected Image */}
                <div className="relative aspect-square rounded-xl overflow-hidden bg-stone-100 border border-stone-200 group">
                  <img
                    src={photo_urls[selectedPhotoIndex]}
                    alt={`${profile.full_name} photo ${selectedPhotoIndex + 1}`}
                    onError={handlePhotoLoadError}
                    className="w-full h-full object-cover cursor-pointer"
                    onClick={() => setIsLightBoxOpen(true)}
                  />
                  <button
                    type="button"
                    onClick={() => setIsLightBoxOpen(true)}
                    className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-stone-900/80 hover:bg-stone-950 text-white backdrop-blur-sm shadow-md transition-transform active:scale-95 cursor-pointer"
                    title="Enlarge photograph"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>

                  {/* Previous / Next Overlays */}
                  {photo_urls.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPhotoIndex(
                            (selectedPhotoIndex - 1 + photo_urls.length) % photo_urls.length
                          )
                        }
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-stone-900/60 hover:bg-stone-900 text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPhotoIndex((selectedPhotoIndex + 1) % photo_urls.length)
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-stone-900/60 hover:bg-stone-900 text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                {/* Thumbnails */}
                {photo_urls.length > 1 && (
                  <div className="flex gap-2">
                    {photo_urls.map((url, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedPhotoIndex(idx)}
                        className={`relative w-16 h-16 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                          selectedPhotoIndex === idx
                            ? 'border-rose-900 ring-2 ring-rose-900/20'
                            : 'border-stone-200 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={url}
                          alt={`Thumbnail ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-8 text-center bg-stone-50 rounded-xl border border-dashed border-stone-200 text-stone-400 text-xs">
                No photographs uploaded.
              </div>
            )}
          </div>

          {/* Contact Block Card */}
          <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-sm space-y-4">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider block">
              Matchmaking Contact Block
            </span>

            {/* WhatsApp */}
            {lead?.whatsapp ? (
              <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-emerald-950 font-semibold text-xs">
                    <MessageCircle className="w-4 h-4 text-emerald-600" />
                    <span>WhatsApp Number</span>
                  </div>
                  <span className="text-[10px] font-mono text-emerald-800 bg-white px-2 py-0.5 rounded border border-emerald-200">
                    +{cleanPhone}
                  </span>
                </div>

                <div className="flex gap-2">
                  <a
                    href={whatsAppDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs shadow-sm transition-all"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Open WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => handleCopyText(`+${cleanPhone}`, 'whatsapp')}
                    className="px-3 py-2.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-950 text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer"
                    title="Copy phone number"
                  >
                    {copiedField === 'whatsapp' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-stone-400 italic">
                WhatsApp number not recorded.
              </div>
            )}

            {/* Email */}
            {lead?.email && (
              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2 text-xs">
                <div className="flex items-center justify-between text-stone-600">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Mail className="w-3.5 h-3.5 text-stone-400" />
                    <span>Email Address</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(lead.email!, 'email')}
                    className="text-[11px] font-semibold text-rose-900 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'email' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="font-mono text-stone-900 break-all">{lead.email}</p>
              </div>
            )}

            {/* Plan and Payment Summary */}
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-2 text-xs">
              <div className="flex items-center justify-between text-stone-600 font-semibold border-b border-stone-200 pb-2">
                <div className="flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-stone-500" />
                  <span>Membership Plan</span>
                </div>
                <span className="text-stone-900">
                  {payment?.plan_name || 'Membership'}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-stone-500">Amount Paid:</span>
                <span className="font-serif font-bold text-stone-900">
                  {formatNaira(payment?.amount_ngn)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500">Paid Date:</span>
                <span className="font-mono text-[11px] text-stone-700">
                  {formatLagosDateTime(payment?.paid_at)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* RIGHT COLUMN: Full Profile Details & Status Review */}
        {/* ========================================================= */}
        <div className="lg:col-span-2 space-y-6">
          {/* Header Card with Name & Current Status */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-950">
                  {profile.full_name}
                </h1>
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-stone-100 text-stone-700">
                  {profile.genotype}
                </span>
              </div>
              <p className="text-xs text-stone-500">
                Submitted on {formatLagosDateTime(profile.submitted_at)} (Lagos Time)
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-[10px] font-semibold uppercase text-stone-400 block">
                Current Status
              </span>
              <span className="font-bold text-sm uppercase tracking-wider font-mono text-rose-950">
                {profile.status}
              </span>
            </div>
          </div>

          {/* Personal Details */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <h2 className="font-serif text-lg font-bold text-stone-950 border-b border-stone-100 pb-3">
              Personal Background
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Gender
                </span>
                <span className="font-semibold text-stone-900 capitalize">
                  {profile.gender}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Age
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.age} years old
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Genotype
                </span>
                <span className="font-mono font-bold text-stone-900">
                  {profile.genotype}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  State of Origin
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.state_of_origin}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  State of Residence
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.state_of_residence}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Country
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.country_of_residence}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Religion
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.religion}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Denomination
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.denomination || '—'}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Education
                </span>
                <span className="font-semibold text-stone-900">
                  {profile.education}
                </span>
              </div>

              <div className="col-span-2 sm:col-span-3">
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Occupation / Career Field
                </span>
                <span className="font-semibold text-stone-900 text-sm">
                  {profile.occupation}
                </span>
              </div>
            </div>
          </div>

          {/* Short Bio */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-3">
            <h2 className="font-serif text-lg font-bold text-stone-950 border-b border-stone-100 pb-3">
              About Member (Bio)
            </h2>
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-stone-800 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-sans">
              {profile.bio}
            </div>
          </div>

          {/* Partner Preferences */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <h2 className="font-serif text-lg font-bold text-stone-950 border-b border-stone-100 pb-3">
              Partner Preferences
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Preferred Age Range
                </span>
                <p className="font-semibold text-stone-900">
                  {profile.partner_preferences?.age_min} to{' '}
                  {profile.partner_preferences?.age_max} years
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Faith Requirement
                </span>
                <p className="font-semibold text-stone-900 capitalize">
                  {profile.partner_preferences?.religion_pref === 'same'
                    ? 'Must share same faith'
                    : 'Open to other traditions'}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Genotype Compatibility
                </span>
                <p className="font-semibold text-stone-900">
                  {profile.partner_preferences?.genotype_compatibility_required
                    ? 'Strict Compatibility Required (AS only to AA)'
                    : 'Flexible / Not Required'}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 space-y-1">
                <span className="text-[10px] uppercase font-semibold text-stone-400 block">
                  Location Preference
                </span>
                <p className="font-semibold text-stone-900 capitalize">
                  {profile.partner_preferences?.location_pref}
                </p>
              </div>
            </div>

            {profile.partner_preferences?.notes && (
              <div className="pt-2">
                <span className="text-[10px] uppercase font-semibold text-stone-400 block mb-1">
                  Additional Notes on Desired Partner
                </span>
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-800 leading-relaxed">
                  {profile.partner_preferences.notes}
                </div>
              </div>
            )}
          </div>

          {/* Quiz & Intentionality Summary */}
          {lead?.quiz_answers && (
            <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-3">
              <h2 className="font-serif text-lg font-bold text-stone-950 border-b border-stone-100 pb-3">
                Intentionality Quiz Answers
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {Object.entries(lead.quiz_answers).map(([key, value]) => (
                  <div key={key} className="p-3 rounded-xl bg-stone-50 border border-stone-100">
                    <span className="text-[10px] uppercase font-semibold text-stone-400 block capitalize">
                      {key.replace(/_/g, ' ')}
                    </span>
                    <span className="font-medium text-stone-800">
                      {Array.isArray(value) ? value.join(', ') : String(value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* STAGE 8B: MEMBER LINK & WHATSAPP INVITATION */}
          {/* ========================================================= */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-900 flex items-center justify-center shrink-0">
                  <LinkIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-serif text-lg font-bold text-stone-950">
                    Member Access Link & WhatsApp Invitation
                  </h2>
                  <p className="text-xs text-stone-500">
                    Private token-gated link for viewing introductions and responding
                  </p>
                </div>
              </div>
              {profile.status === 'approved' && !memberLink && (
                <button
                  type="button"
                  onClick={() => fetchMemberLink(profile.id)}
                  disabled={isLinkLoading}
                  className="text-xs text-rose-900 hover:text-rose-950 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLinkLoading ? 'animate-spin' : ''}`} />
                  <span>{isLinkLoading ? 'Generating link...' : 'Generate link'}</span>
                </button>
              )}
            </div>

            {profile.status !== 'approved' ? (
              <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-600 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-stone-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-stone-800">
                    Member access link is disabled until profile is approved.
                  </p>
                  <p className="text-stone-500 mt-0.5">
                    Approve this member&apos;s profile to generate their private access link and dispatch match notifications.
                  </p>
                </div>
              </div>
            ) : isLinkLoading ? (
              <div className="p-6 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-stone-400" />
                <span>Loading member access link...</span>
              </div>
            ) : linkError ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between">
                <span>{linkError}</span>
                <button
                  type="button"
                  onClick={() => fetchMemberLink(profile.id)}
                  className="font-semibold underline cursor-pointer ml-2"
                >
                  Retry
                </button>
              </div>
            ) : memberLink ? (
              <div className="space-y-4">
                {/* Link input + Copy */}
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-600 mb-1">
                    Private Member Access URL
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={memberLink}
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50 text-xs font-mono text-stone-800 select-all"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(memberLink);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2500);
                      }}
                      className="px-4 py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                    </button>
                  </div>
                </div>

                {/* WhatsApp Message Composer */}
                <div className="p-4 rounded-xl bg-[#F0FDF4] border border-emerald-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-950">
                      <MessageCircle className="w-4 h-4 text-emerald-700" />
                      <span>WhatsApp Invitation Message</span>
                    </div>
                    {lead?.whatsapp && (
                      <span className="text-[11px] font-mono text-emerald-800">
                        To: {lead.whatsapp}
                      </span>
                    )}
                  </div>

                  <div className="p-3 bg-white rounded-lg border border-emerald-200 text-xs text-stone-800 font-sans leading-relaxed">
                    Hello {profile.full_name.trim().split(' ')[0]}, you have new introductions on your MySoulmates page: {memberLink} Please keep this link private.
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {lead?.whatsapp ? (
                      <a
                        href={`https://wa.me/${lead.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(
                          `Hello ${profile.full_name.trim().split(' ')[0]}, you have new introductions on your MySoulmates page: ${memberLink} Please keep this link private.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-sm transition-all"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-200" />
                        <span>Open WhatsApp</span>
                        <ExternalLink className="w-3 h-3 text-emerald-200" />
                      </a>
                    ) : (
                      <span className="text-xs text-stone-400 italic">No WhatsApp phone on lead</span>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const msg = `Hello ${profile.full_name.trim().split(' ')[0]}, you have new introductions on your MySoulmates page: ${memberLink} Please keep this link private.`;
                        navigator.clipboard.writeText(msg);
                        setCopiedMessage(true);
                        setTimeout(() => setCopiedMessage(false), 2500);
                      }}
                      className="px-3.5 py-2.5 rounded-xl border border-emerald-300 hover:bg-emerald-100 text-xs font-semibold text-emerald-950 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedMessage ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedMessage ? 'Copied' : 'Copy message'}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* ========================================================= */}
          {/* STAGE 8A: INTRODUCTIONS & CURATED MATCHES */}
          {/* ========================================================= */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-900 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-serif text-xl font-bold text-stone-950">
                    Introductions & Curated Matches
                  </h2>
                  <p className="text-xs text-stone-500">
                    Matchmaker-curated pairings and plan credit allocation
                  </p>
                </div>
              </div>

              <div>
                <Link
                  to={`/admin/profiles/${profile.id}/matches`}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm ${
                    profile.status !== 'approved'
                      ? 'bg-stone-100 text-stone-400 border border-stone-200 cursor-not-allowed pointer-events-none'
                      : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-95'
                  }`}
                >
                  <Compass className="w-4 h-4" />
                  <span>Find matches</span>
                </Link>
              </div>
            </div>

            {/* Entitlement Banner */}
            {entitlement && (
              <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-stone-900 uppercase tracking-wider">
                      {entitlement.plan_name}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        entitlement.is_active
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {entitlement.is_active ? 'Active' : 'Expired'}
                    </span>
                  </div>
                  <div className="text-xs text-stone-500">
                    {entitlement.expires_at ? (
                      <span>Valid until {formatLagosDate(entitlement.expires_at)}</span>
                    ) : (
                      <span>No fixed end date</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-xs text-stone-600 mb-1">
                      <span>Overall Plan Allowance:</span>
                      <span className="font-semibold text-stone-900">
                        {entitlement.limit !== null
                          ? `${entitlement.used} of ${entitlement.limit} used (${entitlement.remaining} remaining)`
                          : `${entitlement.used} used • Unlimited`}
                      </span>
                    </div>
                    {entitlement.limit !== null && (
                      <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all rounded-full ${
                            entitlement.remaining === 0
                              ? 'bg-rose-600'
                              : entitlement.used / entitlement.limit > 0.75
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              (entitlement.used / entitlement.limit) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-stone-600 mb-1">
                      <span>7-Day Window Cap:</span>
                      <span className="font-semibold text-stone-900">
                        {entitlement.weekly_cap !== null
                          ? `${entitlement.used_this_week} of ${entitlement.weekly_cap} this week`
                          : 'No weekly cap'}
                      </span>
                    </div>
                    {entitlement.weekly_cap !== null && (
                      <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all rounded-full ${
                            entitlement.remaining_this_week === 0
                              ? 'bg-amber-600'
                              : 'bg-emerald-600'
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              (entitlement.used_this_week / entitlement.weekly_cap) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Blocked or Warning notices */}
                {entitlement.blocked_reason && (
                  <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      {entitlement.blocked_reason === 'not_approved' &&
                        'Matchmaking paused: Member profile must be approved first.'}
                      {entitlement.blocked_reason === 'membership_expired' &&
                        'Matchmaking paused: Member plan has expired.'}
                      {entitlement.blocked_reason === 'limit_reached' &&
                        'Matchmaking paused: Plan limit reached (0 introductions remaining).'}
                      {entitlement.blocked_reason === 'weekly_cap_reached' && (
                        <>
                          Weekly cap reached ({entitlement.weekly_cap} introductions per 7 days).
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

            {/* Introductions History Table */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                  Introduction History ({introductions.length})
                </h3>
                <button
                  type="button"
                  onClick={fetchIntroductions}
                  disabled={isIntrosLoading}
                  className="text-[11px] text-stone-500 hover:text-stone-800 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${isIntrosLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {introsError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{introsError}</span>
                </div>
              )}

              {isIntrosLoading ? (
                <div className="p-8 text-center text-stone-400 text-xs">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-stone-300" />
                  Loading introductions…
                </div>
              ) : introductions.length === 0 ? (
                <div className="p-8 text-center bg-stone-50 rounded-xl border border-dashed border-stone-200 text-xs text-stone-500">
                  No introductions recorded for this member yet.{' '}
                  {profile.status === 'approved' ? (
                    <Link
                      to={`/admin/profiles/${profile.id}/matches`}
                      className="text-rose-900 font-semibold underline hover:text-rose-950 ml-1"
                    >
                      Find matches now
                    </Link>
                  ) : (
                    <span className="text-stone-400 block mt-1">
                      Approve profile first to unlock curated matches.
                    </span>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-stone-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-stone-50 border-b border-stone-200 text-stone-600 uppercase text-[10px] font-semibold">
                      <tr>
                        <th className="py-3 px-3">Candidate</th>
                        <th className="py-3 px-3">Date Shown</th>
                        <th className="py-3 px-3">Member Status</th>
                        <th className="py-3 px-3">Seen</th>
                        <th className="py-3 px-3">Desk Status</th>
                        <th className="py-3 px-3">Allowance</th>
                        <th className="py-3 px-3">Matchmaker Note</th>
                        <th className="py-3 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {introductions.map((intro) => (
                        <tr key={intro.id} className="hover:bg-stone-50/50">
                          <td className="py-3 px-3 font-medium text-stone-900">
                            <Link
                              to={`/admin/profiles/${intro.candidate_profile_id}`}
                              className="text-rose-900 hover:underline font-semibold"
                            >
                              {intro.candidate_name}
                            </Link>{' '}
                            <span className="text-stone-500">({intro.candidate_age})</span>
                          </td>
                          <td className="py-3 px-3 text-stone-600 whitespace-nowrap">
                            {formatLagosDateTime(intro.shown_at)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                intro.status === 'shown'
                                  ? 'bg-amber-100 text-amber-800'
                                  : intro.status === 'interested'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : intro.status === 'declined'
                                  ? 'bg-rose-100 text-rose-800'
                                  : intro.status === 'withdrawn'
                                  ? 'bg-stone-100 text-stone-500 line-through'
                                  : 'bg-stone-100 text-stone-700'
                              }`}
                            >
                              {intro.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {intro.seen_at ? (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200"
                                title={`Opened on ${formatLagosDateTime(intro.seen_at)}`}
                              >
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>Seen</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-stone-400 font-mono">
                                Not seen yet
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono tracking-wider ${
                                intro.desk_status === 'forwarded'
                                  ? 'bg-blue-100 text-blue-800'
                                  : intro.desk_status === 'dismissed'
                                  ? 'bg-stone-100 text-stone-600'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {intro.desk_status || 'pending'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-stone-600 whitespace-nowrap">
                            {intro.counts_toward_limit ? (
                              <span className="text-emerald-700 font-medium">Counted</span>
                            ) : (
                              <span className="text-stone-400">Refunded</span>
                            )}
                          </td>
                          <td
                            className="py-3 px-3 text-stone-600 max-w-xs truncate"
                            title={intro.admin_note || ''}
                          >
                            {intro.admin_note || '—'}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {intro.status === 'shown' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setWithdrawTarget(intro);
                                  setWithdrawError(null);
                                }}
                                className="text-stone-600 hover:text-rose-700 font-semibold text-[11px] underline cursor-pointer"
                              >
                                Withdraw
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* ========================================================= */}
          {/* REVIEW & STATUS UPDATE FORM */}
          {/* ========================================================= */}
          <form
            onSubmit={handleSaveClick}
            className="bg-white rounded-2xl p-6 border-2 border-stone-300 shadow-md space-y-5"
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-rose-900" />
                <h2 className="font-serif text-xl font-bold text-stone-950">
                  Matchmaker Review & Evaluation
                </h2>
              </div>
              <span className="text-[11px] font-mono text-stone-500">
                Action will be logged
              </span>
            </div>

            {saveError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {/* Status Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                Set Review Decision Status <span className="text-rose-600">*</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'submitted', label: 'Submitted', color: 'amber' },
                  { id: 'approved', label: 'Approved', color: 'emerald' },
                  { id: 'needs_changes', label: 'Needs Changes', color: 'blue' },
                  { id: 'rejected', label: 'Rejected', color: 'stone' },
                ].map((opt) => {
                  const isSelected = status === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleStatusChange(opt.id as ProfileStatus)}
                      className={`py-3 px-3 rounded-xl text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                        isSelected
                          ? opt.id === 'approved'
                            ? 'bg-emerald-800 text-white border-emerald-900 shadow-sm'
                            : opt.id === 'rejected'
                            ? 'bg-stone-800 text-white border-stone-900 shadow-sm'
                            : opt.id === 'needs_changes'
                            ? 'bg-blue-800 text-white border-blue-900 shadow-sm'
                            : 'bg-amber-700 text-white border-amber-800 shadow-sm'
                          : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Admin Notes */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Internal Matchmaker Notes
                </label>
                <span className="text-xs font-mono text-stone-400">
                  {adminNotes.length} / 1000
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={1000}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Private review observations, candidate match compatibility thoughts, follow-up requirements..."
                className="w-full px-4 py-3 rounded-xl border border-stone-200 text-xs sm:text-sm text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
              />
            </div>

            {/* Save Button */}
            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={isSaving}
                className={`py-3 px-6 rounded-xl font-semibold text-xs sm:text-sm shadow-md transition-all cursor-pointer ${
                  isSaving
                    ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                    : 'bg-rose-900 hover:bg-rose-950 text-white active:scale-95'
                }`}
              >
                {isSaving ? 'Saving update...' : 'Save Review Decision'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* ========================================================= */}
      {/* STAGE 6D: DANGER ZONE */}
      {/* ========================================================= */}
      <div className="mt-8 rounded-2xl border-2 border-rose-300 bg-rose-50/40 p-6 sm:p-7 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-800 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 flex-1">
            <h3 className="text-base font-bold text-rose-950 font-serif">Danger Zone</h3>
            <p className="text-xs text-rose-800 leading-relaxed">
              Irreversible administrative operations. Use extreme caution when resetting or deleting member records.
            </p>
          </div>
        </div>

        <div className="mt-6 divide-y divide-rose-200/80">
          {/* Action 1: Reset Profile */}
          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h4 className="text-xs sm:text-sm font-bold text-stone-900">Reset profile</h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                Deletes this submitted profile, preferences, and all {data?.profile?.photo_paths?.length || 0} uploaded photos from storage.
                The lead record and payments are retained. The member will be able to re-fill their confidential profile form from scratch.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowResetModal(true);
                setResetConfirmInput('');
                setResetError(null);
              }}
              className="py-2.5 px-4 rounded-xl border border-rose-400 bg-white hover:bg-rose-50 text-rose-900 text-xs font-semibold shrink-0 transition-colors shadow-sm cursor-pointer"
            >
              Reset Profile
            </button>
          </div>

          {/* Action 2: Delete Person Completely */}
          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h4 className="text-xs sm:text-sm font-bold text-rose-950">Delete person completely</h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                Permanently wipes this member entirely — deleting their lead, submitted profile, photos from storage,
                payments, introduction logs, and mutual matches. This action is permanently irreversible.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenDeleteModal}
              className="py-2.5 px-4 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold shrink-0 transition-colors shadow-sm cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Person Completely</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* FULLSCREEN LIGHTBOX MODAL */}
      {/* ========================================================= */}
      {isLightBoxOpen && photo_urls.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsLightBoxOpen(false)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setIsLightBoxOpen(false)}
              className="absolute -top-10 right-0 p-2 text-white hover:text-amber-300 transition-colors"
            >
              <X className="w-6 h-6" />
            </button>

            {/* Lightbox Image */}
            <img
              src={photo_urls[selectedPhotoIndex]}
              alt={`${profile.full_name} full view`}
              className="max-h-[80vh] max-w-full rounded-xl object-contain shadow-2xl"
            />

            {/* Nav controls */}
            {photo_urls.length > 1 && (
              <div className="mt-4 flex items-center gap-4 text-white text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPhotoIndex(
                      (selectedPhotoIndex - 1 + photo_urls.length) % photo_urls.length
                    )
                  }
                  className="p-2 rounded-full bg-white/20 hover:bg-white/40 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="font-mono">
                  {selectedPhotoIndex + 1} of {photo_urls.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPhotoIndex((selectedPhotoIndex + 1) % photo_urls.length)
                  }
                  className="p-2 rounded-full bg-white/20 hover:bg-white/40 cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* REJECTION CONFIRMATION MODAL */}
      {/* ========================================================= */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-md w-full border border-stone-200 shadow-xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-xl font-bold text-stone-950">
                Confirm Rejection
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                Are you sure you want to mark this candidate&apos;s profile as <strong>rejected</strong>? This will remove the member from active matchmaking proposal pools.
              </p>
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={performSave}
                disabled={isSaving}
                className="flex-1 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-950 text-white text-xs font-semibold"
              >
                {isSaving ? 'Updating...' : 'Yes, Reject Profile'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* WITHDRAW INTRODUCTION CONFIRMATION MODAL */}
      {/* ========================================================= */}
      {withdrawTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-md w-full border border-stone-200 shadow-xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-800 mx-auto flex items-center justify-center">
              <RotateCcw className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-xl font-bold text-stone-950">
                Withdraw Introduction?
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                Are you sure you want to withdraw the introduction of{' '}
                <strong>{withdrawTarget.candidate_name}</strong> to{' '}
                <strong>{profile.full_name}</strong>?
              </p>
              <p className="text-xs text-stone-500 pt-1">
                Withdrawing marks this introduction as withdrawn and returns 1 credit back to the
                member&apos;s plan allowance.
              </p>
            </div>

            {withdrawError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {withdrawError}
              </div>
            )}

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setWithdrawTarget(null);
                  setWithdrawError(null);
                }}
                disabled={isWithdrawing}
                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleWithdrawConfirm}
                disabled={isWithdrawing}
                className="flex-1 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {isWithdrawing && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isWithdrawing ? 'Withdrawing...' : 'Yes, Withdraw'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* STAGE 6D: RESET PROFILE MODAL */}
      {/* ========================================================= */}
      {showResetModal && data && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-md w-full border border-stone-200 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
              <RotateCcw className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-xl font-bold text-stone-950">
                Reset Profile for {data.profile.full_name}?
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                This will delete their profile details, partner preferences, and purge all{' '}
                <strong>{data.profile.photo_paths?.length || 0} photos</strong> from storage.
                Their lead and payment records will be preserved so they can re-enter their profile.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              <strong>Notice:</strong> If storage deletion fails, the database row will NOT be deleted to prevent orphaned records.
            </div>

            {resetError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {resetError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-stone-700">
                Type <span className="font-mono text-rose-900 font-bold">DELETE</span> to confirm:
              </label>
              <input
                type="text"
                value={resetConfirmInput}
                onChange={(e) => setResetConfirmInput(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs font-mono uppercase focus:ring-2 focus:ring-rose-900 focus:outline-none"
              />
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowResetModal(false);
                  setResetConfirmInput('');
                  setResetError(null);
                }}
                disabled={isResetting}
                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                disabled={isResetting || resetConfirmInput.trim() !== 'DELETE'}
                className="flex-1 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                {isResetting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isResetting ? 'Resetting...' : 'Reset Profile'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* STAGE 6D: DELETE PERSON COMPLETELY MODAL */}
      {/* ========================================================= */}
      {showDeleteModal && data && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-lg w-full border border-stone-200 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-900 mx-auto flex items-center justify-center">
              <AlertOctagon className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-xl font-bold text-stone-950">
                Permanently Delete {deletePreview?.first_name || data.profile.full_name}?
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                This will delete every record associated with this person across all systems and storage buckets. This action cannot be reversed.
              </p>
            </div>

            {isDeletePreviewLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-stone-500 text-xs">
                <RefreshCw className="w-6 h-6 animate-spin text-rose-900" />
                <span>Scanning related database rows and storage files...</span>
              </div>
            ) : deletePreview ? (
              <div className="space-y-4">
                {/* Dependency breakdown */}
                <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                    Records marked for deletion:
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-stone-200/60">
                      <span className="text-stone-600">Profiles:</span>
                      <span className="font-bold text-stone-900 font-mono">{deletePreview.counts.profiles}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-stone-200/60">
                      <span className="text-stone-600">Photos in storage:</span>
                      <span className="font-bold text-stone-900 font-mono">{deletePreview.counts.photos}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-stone-200/60">
                      <span className="text-stone-600">Payment records:</span>
                      <span className="font-bold text-stone-900 font-mono">{deletePreview.counts.payments}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-stone-200/60">
                      <span className="text-stone-600">Introductions:</span>
                      <span className="font-bold text-stone-900 font-mono">{deletePreview.counts.introductions}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-stone-200/60">
                      <span className="text-stone-600">Mutual matches:</span>
                      <span className="font-bold text-stone-900 font-mono">{deletePreview.counts.match_pairs}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-stone-200/60">
                      <span className="text-stone-600">Member reports:</span>
                      <span className="font-bold text-stone-900 font-mono">{deletePreview.counts.reports}</span>
                    </div>
                  </div>
                </div>

                {/* Warning: Released match */}
                {deletePreview.in_released_pair && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Active Match Warning:</strong> This member has active mutual matches where contact details were already released to counterparties.
                    </p>
                  </div>
                )}

                {/* Warning: Paid member */}
                {deletePreview.has_paid_payment && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 space-y-2.5 text-xs text-rose-950">
                    <div className="flex items-start gap-2 font-semibold text-rose-900">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>Financial Record Warning: Member has completed payments</span>
                    </div>
                    <p className="text-[11px] text-rose-800 leading-relaxed">
                      Deleting this person erases their transaction records from active reports.
                    </p>
                    <label className="flex items-start gap-2 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includePaidCheckbox}
                        onChange={(e) => setIncludePaidCheckbox(e.target.checked)}
                        className="mt-0.5 rounded border-rose-400 text-rose-900 focus:ring-rose-900"
                      />
                      <span className="text-[11px] font-medium text-rose-900">
                        I confirm I want to delete this person even though they have paid payments.
                      </span>
                    </label>

                    <div className="pt-1.5 space-y-1">
                      <label className="block text-[11px] font-semibold text-rose-900">
                        Type first name (<span className="font-mono font-bold">{deletePreview.first_name}</span>) to confirm:
                      </label>
                      <input
                        type="text"
                        value={deleteNameInput}
                        onChange={(e) => setDeleteNameInput(e.target.value)}
                        placeholder={deletePreview.first_name}
                        className="w-full px-3 py-1.5 rounded-lg border border-rose-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {deleteError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {deleteError}
              </div>
            )}

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteNameInput('');
                  setIncludePaidCheckbox(false);
                  setDeleteError(null);
                }}
                disabled={isDeleting}
                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePerson}
                disabled={
                  isDeleting ||
                  isDeletePreviewLoading ||
                  Boolean(
                    deletePreview?.has_paid_payment &&
                    (!includePaidCheckbox ||
                      deleteNameInput.trim().toLowerCase() !== deletePreview.first_name.trim().toLowerCase())
                  )
                }
                className="flex-1 py-2.5 rounded-xl bg-rose-900 hover:bg-rose-950 disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                {isDeleting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isDeleting ? 'Deleting...' : 'Permanently Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminProfileDetailPage;
