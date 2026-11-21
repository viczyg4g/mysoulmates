import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Copy,
  Check,
  MessageCircle,
  ExternalLink,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  Shield,
  User,
  Heart,
  Calendar,
  CreditCard,
  FileCheck2,
  Send,
  Lock,
  Tag,
  Info,
  Trash2,
  AlertOctagon
} from 'lucide-react';
import {
  getAdminLead,
  updateLeadFollowup,
  getLeadAccessLink,
  getDeletePreview,
  deletePerson
} from '../../services/adminService';
import { formatLagosDateTime, formatLagosDate, formatNaira } from '../../utils/format';
import { LeadDetailResult, FollowupStatus, DeletePreviewResult } from '../../types/admin';

export const AdminLeadDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [leadData, setLeadData] = useState<LeadDetailResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Follow-up form state
  const [status, setStatus] = useState<FollowupStatus>('new');
  const [notes, setNotes] = useState<string>('');
  const [isSavingFollowup, setIsSavingFollowup] = useState(false);
  const [followupSaveMessage, setFollowupSaveMessage] = useState<string | null>(null);

  // Message composer state
  const [selectedTemplate, setSelectedTemplate] = useState<'intro' | 'plans' | 'profile'>('intro');
  const [messageText, setMessageText] = useState<string>('');
  const [hasOpenedWhatsApp, setHasOpenedWhatsApp] = useState(false);
  const [isMarkingContacted, setIsMarkingContacted] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Access link state for Template C
  const [accessLink, setAccessLink] = useState<string | null>(null);
  const [isLoadingAccessLink, setIsLoadingAccessLink] = useState(false);
  const [accessLinkError, setAccessLinkError] = useState<string | null>(null);

  // Stage 6D: Danger Zone State
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteNameInput, setDeleteNameInput] = useState('');
  const [includePaidCheckbox, setIncludePaidCheckbox] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePreview, setDeletePreview] = useState<DeletePreviewResult | null>(null);
  const [isDeletePreviewLoading, setIsDeletePreviewLoading] = useState(false);

  const handleOpenDeleteModal = async () => {
    if (!id) return;
    setShowDeleteModal(true);
    setDeleteNameInput('');
    setIncludePaidCheckbox(false);
    setDeleteError(null);
    setIsDeletePreviewLoading(true);

    const res = await getDeletePreview(id);
    if (res.error) {
      setDeleteError(res.error);
    } else if (res.data) {
      setDeletePreview(res.data);
    }
    setIsDeletePreviewLoading(false);
  };

  const handleConfirmDeletePerson = async () => {
    if (!id || isDeleting) return;

    const confirmed = window.confirm(
      'Are you sure you want to permanently delete this person? This cannot be undone.'
    );
    if (!confirmed) return;

    setIsDeleting(true);
    setDeleteError(null);

    const res = await deletePerson({
      lead_id: id,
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
      navigate('/admin/leads');
    }
  };

  const fetchLead = async () => {
    if (!id) return;
    setIsLoading(true);
    setError(null);
    const res = await getAdminLead(id);

    if (res.error) {
      setError(res.error);
    } else if (res.data) {
      setLeadData(res.data);
      setStatus(res.data.followup.status);
      setNotes(res.data.followup.notes || '');

      // Initialize default message template
      initializeTemplate('intro', res.data, null);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchLead();
  }, [id]);

  const getFirstName = (fullName: string) => {
    return fullName.trim().split(/\s+/)[0] || fullName;
  };

  const initializeTemplate = (
    tmpl: 'intro' | 'plans' | 'profile',
    data: LeadDetailResult,
    customFormLink: string | null
  ) => {
    const firstName = getFirstName(data.lead.full_name);
    const siteUrl = window.location.origin;

    if (tmpl === 'intro') {
      setMessageText(
        `Hello ${firstName}, this is the MySoulmates matchmaking desk. You started your registration a little while ago. If you have any question about how it works or about the plans, I am happy to help.`
      );
    } else if (tmpl === 'plans') {
      setMessageText(
        `Hello ${firstName}, thank you for answering our readiness questions. You can choose a plan and continue whenever you are ready here: ${siteUrl}`
      );
    } else if (tmpl === 'profile') {
      const link = customFormLink || '{form_link}';
      setMessageText(
        `Hello ${firstName}, your MySoulmates payment is confirmed. Please complete your confidential profile here: ${link}`
      );
    }
  };

  const handleTemplateChange = (tmpl: 'intro' | 'plans' | 'profile') => {
    setSelectedTemplate(tmpl);
    if (leadData) {
      initializeTemplate(tmpl, leadData, accessLink);
    }
  };

  const handleFetchAccessLink = async () => {
    if (!id) return;
    setIsLoadingAccessLink(true);
    setAccessLinkError(null);

    const res = await getLeadAccessLink(id);
    if (res.error) {
      setAccessLinkError(
        res.error === 'not_available'
          ? 'Access link unavailable: Lead has no verified payment or already completed the profile.'
          : res.error
      );
    } else if (res.data?.link) {
      setAccessLink(res.data.link);
      if (leadData) {
        initializeTemplate('profile', leadData, res.data.link);
      }
    }
    setIsLoadingAccessLink(false);
  };

  const handleSaveFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || isSavingFollowup) return;

    setIsSavingFollowup(true);
    setFollowupSaveMessage(null);

    const res = await updateLeadFollowup({
      lead_id: id,
      status,
      notes,
      mark_contacted: false,
    });

    if (res.error) {
      setFollowupSaveMessage(`Error: ${res.error}`);
    } else if (res.data?.followup) {
      setLeadData((prev) =>
        prev
          ? {
              ...prev,
              followup: res.data!.followup,
            }
          : prev
      );
      setFollowupSaveMessage('Follow-up record saved.');
      setTimeout(() => setFollowupSaveMessage(null), 3000);
    }
    setIsSavingFollowup(false);
  };

  const handleMarkContacted = async () => {
    if (!id || isMarkingContacted) return;

    setIsMarkingContacted(true);

    const res = await updateLeadFollowup({
      lead_id: id,
      status,
      notes,
      mark_contacted: true,
    });

    if (res.error) {
      alert(`Could not mark contacted: ${res.error}`);
    } else if (res.data?.followup) {
      setLeadData((prev) =>
        prev
          ? {
              ...prev,
              followup: res.data!.followup,
            }
          : prev
      );
      setStatus(res.data.followup.status);
      setHasOpenedWhatsApp(false);
    }
    setIsMarkingContacted(false);
  };

  const handleOpenWhatsApp = () => {
    if (!leadData) return;
    const cleanNumber = leadData.lead.whatsapp.replace(/[^0-9]/g, '');
    const encoded = encodeURIComponent(messageText);
    const waUrl = `https://wa.me/${cleanNumber}?text=${encoded}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    setHasOpenedWhatsApp(true);
  };

  const handleCopyMessage = () => {
    navigator.clipboard.writeText(messageText);
    setCopiedMessage(true);
    setTimeout(() => setCopiedMessage(false), 2000);
  };

  const handleCopyPhone = () => {
    if (!leadData) return;
    navigator.clipboard.writeText(leadData.lead.whatsapp);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const handleCopyEmail = () => {
    if (!leadData?.lead.email) return;
    navigator.clipboard.writeText(leadData.lead.email);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl p-12 border border-stone-200 shadow-sm text-center space-y-4">
        <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs text-stone-500 font-medium">Loading lead details and history…</p>
      </div>
    );
  }

  if (error || !leadData) {
    return (
      <div className="bg-white rounded-2xl p-8 border border-rose-200 shadow-sm text-center space-y-4 max-w-lg mx-auto">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-800 mx-auto flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="font-serif text-lg font-bold text-stone-900">Lead Record Unavailable</h3>
        <p className="text-xs sm:text-sm text-stone-600">{error || 'Lead not found.'}</p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link
            to="/admin/leads"
            className="px-4 py-2 rounded-xl border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-50"
          >
            Back to Leads
          </Link>
          <button
            type="button"
            onClick={fetchLead}
            className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-950"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { lead, followup, payments, profile_submitted } = leadData;
  const isNotInterested = followup.status === 'not_interested';
  const hasPaid = lead.status === 'paid' || lead.status === 'profile_submitted';

  return (
    <div className="space-y-6">
      {/* Top Bar with Navigation */}
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/admin/leads"
          className="inline-flex items-center gap-2 text-xs font-semibold text-stone-600 hover:text-stone-950 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to All Leads</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchLead}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-white bg-stone-50 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* WARNING NOTICES */}
      {isNotInterested && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-700 shrink-0" />
          <div>
            <p className="font-bold">Marked Not Interested</p>
            <p className="text-[11px] text-rose-800 mt-0.5">
              Do not contact again. Outreach via WhatsApp is disabled.
            </p>
          </div>
        </div>
      )}

      {followup.contact_count >= 3 && !isNotInterested && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
          <div>
            <p className="font-bold">Contacted {followup.contact_count} times</p>
            <p className="text-[11px] text-amber-800 mt-0.5">
              Lead has been contacted 3 or more times. Consider stopping outreach to respect their privacy.
            </p>
          </div>
        </div>
      )}

      {/* MAIN TWO-COLUMN DESK LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT COLUMN (2 Cols): Contact, Quiz, Payments, Campaign */}
        <div className="lg:col-span-2 space-y-6">
          {/* Card 1: Contact & Status Block */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-900 font-mono">
                    Lead Profile
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      lead.status === 'lead'
                        ? 'bg-stone-100 text-stone-700'
                        : lead.status === 'paid'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    Funnel: {lead.status}
                  </span>
                </div>
                <h1 className="font-serif text-2xl font-bold text-stone-950 mt-1">
                  {lead.full_name}
                </h1>
                <p className="text-xs text-stone-500">
                  Seeking <span className="font-semibold text-stone-700 capitalize">{lead.seeking_gender}</span> · Registered {formatLagosDateTime(lead.created_at)}
                </p>
              </div>

              {profile_submitted && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                  <FileCheck2 className="w-4 h-4 text-emerald-600" />
                  <span>Profile Submitted</span>
                </div>
              )}
            </div>

            {/* Direct Contact Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* WhatsApp */}
              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
                    WhatsApp Number
                  </span>
                  <span className="font-mono text-sm font-bold text-stone-900">
                    +{lead.whatsapp}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="p-2 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-600 text-xs cursor-pointer"
                  title="Copy WhatsApp Number"
                >
                  {copiedPhone ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              {/* Email */}
              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
                    Email Address
                  </span>
                  <span className="font-mono text-sm text-stone-900 truncate max-w-[200px] block">
                    {lead.email || '—'}
                  </span>
                </div>
                {lead.email && (
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    className="p-2 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-600 text-xs cursor-pointer"
                    title="Copy Email"
                  >
                    {copiedEmail ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Card 2: Quiz Responses with readable labels */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <div className="border-b border-stone-100 pb-3 flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold text-stone-900">
                Readiness Quiz Responses
              </h2>
              <span className="text-xs text-stone-400 font-mono">Self-reported</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Marriage Timeline
                </span>
                <p className="font-medium text-stone-900">
                  {lead.quiz_answers?.timeline || 'Not specified'}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Current Readiness
                </span>
                <p className="font-medium text-stone-900">
                  {lead.quiz_answers?.readiness || 'Not specified'}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Age Range
                </span>
                <p className="font-medium text-stone-900">
                  {lead.quiz_answers?.age_range || 'Not specified'}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Marital Status
                </span>
                <p className="font-medium text-stone-900">
                  {lead.quiz_answers?.marital_status || 'Not specified'}
                </p>
              </div>

              <div className="sm:col-span-2 p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Hardest Part of Matchmaking
                </span>
                <p className="font-medium text-stone-900">
                  {lead.quiz_answers?.hardest || 'Not specified'}
                </p>
              </div>

              <div className="sm:col-span-2 p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  What They Have Tried
                </span>
                <p className="font-medium text-stone-900">
                  {lead.quiz_answers?.tried || 'Not specified'}
                </p>
              </div>

              {lead.quiz_answers?.partner_priorities && Array.isArray(lead.quiz_answers.partner_priorities) && (
                <div className="sm:col-span-2 p-3 rounded-xl bg-stone-50/70 border border-stone-100 space-y-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Partner Priorities
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {lead.quiz_answers.partner_priorities.map((item: string, i: number) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-lg bg-white border border-stone-200 text-stone-700 text-xs font-medium"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Payments & Orders */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <div className="border-b border-stone-100 pb-3 flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold text-stone-900">
                Payment History
              </h2>
              <span className="text-xs text-stone-400 font-mono">
                {payments.length} record{payments.length === 1 ? '' : 's'}
              </span>
            </div>

            {payments.length === 0 ? (
              <p className="text-xs text-stone-500 italic">
                No payment transactions recorded for this lead yet.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {payments.map((p, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-stone-50 border border-stone-100 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-bold text-stone-900">{p.plan_name}</p>
                      <p className="text-[11px] text-stone-500">
                        Paid: {formatLagosDateTime(p.paid_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-serif font-bold text-stone-900">
                        {formatNaira(p.amount_ngn)}
                      </p>
                      <span
                        className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${
                          p.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card 4: Campaign & Attribution */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-3">
            <div className="border-b border-stone-100 pb-3 flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold text-stone-900">
                Marketing Attribution (UTM)
              </h2>
              <Tag className="w-4 h-4 text-stone-400" />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                <span className="text-[10px] text-stone-400 uppercase font-semibold block">Source</span>
                <span className="font-mono text-stone-800 font-semibold">{lead.utm?.utm_source || 'direct'}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                <span className="text-[10px] text-stone-400 uppercase font-semibold block">Medium</span>
                <span className="font-mono text-stone-800">{lead.utm?.utm_medium || '(none)'}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                <span className="text-[10px] text-stone-400 uppercase font-semibold block">Campaign</span>
                <span className="font-mono text-stone-800">{lead.utm?.utm_campaign || '(none)'}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                <span className="text-[10px] text-stone-400 uppercase font-semibold block">Content</span>
                <span className="font-mono text-stone-800">{lead.utm?.utm_content || '(none)'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (1 Col): Follow-up controls & Message Composer */}
        <div className="space-y-6">
          {/* Box 1: Follow-up Status & Notes */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <div className="border-b border-stone-100 pb-3 flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold text-stone-900">
                Follow-up Status
              </h2>
              <span className="text-xs font-mono text-stone-500">
                Contacted: {followup.contact_count}×
              </span>
            </div>

            {followupSaveMessage && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                {followupSaveMessage}
              </div>
            )}

            <form onSubmit={handleSaveFollowup} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider">
                  Current Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as FollowupStatus)}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-800 bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 cursor-pointer"
                >
                  <option value="new">New (Uncontacted)</option>
                  <option value="contacted">Contacted</option>
                  <option value="replied">Replied</option>
                  <option value="converted">Converted</option>
                  <option value="not_interested">Not Interested</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider">
                    Follow-up Notes
                  </label>
                  <span className="text-[10px] font-mono text-stone-400">
                    {notes.length}/1000
                  </span>
                </div>
                <textarea
                  value={notes}
                  maxLength={1000}
                  rows={4}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Private internal notes regarding customer feedback, preferred contact hours, or objections..."
                  className="w-full p-3 rounded-xl border border-stone-200 text-xs text-stone-800 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900 resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingFollowup}
                className="w-full py-2.5 px-4 rounded-xl bg-stone-900 hover:bg-stone-950 text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSavingFollowup ? 'Saving Notes…' : 'Save Follow-up Notes'}
              </button>
            </form>
          </div>

          {/* Box 2: Honest WhatsApp Message Composer */}
          <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm space-y-4">
            <div className="border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-700" />
                <h2 className="font-serif text-lg font-bold text-stone-900">
                  WhatsApp Composer
                </h2>
              </div>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Honest, pressure-free templates with variable substitution.
              </p>
            </div>

            {/* Template Selector */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider">
                Select Template
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleTemplateChange('intro')}
                  className={`py-2 px-1 text-center rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    selectedTemplate === 'intro'
                      ? 'bg-rose-900 text-white shadow-sm'
                      : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200'
                  }`}
                >
                  Intro
                </button>
                <button
                  type="button"
                  onClick={() => handleTemplateChange('plans')}
                  className={`py-2 px-1 text-center rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    selectedTemplate === 'plans'
                      ? 'bg-rose-900 text-white shadow-sm'
                      : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200'
                  }`}
                >
                  Plans
                </button>
                <button
                  type="button"
                  onClick={() => handleTemplateChange('profile')}
                  className={`py-2 px-1 text-center rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    selectedTemplate === 'profile'
                      ? 'bg-rose-900 text-white shadow-sm'
                      : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200'
                  }`}
                >
                  Profile Form
                </button>
              </div>
            </div>

            {/* Special Action for Template C (Access Link Fetch) */}
            {selectedTemplate === 'profile' && (
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-900">Confidential Form Link</span>
                  {accessLink && (
                    <span className="text-[10px] font-mono text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                      Linked
                    </span>
                  )}
                </div>

                {!accessLink ? (
                  <button
                    type="button"
                    onClick={handleFetchAccessLink}
                    disabled={isLoadingAccessLink}
                    className="w-full py-2 px-3 rounded-lg bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingAccessLink ? (
                      <span>Fetching Secure Link…</span>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5 text-amber-300" />
                        <span>Get Form Link</span>
                      </>
                    )}
                  </button>
                ) : (
                  <div className="text-[11px] font-mono text-stone-700 bg-white p-2 rounded border border-amber-200 break-all">
                    {accessLink}
                  </div>
                )}

                {accessLinkError && (
                  <p className="text-[11px] text-rose-700 font-medium">
                    {accessLinkError}
                  </p>
                )}
              </div>
            )}

            {/* Editable Message Textarea */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider">
                Message Content
              </label>
              <textarea
                value={messageText}
                rows={5}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full p-3 rounded-xl border border-stone-200 text-xs text-stone-900 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900"
              />
            </div>

            {/* Action Buttons */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenWhatsApp}
                  disabled={isNotInterested}
                  className={`flex-1 py-3 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-sm ${
                    isNotInterested
                      ? 'bg-stone-200 text-stone-400 cursor-not-allowed'
                      : 'bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer active:scale-98'
                  }`}
                  title={isNotInterested ? 'Marked not interested. Do not contact again.' : 'Open WhatsApp'}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Open WhatsApp</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleCopyMessage}
                  className="py-3 px-3 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Copy Message Text"
                >
                  {copiedMessage ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedMessage ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Mark as contacted button after admin opens WhatsApp */}
              {hasOpenedWhatsApp && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-2 animate-fadeIn">
                  <div className="flex items-center gap-2 text-xs text-blue-900 font-semibold">
                    <Info className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Did you send the message?</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleMarkContacted}
                    disabled={isMarkingContacted}
                    className="w-full py-2 px-3 rounded-lg bg-blue-900 hover:bg-blue-950 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {isMarkingContacted ? 'Updating...' : 'Mark as Contacted (+1)'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* STAGE 6D: DANGER ZONE */}
      {/* ========================================================= */}
      <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/40 p-6 sm:p-7 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-800 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 flex-1">
            <h3 className="text-base font-bold text-rose-950 font-serif">Danger Zone</h3>
            <p className="text-xs text-rose-800 leading-relaxed">
              Irreversible administrative operations. Use extreme caution when deleting member records.
            </p>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-rose-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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

      {/* ========================================================= */}
      {/* STAGE 6D: DELETE PERSON COMPLETELY MODAL */}
      {/* ========================================================= */}
      {showDeleteModal && leadData && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 max-w-lg w-full border border-stone-200 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-900 mx-auto flex items-center justify-center">
              <AlertOctagon className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-serif text-xl font-bold text-stone-950">
                Permanently Delete {deletePreview?.first_name || leadData.lead.full_name}?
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

export default AdminLeadDetailPage;
