import React, { useState, useEffect, useRef } from 'react';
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
import { AdminMemberAccessPanel } from '../../components/admin/AdminMemberAccessPanel';
import {
  DEFAULT_ADMIN_WHATSAPP_MESSAGE,
  buildWhatsappLink,
  fetchAdminAccessSettings,
  fetchAdminMemberContact,
} from '../../services/access';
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
  // Photos that have already used their one fresh-link retry, and the ones
  // that are permanently unavailable. Keeping this per index is what stops the
  // old endless skeleton ↔ loaded loop.
  const photoRetriedRef = useRef<Record<number, boolean>>({});
  const [photoUnavailable, setPhotoUnavailable] = useState<Record<number, boolean>>({});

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

  // Admin WhatsApp: the best phone on this member, and the editable template.
  const [memberWhatsapp, setMemberWhatsapp] = useState<string | null>(null);
  const [waTemplate, setWaTemplate] = useState(DEFAULT_ADMIN_WHATSAPP_MESSAGE);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const [contact, settings] = await Promise.all([
        fetchAdminMemberContact(id),
        fetchAdminAccessSettings(),
      ]);
      if (cancelled) return;
      setMemberWhatsapp(contact.data?.whatsapp ?? null);
      if (settings.data?.whatsappMessage) setWaTemplate(settings.data.whatsappMessage);
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleOpenDeleteModal = async () => {
    if (!data?.profile?.id) {
      setDeleteError('This profile is still loading. Please try again in a moment.');
      return;
    }
    setShowDeleteModal(true);
    setDeleteNameInput('');
    setIncludePaidCheckbox(false);
    setDeleteError(null);
    setDeletePreview(null);
    setIsDeletePreviewLoading(true);

    // Delete by profile: imported and self-service members have no lead row.
    const res = await getDeletePreview({
      profile_id: data.profile.id,
      lead_id: data.profile.lead_id ?? undefined,
    });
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
      navigate(data.profile.lead_id ? `/admin/leads/${data.profile.lead_id}` : '/admin/profiles');
    }
  };

  const handleConfirmDeletePerson = async () => {
    if (!data?.profile?.id || isDeleting) return;

    const confirmed = window.confirm(
      'Are you sure you want to permanently delete this person? This cannot be undone.'
    );
    if (!confirmed) return;

    setIsDeleting(true);
    setDeleteError(null);

    const res = await deletePerson({
      profile_id: data.profile.id,
      lead_id: data.profile.lead_id ?? undefined,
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

  const fetchProfile = async (options: { silent?: boolean } = {}) => {
    if (!id) return;
    // A silent refresh (fresh photo links) never drops the page back to its
    // skeleton: the profile stays on screen while the links are renewed.
    if (!options.silent) {
      setIsLoading(true);
      setError(null);
      setPhotoExpiryNotice(null);
      photoRetriedRef.current = {};
      setPhotoUnavailable({});
    }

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

  // Handle photo failure / expiration.
  //
  // One retry with a freshly signed URL for this photo only, never a page
  // reload. If the fresh link also fails the photo is genuinely broken, so we
  // say so and stop asking.
  const handlePhotoLoadError = (index: number) => {
    if (!photoRetriedRef.current[index]) {
      photoRetriedRef.current[index] = true;
      setPhotoExpiryNotice('Refreshing this photo link…');
      void fetchProfile({ silent: true }).then(() => {
        setTimeout(() => setPhotoExpiryNotice(null), 1500);
      });
      return;
    }
    setPhotoExpiryNotice(null);
    setPhotoUnavailable((current) => ({ ...current, [index]: true }));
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
        <div className="h-6 bg-hairline rounded w-1/4 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-pulse">
          <div className="h-96 bg-raised rounded-lg border border-hairline p-6 space-y-4" />
          <div className="lg:col-span-2 h-96 bg-raised rounded-lg border border-hairline p-6 space-y-4" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-md mx-auto my-12 bg-raised rounded-lg p-8 border border-hairline text-center space-y-4 shadow-raise">
        <h2 className="font-display text-xl font-bold text-ink">
          Unable to Load Profile
        </h2>
        <p className="text-xs text-ink-muted">{error || 'Profile not found.'}</p>
        <div className="pt-2 flex justify-center gap-3">
          <Link
            to="/admin/profiles"
            className="px-4 py-2 rounded-md border border-hairline text-xs font-semibold text-ink-soft"
          >
            Back to Profiles
          </Link>
          <button
            type="button"
            onClick={() => fetchProfile()}
            className="px-4 py-2 rounded-md bg-ink text-white text-xs font-semibold"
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
          className="inline-flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to All Profiles</span>
        </Link>

        <div className="flex items-center gap-2">
          {(() => {
            const link = buildWhatsappLink({
              phone: memberWhatsapp,
              fullName: profile.full_name,
              template: waTemplate,
            });
            return link ? (
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md bg-trust px-3 py-2 text-xs font-semibold text-white shadow-raise hover:brightness-95"
                title={`WhatsApp ${memberWhatsapp}`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Message on WhatsApp</span>
              </a>
            ) : (
              <span
                className="inline-flex cursor-not-allowed items-center gap-2 rounded-md border border-hairline bg-sunken px-3 py-2 text-xs font-semibold text-ink-faint"
                title="No phone number on this account"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>no number</span>
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => fetchProfile()}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-hairline bg-raised text-xs font-semibold text-ink-soft hover:bg-sunken"
            title="Refresh profile details"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* SUCCESS TOAST */}
      {saveToast && (
        <div className="p-4 rounded-md bg-trust-soft border border-trust-soft text-emerald-950 text-xs font-semibold flex items-center gap-2 shadow-raise animate-fadeIn">
          <Check className="w-4 h-4 text-trust" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* EXPIRY NOTICE */}
      {photoExpiryNotice && (
        <div className="p-4 rounded-md bg-gold-soft border border-gold-line text-gold text-xs flex items-center gap-2">
          <Info className="w-4 h-4 text-gold shrink-0" />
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
          <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-sunken0 uppercase tracking-wider">
                Photographs ({photo_urls.length})
              </span>
              <span className="text-[0.75rem] text-ink-faint font-mono">
                10-min signed link
              </span>
            </div>

            {photo_urls.length > 0 ? (
              <div className="space-y-3">
                {/* Main Selected Image */}
                <div className="relative aspect-square rounded-md overflow-hidden bg-sunken border border-hairline group">
                  {photoUnavailable[selectedPhotoIndex] ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-5 text-center">
                      <AlertTriangle className="h-6 w-6 text-gold" />
                      <p className="text-xs font-semibold text-ink">Photo unavailable</p>
                      <p className="font-mono text-[0.75rem] leading-relaxed text-ink-faint break-all">
                        {profile.photo_paths?.[selectedPhotoIndex] || 'No path stored'}
                      </p>
                      <p className="text-[0.75rem] text-ink-faint">
                        The file could not be opened. The rest of this profile is unaffected.
                      </p>
                    </div>
                  ) : (
                    <img
                      src={photo_urls[selectedPhotoIndex]}
                      alt={`${profile.full_name} photo ${selectedPhotoIndex + 1}`}
                      onError={() => handlePhotoLoadError(selectedPhotoIndex)}
                      className="w-full h-full object-cover cursor-pointer"
                      onClick={() => setIsLightBoxOpen(true)}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setIsLightBoxOpen(true)}
                    className="absolute bottom-2 right-2 p-2 rounded-md bg-ink/80 hover:bg-ink text-white backdrop-blur-sm shadow-raise transition-transform active:scale-95 cursor-pointer"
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
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-ink/60 hover:bg-ink text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPhotoIndex((selectedPhotoIndex + 1) % photo_urls.length)
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-ink/60 hover:bg-ink text-white flex items-center justify-center cursor-pointer"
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
                        className={`relative w-16 h-16 rounded-md overflow-hidden border-2 transition-all cursor-pointer ${
                          selectedPhotoIndex === idx
                            ? 'border-brand ring-2 ring-brand/20'
                            : 'border-hairline opacity-70 hover:opacity-100'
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
              <div className="p-8 text-center bg-sunken rounded-md border border-dashed border-hairline text-ink-faint text-xs">
                No photographs uploaded.
              </div>
            )}
          </div>

          {/* Contact Block Card */}
          <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise space-y-4">
            <span className="text-xs font-semibold text-sunken0 uppercase tracking-wider block">
              Matchmaking Contact Block
            </span>

            {/* WhatsApp */}
            {lead?.whatsapp ? (
              <div className="p-4 rounded-md bg-trust-soft/60 border border-trust-soft space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-950 font-semibold text-xs">
                    <MessageCircle className="w-4 h-4 text-trust" />
                    <span>WhatsApp Number</span>
                  </div>
                  <span className="text-[0.75rem] font-mono text-trust bg-raised px-2 py-1 rounded border border-trust-soft">
                    +{cleanPhone}
                  </span>
                </div>

                <div className="flex gap-2">
                  <a
                    href={whatsAppDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-3 rounded-md bg-trust hover:bg-trust text-white font-semibold text-xs shadow-raise transition-all"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Open WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => handleCopyText(`+${cleanPhone}`, 'whatsapp')}
                    className="px-3 py-3 rounded-md border border-emerald-300 bg-raised hover:bg-trust-soft text-emerald-950 text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer"
                    title="Copy phone number"
                  >
                    {copiedField === 'whatsapp' ? (
                      <Check className="w-4 h-4 text-trust" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-ink-faint italic">
                WhatsApp number not recorded.
              </div>
            )}

            {/* Email */}
            {lead?.email && (
              <div className="p-4 rounded-md bg-sunken border border-hairline space-y-2 text-xs">
                <div className="flex items-center justify-between text-ink-muted">
                  <div className="flex items-center gap-2 font-medium">
                    <Mail className="w-3.5 h-3.5 text-ink-faint" />
                    <span>Email Address</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(lead.email!, 'email')}
                    className="text-[0.75rem] font-semibold text-brand hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {copiedField === 'email' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="font-mono text-ink break-all">{lead.email}</p>
              </div>
            )}

            {/* Plan and Payment Summary */}
            <div className="p-4 rounded-md bg-sunken border border-hairline space-y-2 text-xs">
              <div className="flex items-center justify-between text-ink-muted font-semibold border-b border-hairline pb-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-3.5 h-3.5 text-sunken0" />
                  <span>Membership Plan</span>
                </div>
                <span className="text-ink">
                  {payment?.plan_name || 'Membership'}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-sunken0">Amount Paid:</span>
                <span className="font-display font-bold text-ink">
                  {formatNaira(payment?.amount_ngn)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sunken0">Paid Date:</span>
                <span className="font-mono text-[0.75rem] text-ink-soft">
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
          <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
                  {profile.full_name}
                </h1>
                <span className="text-xs font-mono font-semibold px-2 py-1 rounded bg-sunken text-ink-soft">
                  {profile.genotype}
                </span>
              </div>
              <p className="text-xs text-sunken0">
                Submitted on {formatLagosDateTime(profile.submitted_at)} (Lagos Time)
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-[0.75rem] font-semibold uppercase text-ink-faint block">
                Current Status
              </span>
              <span className="font-bold text-sm uppercase tracking-wider font-mono text-brand-deep">
                {profile.status}
              </span>
            </div>
          </div>

          {/* Manual plan upgrade & password reset */}
          <AdminMemberAccessPanel profileId={profile.id} profileName={profile.full_name} />

          {/* Personal Details */}
          <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-4">
            <h2 className="font-display text-lg font-bold text-ink border-b border-sunken pb-3">
              Personal Background
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Gender
                </span>
                <span className="font-semibold text-ink capitalize">
                  {profile.gender}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Age
                </span>
                <span className="font-semibold text-ink">
                  {profile.age} years old
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Genotype
                </span>
                <span className="font-mono font-bold text-ink">
                  {profile.genotype}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  State of Origin
                </span>
                <span className="font-semibold text-ink">
                  {profile.state_of_origin}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  State of Residence
                </span>
                <span className="font-semibold text-ink">
                  {profile.state_of_residence}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Country
                </span>
                <span className="font-semibold text-ink">
                  {profile.country_of_residence}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Religion
                </span>
                <span className="font-semibold text-ink">
                  {profile.religion}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Denomination
                </span>
                <span className="font-semibold text-ink">
                  {profile.denomination || '—'}
                </span>
              </div>

              <div>
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Education
                </span>
                <span className="font-semibold text-ink">
                  {profile.education}
                </span>
              </div>

              <div className="col-span-2 sm:col-span-3">
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Occupation / Career Field
                </span>
                <span className="font-semibold text-ink text-sm">
                  {profile.occupation}
                </span>
              </div>
            </div>
          </div>

          {/* Short Bio */}
          <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-3">
            <h2 className="font-display text-lg font-bold text-ink border-b border-sunken pb-3">
              About Member (Bio)
            </h2>
            <div className="p-4 rounded-md bg-sunken border border-hairline text-ink-soft text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-sans">
              {profile.bio}
            </div>
          </div>

          {/* Partner Preferences */}
          <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-4">
            <h2 className="font-display text-lg font-bold text-ink border-b border-sunken pb-3">
              Partner Preferences
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-md bg-sunken border border-sunken space-y-1">
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Preferred Age Range
                </span>
                <p className="font-semibold text-ink">
                  {profile.partner_preferences?.age_min} to{' '}
                  {profile.partner_preferences?.age_max} years
                </p>
              </div>

              <div className="p-4 rounded-md bg-sunken border border-sunken space-y-1">
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Faith Requirement
                </span>
                <p className="font-semibold text-ink capitalize">
                  {profile.partner_preferences?.religion_pref === 'same'
                    ? 'Must share same faith'
                    : 'Open to other traditions'}
                </p>
              </div>

              <div className="p-4 rounded-md bg-sunken border border-sunken space-y-1">
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Genotype Compatibility
                </span>
                <p className="font-semibold text-ink">
                  {profile.partner_preferences?.genotype_compatibility_required
                    ? 'Strict Compatibility Required (AS only to AA)'
                    : 'Flexible / Not Required'}
                </p>
              </div>

              <div className="p-4 rounded-md bg-sunken border border-sunken space-y-1">
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block">
                  Location Preference
                </span>
                <p className="font-semibold text-ink capitalize">
                  {profile.partner_preferences?.location_pref}
                </p>
              </div>
            </div>

            {profile.partner_preferences?.notes && (
              <div className="pt-2">
                <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block mb-1">
                  Additional Notes on Desired Partner
                </span>
                <div className="p-4 rounded-md bg-sunken border border-hairline text-xs text-ink-soft leading-relaxed">
                  {profile.partner_preferences.notes}
                </div>
              </div>
            )}
          </div>

          {/* Quiz & Intentionality Summary */}
          {lead?.quiz_answers && (
            <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-3">
              <h2 className="font-display text-lg font-bold text-ink border-b border-sunken pb-3">
                Intentionality Quiz Answers
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {Object.entries(lead.quiz_answers).map(([key, value]) => (
                  <div key={key} className="p-3 rounded-md bg-sunken border border-sunken">
                    <span className="text-[0.75rem] uppercase font-semibold text-ink-faint block capitalize">
                      {key.replace(/_/g, ' ')}
                    </span>
                    <span className="font-medium text-ink-soft">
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
          <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-sunken pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-md bg-gold-soft text-gold flex items-center justify-center shrink-0">
                  <LinkIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-ink">
                    Member Access Link & WhatsApp Invitation
                  </h2>
                  <p className="text-xs text-sunken0">
                    Private token-gated link for viewing introductions and responding
                  </p>
                </div>
              </div>
              {profile.status === 'approved' && !memberLink && (
                <button
                  type="button"
                  onClick={() => fetchMemberLink(profile.id)}
                  disabled={isLinkLoading}
                  className="text-xs text-brand hover:text-brand-deep font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLinkLoading ? 'animate-spin' : ''}`} />
                  <span>{isLinkLoading ? 'Generating link...' : 'Generate link'}</span>
                </button>
              )}
            </div>

            {profile.status !== 'approved' ? (
              <div className="p-4 rounded-md bg-sunken border border-hairline text-xs text-ink-muted flex items-start gap-3">
                <Info className="w-4 h-4 text-ink-faint shrink-0 mt-1" />
                <div>
                  <p className="font-medium text-ink-soft">
                    Member access link is disabled until profile is approved.
                  </p>
                  <p className="text-sunken0 mt-1">
                    Approve this member&apos;s profile to generate their private access link and dispatch match notifications.
                  </p>
                </div>
              </div>
            ) : isLinkLoading ? (
              <div className="p-6 text-center text-xs text-sunken0 flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-ink-faint" />
                <span>Loading member access link...</span>
              </div>
            ) : linkError ? (
              <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-xs text-brand flex items-center justify-between">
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
                  <label className="block text-[0.75rem] font-semibold uppercase tracking-wider text-ink-muted mb-1">
                    Private Member Access URL
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={memberLink}
                      className="flex-1 px-4 py-3 rounded-md border border-hairline bg-sunken text-xs font-mono text-ink-soft select-all"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(memberLink);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2500);
                      }}
                      className="px-4 py-3 rounded-md border border-hairline hover:bg-sunken text-xs font-semibold text-ink-soft flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-trust" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                    </button>
                  </div>
                </div>

                {/* WhatsApp Message Composer */}
                <div className="p-4 rounded-md bg-[#F0FDF4] border border-trust-soft/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-950">
                      <MessageCircle className="w-4 h-4 text-trust" />
                      <span>WhatsApp Invitation Message</span>
                    </div>
                    {lead?.whatsapp && (
                      <span className="text-[0.75rem] font-mono text-trust">
                        To: {lead.whatsapp}
                      </span>
                    )}
                  </div>

                  <div className="p-3 bg-raised rounded-md border border-trust-soft text-xs text-ink-soft font-sans leading-relaxed">
                    Hello {profile.full_name.trim().split(' ')[0]}, you have new introductions on your MySoulmates page: {memberLink} Please keep this link private.
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {lead?.whatsapp ? (
                      <a
                        href={`https://wa.me/${lead.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(
                          `Hello ${profile.full_name.trim().split(' ')[0]}, you have new introductions on your MySoulmates page: ${memberLink} Please keep this link private.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-3 rounded-md bg-trust hover:bg-trust text-white text-xs font-semibold shadow-raise transition-all"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-trust-soft" />
                        <span>Open WhatsApp</span>
                        <ExternalLink className="w-3 h-3 text-trust-soft" />
                      </a>
                    ) : (
                      <span className="text-xs text-ink-faint italic">No WhatsApp phone on lead</span>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const msg = `Hello ${profile.full_name.trim().split(' ')[0]}, you have new introductions on your MySoulmates page: ${memberLink} Please keep this link private.`;
                        navigator.clipboard.writeText(msg);
                        setCopiedMessage(true);
                        setTimeout(() => setCopiedMessage(false), 2500);
                      }}
                      className="px-4 py-3 rounded-md border border-emerald-300 hover:bg-trust-soft text-xs font-semibold text-emerald-950 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      {copiedMessage ? <Check className="w-3.5 h-3.5 text-trust" /> : <Copy className="w-3.5 h-3.5" />}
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
          <div className="bg-raised rounded-lg p-6 border border-hairline shadow-raise space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sunken pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-md bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-ink">
                    Introductions & Curated Matches
                  </h2>
                  <p className="text-xs text-sunken0">
                    Matchmaker-curated pairings and plan credit allocation
                  </p>
                </div>
              </div>

              <div>
                <Link
                  to={`/admin/profiles/${profile.id}/matches`}
                  className={`inline-flex items-center gap-2 px-4 py-3 rounded-md text-xs font-bold transition-all shadow-raise ${
                    profile.status !== 'approved'
                      ? 'bg-sunken text-ink-faint border border-hairline cursor-not-allowed pointer-events-none'
                      : 'bg-brand hover:bg-brand-deep text-white active:scale-95'
                  }`}
                >
                  <Compass className="w-4 h-4" />
                  <span>Find matches</span>
                </Link>
              </div>
            </div>

            {/* Entitlement Banner */}
            {entitlement && (
              <div className="bg-sunken border border-hairline rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-ink uppercase tracking-wider">
                      {entitlement.plan_name}
                    </span>
                    <span
                      className={`text-[0.75rem] font-semibold px-2 py-1 rounded-full ${
                        entitlement.is_active
                          ? 'bg-trust-soft text-trust'
                          : 'bg-brand-soft text-brand'
                      }`}
                    >
                      {entitlement.is_active ? 'Active' : 'Expired'}
                    </span>
                  </div>
                  <div className="text-xs text-sunken0">
                    {entitlement.expires_at ? (
                      <span>Valid until {formatLagosDate(entitlement.expires_at)}</span>
                    ) : (
                      <span>No fixed end date</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-xs text-ink-muted mb-1">
                      <span>Overall Plan Allowance:</span>
                      <span className="font-semibold text-ink">
                        {entitlement.limit !== null
                          ? `${entitlement.used} of ${entitlement.limit} used (${entitlement.remaining} remaining)`
                          : `${entitlement.used} used • Unlimited`}
                      </span>
                    </div>
                    {entitlement.limit !== null && (
                      <div className="w-full h-2 bg-hairline rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all rounded-full ${
                            entitlement.remaining === 0
                              ? 'bg-brand'
                              : entitlement.used / entitlement.limit > 0.75
                              ? 'bg-gold-soft0'
                              : 'bg-trust'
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
                    <div className="flex items-center justify-between text-xs text-ink-muted mb-1">
                      <span>7-Day Window Cap:</span>
                      <span className="font-semibold text-ink">
                        {entitlement.weekly_cap !== null
                          ? `${entitlement.used_this_week} of ${entitlement.weekly_cap} this week`
                          : 'No weekly cap'}
                      </span>
                    </div>
                    {entitlement.weekly_cap !== null && (
                      <div className="w-full h-2 bg-hairline rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all rounded-full ${
                            entitlement.remaining_this_week === 0
                              ? 'bg-amber-600'
                              : 'bg-trust'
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
                  <div className="mt-2 p-3 rounded-md bg-gold-soft border border-gold-line text-gold text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-gold shrink-0" />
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
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-soft">
                  Introduction History ({introductions.length})
                </h3>
                <button
                  type="button"
                  onClick={fetchIntroductions}
                  disabled={isIntrosLoading}
                  className="text-[0.75rem] text-sunken0 hover:text-ink-soft flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${isIntrosLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {introsError && (
                <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-brand shrink-0" />
                  <span>{introsError}</span>
                </div>
              )}

              {isIntrosLoading ? (
                <div className="p-8 text-center text-ink-faint text-xs">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-hairline-strong" />
                  Loading introductions…
                </div>
              ) : introductions.length === 0 ? (
                <div className="p-8 text-center bg-sunken rounded-md border border-dashed border-hairline text-xs text-sunken0">
                  No introductions recorded for this member yet.{' '}
                  {profile.status === 'approved' ? (
                    <Link
                      to={`/admin/profiles/${profile.id}/matches`}
                      className="text-brand font-semibold underline hover:text-brand-deep ml-1"
                    >
                      Find matches now
                    </Link>
                  ) : (
                    <span className="text-ink-faint block mt-1">
                      Approve profile first to unlock curated matches.
                    </span>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border border-hairline">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-sunken border-b border-hairline text-ink-muted uppercase text-[0.75rem] font-semibold">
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
                    <tbody className="divide-y divide-sunken">
                      {introductions.map((intro) => (
                        <tr key={intro.id} className="hover:bg-sunken/50">
                          <td className="py-3 px-3 font-medium text-ink">
                            <Link
                              to={`/admin/profiles/${intro.candidate_profile_id}`}
                              className="text-brand hover:underline font-semibold"
                            >
                              {intro.candidate_name}
                            </Link>{' '}
                            <span className="text-sunken0">({intro.candidate_age})</span>
                          </td>
                          <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                            {formatLagosDateTime(intro.shown_at)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-1 rounded-full text-[0.75rem] font-bold uppercase tracking-wider ${
                                intro.status === 'shown'
                                  ? 'bg-gold-soft text-gold'
                                  : intro.status === 'interested'
                                  ? 'bg-trust-soft text-trust'
                                  : intro.status === 'declined'
                                  ? 'bg-brand-soft text-brand'
                                  : intro.status === 'withdrawn'
                                  ? 'bg-sunken text-sunken0 line-through'
                                  : 'bg-sunken text-ink-soft'
                              }`}
                            >
                              {intro.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {intro.seen_at ? (
                              <span
                                className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-trust bg-trust-soft px-2 py-1 rounded-sm border border-trust-soft"
                                title={`Opened on ${formatLagosDateTime(intro.seen_at)}`}
                              >
                                <Check className="w-3 h-3 text-trust" />
                                <span>Seen</span>
                              </span>
                            ) : (
                              <span className="text-[0.75rem] text-ink-faint font-mono">
                                Not seen yet
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-1 rounded text-[0.75rem] font-bold uppercase font-mono tracking-wider ${
                                intro.desk_status === 'forwarded'
                                  ? 'bg-blue-100 text-blue-800'
                                  : intro.desk_status === 'dismissed'
                                  ? 'bg-sunken text-ink-muted'
                                  : 'bg-gold-soft text-gold'
                              }`}
                            >
                              {intro.desk_status || 'pending'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                            {intro.counts_toward_limit ? (
                              <span className="text-trust font-medium">Counted</span>
                            ) : (
                              <span className="text-ink-faint">Refunded</span>
                            )}
                          </td>
                          <td
                            className="py-3 px-3 text-ink-muted max-w-xs truncate"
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
                                className="text-ink-muted hover:text-brand font-semibold text-[0.75rem] underline cursor-pointer"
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
            className="bg-raised rounded-lg p-6 border-2 border-hairline-strong shadow-raise space-y-6"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-brand" />
                <h2 className="font-display text-xl font-bold text-ink">
                  Matchmaker Review & Evaluation
                </h2>
              </div>
              <span className="text-[0.75rem] font-mono text-sunken0">
                Action will be logged
              </span>
            </div>

            {saveError && (
              <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-brand text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-brand shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {/* Status Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft">
                Set Review Decision Status <span className="text-brand">*</span>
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
                      className={`py-3 px-3 rounded-md text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                        isSelected
                          ? opt.id === 'approved'
                            ? 'bg-trust text-white border-trust shadow-raise'
                            : opt.id === 'rejected'
                            ? 'bg-ink-soft text-white border-ink shadow-raise'
                            : opt.id === 'needs_changes'
                            ? 'bg-blue-800 text-white border-blue-900 shadow-raise'
                            : 'bg-gold text-white border-gold shadow-raise'
                          : 'bg-sunken text-ink-soft border-hairline hover:bg-sunken'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Admin Notes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-soft">
                  Internal Matchmaker Notes
                </label>
                <span className="text-xs font-mono text-ink-faint">
                  {adminNotes.length} / 1000
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={1000}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Private review observations, candidate match compatibility thoughts, follow-up requirements..."
                className="w-full px-4 py-3 rounded-md border border-hairline text-xs sm:text-sm text-ink bg-sunken/50 focus:bg-raised focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </div>

            {/* Save Button */}
            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={isSaving}
                className={`py-3 px-6 rounded-md font-semibold text-xs sm:text-sm shadow-raise transition-all cursor-pointer ${
                  isSaving
                    ? 'bg-hairline-strong text-sunken0 cursor-not-allowed'
                    : 'bg-brand hover:bg-brand-deep text-white active:scale-95'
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
      <div className="mt-8 rounded-lg border-2 border-brand-line bg-brand-soft/40 p-6 sm:p-6 shadow-raise">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-md bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 flex-1">
            <h3 className="text-base font-bold text-brand-deep font-display">Danger Zone</h3>
            <p className="text-xs text-brand leading-relaxed">
              Irreversible administrative operations. Use extreme caution when resetting or deleting member records.
            </p>
          </div>
        </div>

        <div className="mt-6 divide-y divide-brand-line/80">
          {/* Action 1: Reset Profile */}
          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h4 className="text-xs sm:text-sm font-bold text-ink">Reset profile</h4>
              <p className="text-xs text-ink-muted leading-relaxed">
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
              className="py-3 px-4 rounded-md border border-brand-line bg-raised hover:bg-brand-soft text-brand text-xs font-semibold shrink-0 transition-colors shadow-raise cursor-pointer"
            >
              Reset Profile
            </button>
          </div>

          {/* Action 2: Delete Person Completely */}
          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h4 className="text-xs sm:text-sm font-bold text-brand-deep">Delete person completely</h4>
              <p className="text-xs text-ink-muted leading-relaxed">
                Permanently wipes this member entirely — deleting their lead, submitted profile, photos from storage,
                payments, introduction logs, and mutual matches. Their login is removed too, so the same email
                and WhatsApp number can register again. This action is permanently irreversible.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenDeleteModal}
              className="py-3 px-4 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold shrink-0 transition-colors shadow-raise cursor-pointer flex items-center gap-2"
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
            className="relative max-w-4xl max-h-[90svh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setIsLightBoxOpen(false)}
              className="absolute -top-10 right-0 p-2 text-white hover:text-gold-soft transition-colors"
            >
              <X className="w-6 h-6" />
            </button>

            {/* Lightbox Image */}
            <img
              src={photo_urls[selectedPhotoIndex]}
              alt={`${profile.full_name} full view`}
              className="max-h-[80svh] max-w-full rounded-md object-contain shadow-2xl"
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
                  className="p-2 rounded-full bg-raised/20 hover:bg-raised/40 cursor-pointer"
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
                  className="p-2 rounded-full bg-raised/20 hover:bg-raised/40 cursor-pointer"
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
          <div className="bg-raised rounded-lg p-6 sm:p-6 max-w-md w-full border border-hairline shadow-lift space-y-4">
            <div className="w-12 h-12 rounded-full bg-brand-soft text-brand mx-auto flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-xl font-bold text-ink">
                Confirm Rejection
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                Are you sure you want to mark this candidate&apos;s profile as <strong>rejected</strong>? This will remove the member from active matchmaking proposal pools.
              </p>
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="flex-1 py-3 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={performSave}
                disabled={isSaving}
                className="flex-1 py-3 rounded-md bg-ink hover:bg-ink text-white text-xs font-semibold"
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
          <div className="bg-raised rounded-lg p-6 sm:p-6 max-w-md w-full border border-hairline shadow-lift space-y-4">
            <div className="w-12 h-12 rounded-full bg-gold-soft text-gold mx-auto flex items-center justify-center">
              <RotateCcw className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-xl font-bold text-ink">
                Withdraw Introduction?
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                Are you sure you want to withdraw the introduction of{' '}
                <strong>{withdrawTarget.candidate_name}</strong> to{' '}
                <strong>{profile.full_name}</strong>?
              </p>
              <p className="text-xs text-sunken0 pt-1">
                Withdrawing marks this introduction as withdrawn and returns 1 credit back to the
                member&apos;s plan allowance.
              </p>
            </div>

            {withdrawError && (
              <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs">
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
                className="flex-1 py-3 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleWithdrawConfirm}
                disabled={isWithdrawing}
                className="flex-1 py-3 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold flex items-center justify-center gap-2"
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
          <div className="bg-raised rounded-lg p-6 sm:p-6 max-w-md w-full border border-hairline shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-brand-soft text-brand mx-auto flex items-center justify-center">
              <RotateCcw className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-xl font-bold text-ink">
                Reset Profile for {data.profile.full_name}?
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                This will delete their profile details, partner preferences, and purge all{' '}
                <strong>{data.profile.photo_paths?.length || 0} photos</strong> from storage.
                Their lead and payment records will be preserved so they can re-enter their profile.
              </p>
            </div>

            <div className="p-3 rounded-md bg-gold-soft border border-gold-line text-gold text-xs">
              <strong>Notice:</strong> If storage deletion fails, the database row will NOT be deleted to prevent orphaned records.
            </div>

            {resetError && (
              <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs">
                {resetError}
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ink-soft">
                Type <span className="font-mono text-brand font-bold">DELETE</span> to confirm:
              </label>
              <input
                type="text"
                value={resetConfirmInput}
                onChange={(e) => setResetConfirmInput(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 rounded-md border border-hairline-strong text-xs font-mono uppercase focus:ring-2 focus:ring-brand focus:outline-none"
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
                className="flex-1 py-3 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                disabled={isResetting || resetConfirmInput.trim() !== 'DELETE'}
                className="flex-1 py-3 rounded-md bg-brand hover:bg-brand-deep disabled:bg-hairline disabled:text-ink-faint text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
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
          <div className="bg-raised rounded-lg p-6 sm:p-6 max-w-lg w-full border border-hairline shadow-2xl space-y-4 max-h-[90svh] overflow-y-auto">
            <div className="w-12 h-12 rounded-full bg-brand-soft text-brand mx-auto flex items-center justify-center">
              <AlertOctagon className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-display text-xl font-bold text-ink">
                Permanently Delete {deletePreview?.first_name || data.profile.full_name}?
              </h3>
              <p className="text-xs text-ink-muted leading-relaxed">
                This will delete every record associated with this person across all systems and storage buckets. This action cannot be reversed.
              </p>
            </div>

            {isDeletePreviewLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-sunken0 text-xs">
                <RefreshCw className="w-6 h-6 animate-spin text-brand" />
                <span>Scanning related database rows and storage files...</span>
              </div>
            ) : deletePreview ? (
              <div className="space-y-4">
                {/* Dependency breakdown */}
                <div className="rounded-md border border-hairline bg-sunken/70 p-4 space-y-2">
                  <div className="text-[0.75rem] font-bold uppercase tracking-wider text-sunken0">
                    Records marked for deletion:
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-hairline/60">
                      <span className="text-ink-muted">Profiles:</span>
                      <span className="font-bold text-ink font-mono">{deletePreview.counts.profiles}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-hairline/60">
                      <span className="text-ink-muted">Photos in storage:</span>
                      <span className="font-bold text-ink font-mono">{deletePreview.counts.photos}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-hairline/60">
                      <span className="text-ink-muted">Payment records:</span>
                      <span className="font-bold text-ink font-mono">{deletePreview.counts.payments}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-hairline/60">
                      <span className="text-ink-muted">Introductions:</span>
                      <span className="font-bold text-ink font-mono">{deletePreview.counts.introductions}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-hairline/60">
                      <span className="text-ink-muted">Mutual matches:</span>
                      <span className="font-bold text-ink font-mono">{deletePreview.counts.match_pairs}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-hairline/60">
                      <span className="text-ink-muted">Member reports:</span>
                      <span className="font-bold text-ink font-mono">{deletePreview.counts.reports}</span>
                    </div>
                  </div>
                </div>

                {/* Warning: Released match */}
                {deletePreview.in_released_pair && (
                  <div className="p-3 rounded-md bg-gold-soft border border-gold text-gold text-xs flex items-start gap-3">
                    <AlertTriangle className="w-4 h-4 text-gold shrink-0 mt-1" />
                    <p className="leading-relaxed">
                      <strong>Active Match Warning:</strong> This member has active mutual matches where contact details were already released to counterparties.
                    </p>
                  </div>
                )}

                {/* Warning: Paid member */}
                {deletePreview.has_paid_payment && (
                  <div className="p-4 rounded-md bg-brand-soft border border-brand-line space-y-3 text-xs text-brand-deep">
                    <div className="flex items-start gap-2 font-semibold text-brand">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-1" />
                      <span>Financial Record Warning: Member has completed payments</span>
                    </div>
                    <p className="text-[0.75rem] text-brand leading-relaxed">
                      Deleting this person erases their transaction records from active reports.
                    </p>
                    <label className="flex items-start gap-2 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includePaidCheckbox}
                        onChange={(e) => setIncludePaidCheckbox(e.target.checked)}
                        className="mt-1 rounded border-brand-line text-brand focus:ring-brand"
                      />
                      <span className="text-[0.75rem] font-medium text-brand">
                        I confirm I want to delete this person even though they have paid payments.
                      </span>
                    </label>

                    <div className="pt-2 space-y-1">
                      <label className="block text-[0.75rem] font-semibold text-brand">
                        Type first name (<span className="font-mono font-bold">{deletePreview.first_name}</span>) to confirm:
                      </label>
                      <input
                        type="text"
                        value={deleteNameInput}
                        onChange={(e) => setDeleteNameInput(e.target.value)}
                        placeholder={deletePreview.first_name}
                        className="w-full px-3 py-2 rounded-md border border-brand-line text-xs bg-raised focus:outline-none focus:ring-2 focus:ring-brand font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {deleteError && (
              <div className="p-3 rounded-md bg-brand-soft border border-brand-line text-brand text-xs">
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
                className="flex-1 py-3 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold"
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
                className="flex-1 py-3 rounded-md bg-brand hover:bg-brand-deep disabled:bg-hairline disabled:text-ink-faint text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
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
