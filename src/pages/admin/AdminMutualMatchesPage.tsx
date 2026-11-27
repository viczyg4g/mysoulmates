import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  HeartHandshake,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Copy,
  Check,
  Send,
  MessageCircle,
  Clock,
  Sparkles,
  ShieldAlert,
  ChevronRight,
  XCircle,
  HelpCircle,
  ArrowRight
} from 'lucide-react';
import {
  listMutualMatches,
  markContactSent,
  updateMatch
} from '../../services/adminService';
import { formatLagosDateTime } from '../../utils/format';
import {
  MatchPairRow,
  MatchPairStatus,
  MatchPerson
} from '../../types/admin';

const STATUS_LABELS: Record<MatchPairStatus, string> = {
  ready: 'Ready for Contact',
  released: 'Contact Released',
  talking: 'Talking on WhatsApp',
  met: 'Met in Person',
  not_continuing: 'Not Continuing',
  engaged_married: 'Engaged / Married',
};

const STATUS_CHIP_STYLES: Record<MatchPairStatus, string> = {
  ready: 'bg-gold-soft text-gold border-gold',
  released: 'bg-blue-100 text-blue-900 border-blue-300',
  talking: 'bg-purple-100 text-purple-900 border-purple-300',
  met: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  engaged_married: 'bg-trust-soft text-trust border-emerald-300',
  not_continuing: 'bg-hairline text-ink-soft border-hairline-strong',
};

export const AdminMutualMatchesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const currentTab: 'ready' | 'active' | 'closed' =
    rawTab === 'active' || rawTab === 'closed' ? rawTab : 'ready';

  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [pairs, setPairs] = useState<MatchPairRow[]>([]);
  const [counts, setCounts] = useState({ ready: 0, active: 0, closed: 0, all: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Per-card local message composer state: { [pairId_side]: messageText }
  const [composerState, setComposerState] = useState<Record<string, string>>({});
  // Track if admin has clicked "Open WhatsApp": { [pairId_side]: boolean }
  const [openedWhatsAppState, setOpenedWhatsAppState] = useState<Record<string, boolean>>({});
  // Per-card notes edit state: { [pairId]: string }
  const [notesState, setNotesState] = useState<Record<string, string>>({});
  // Per-card selected outcome state: { [pairId]: MatchPairStatus }
  const [outcomeSelectState, setOutcomeSelectState] = useState<Record<string, MatchPairStatus>>({});
  // Loading indicator for mark-sent: { [pairId_side]: boolean }
  const [markingSentMap, setMarkingSentMap] = useState<Record<string, boolean>>({});
  // Saving indicator for outcome: { [pairId]: boolean }
  const [savingOutcomeMap, setSavingOutcomeMap] = useState<Record<string, boolean>>({});
  // Quick copy feedback: { [key]: boolean }
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Modal confirmation state for "not_continuing"
  const [confirmCloseTarget, setConfirmCloseTarget] = useState<{
    pairId: string;
    isFromReady: boolean;
  } | null>(null);

  // Toast / feedback message
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fetchMatches = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const res = await listMutualMatches({
      tab: currentTab,
      page,
      page_size: pageSize,
    });

    if (res.error) {
      setError(res.error);
    } else if (res.data) {
      setPairs(res.data.rows);
      setCounts(res.data.counts);

      // Initialize default composers and outcome selects
      const initialComposers: Record<string, string> = {};
      const initialNotes: Record<string, string> = {};
      const initialOutcomes: Record<string, MatchPairStatus> = {};

      for (const p of res.data.rows) {
        initialNotes[p.id] = p.notes || '';
        initialOutcomes[p.id] = p.status;

        const [personA, personB] = p.people;
        const keyA = `${p.id}_a`;
        const keyB = `${p.id}_b`;

        if (!composerState[keyA]) {
          initialComposers[keyA] = getDefaultTemplate(personA, personB);
        }
        if (!composerState[keyB]) {
          initialComposers[keyB] = getDefaultTemplate(personB, personA);
        }
      }

      setComposerState((prev) => ({ ...initialComposers, ...prev }));
      setNotesState((prev) => ({ ...initialNotes, ...prev }));
      setOutcomeSelectState((prev) => ({ ...initialOutcomes, ...prev }));
    }
    setIsLoading(false);
  }, [currentTab, page, pageSize]);

  useEffect(() => {
    fetchMatches();
  }, [fetchMatches]);

  const handleTabChange = (newTab: 'ready' | 'active' | 'closed') => {
    setSearchParams({ tab: newTab });
    setPage(1);
  };

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 2000);
  };

  const getDefaultTemplate = (targetPerson: MatchPerson, otherPerson: MatchPerson) => {
    return `Good news, ${targetPerson.first_name}! ${otherPerson.first_name} is also interested in you. You can reach ${otherPerson.first_name} on WhatsApp: +${otherPerson.whatsapp}. Please be respectful, meet only in a public place at first, and never send money to anyone you meet through MySoulmates. If anything feels wrong, tell us straight away.`;
  };

  const handleOpenWhatsApp = (
    pairId: string,
    side: 'a' | 'b',
    targetPerson: MatchPerson,
    messageText: string
  ) => {
    const key = `${pairId}_${side}`;
    setOpenedWhatsAppState((prev) => ({ ...prev, [key]: true }));

    const cleanNum = targetPerson.whatsapp.replace(/\D/g, '');
    const url = `https://wa.me/${cleanNum}?text=${encodeURIComponent(messageText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleMarkContactSent = async (pairId: string, side: 'a' | 'b') => {
    const key = `${pairId}_${side}`;
    setMarkingSentMap((prev) => ({ ...prev, [key]: true }));

    const res = await markContactSent({ pair_id: pairId, side });
    setMarkingSentMap((prev) => ({ ...prev, [key]: false }));

    if (res.error) {
      if (res.error === 'open_report') {
        alert('Cannot mark contact sent: An open safety report exists on this pair. Please review it first.');
      } else if (res.error === 'not_mutual') {
        alert('Cannot mark contact sent: This pair is no longer mutual.');
      } else {
        alert(res.error);
      }
      fetchMatches();
      return;
    }

    setToastMessage('Contact message recorded as sent.');
    setTimeout(() => setToastMessage(null), 4000);
    fetchMatches();
  };

  const handleSaveOutcome = async (pairId: string) => {
    const targetStatus = outcomeSelectState[pairId];
    const notes = notesState[pairId] || '';

    if (!targetStatus) return;

    if (targetStatus === 'not_continuing') {
      setConfirmCloseTarget({ pairId, isFromReady: false });
      return;
    }

    setSavingOutcomeMap((prev) => ({ ...prev, [pairId]: true }));
    const res = await updateMatch({
      pair_id: pairId,
      status: targetStatus,
      notes,
    });
    setSavingOutcomeMap((prev) => ({ ...prev, [pairId]: false }));

    if (res.error) {
      alert(res.error);
    } else {
      setToastMessage('Match outcome and notes updated.');
      setTimeout(() => setToastMessage(null), 4000);
      fetchMatches();
    }
  };

  const handleConfirmCloseNotContinuing = async () => {
    if (!confirmCloseTarget) return;
    const { pairId } = confirmCloseTarget;
    const notes = notesState[pairId] || '';

    setSavingOutcomeMap((prev) => ({ ...prev, [pairId]: true }));
    const res = await updateMatch({
      pair_id: pairId,
      status: 'not_continuing',
      notes,
    });
    setSavingOutcomeMap((prev) => ({ ...prev, [pairId]: false }));
    setConfirmCloseTarget(null);

    if (res.error) {
      alert(res.error);
    } else {
      setToastMessage('Pair closed as not continuing.');
      setTimeout(() => setToastMessage(null), 4000);
      fetchMatches();
    }
  };

  return (
    <div className="space-y-6 pb-20">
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
            Mutual Matches & Contact Release
          </h1>
          <p className="text-xs sm:text-sm text-sunken0 mt-0.5">
            Coordinate safe WhatsApp introductions between members who both answered interested, and record relationship milestones.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchMatches}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-hairline text-ink-soft hover:bg-sunken text-xs font-semibold transition-colors cursor-pointer self-start sm:self-center disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Tab Navigation */}
      <div className="flex items-center gap-2 border-b border-hairline pb-2">
        <button
          type="button"
          onClick={() => handleTabChange('ready')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            currentTab === 'ready'
              ? 'bg-brand text-white shadow-raise'
              : 'bg-raised text-ink-muted hover:bg-sunken border border-hairline'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>Ready for Contact</span>
          {counts.ready > 0 && (
            <span
              className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full ${
                currentTab === 'ready'
                  ? 'bg-gold text-ink'
                  : 'bg-brand-soft text-brand'
              }`}
            >
              {counts.ready}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('active')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            currentTab === 'active'
              ? 'bg-brand text-white shadow-raise'
              : 'bg-raised text-ink-muted hover:bg-sunken border border-hairline'
          }`}
        >
          <HeartHandshake className="w-4 h-4" />
          <span>Active ({counts.active})</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('closed')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            currentTab === 'closed'
              ? 'bg-brand text-white shadow-raise'
              : 'bg-raised text-ink-muted hover:bg-sunken border border-hairline'
          }`}
        >
          <XCircle className="w-4 h-4" />
          <span>Closed ({counts.closed})</span>
        </button>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-brand text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-brand shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchMatches}
            className="px-3 py-1 rounded-md bg-ink text-white text-xs font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-raised rounded-lg p-6 border border-hairline animate-pulse space-y-4"
            >
              <div className="h-6 bg-hairline rounded w-1/4" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="h-32 bg-sunken rounded-md" />
                <div className="h-32 bg-sunken rounded-md" />
              </div>
            </div>
          ))}
        </div>
      ) : pairs.length === 0 ? (
        <div className="bg-raised rounded-lg p-12 border border-hairline text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-trust mx-auto" />
          <h3 className="font-serif text-xl font-bold text-ink">
            No Pairs in this Queue
          </h3>
          <p className="text-xs sm:text-sm text-sunken0 max-w-md mx-auto">
            {currentTab === 'ready'
              ? 'All mutual introductions have either had their contact released or no new mutual pairs are waiting.'
              : currentTab === 'active'
              ? 'No active matches currently in communication.'
              : 'No closed match pairs recorded.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {pairs.map((p) => {
            const [personA, personB] = p.people;
            const hasTestAccount =
              personA.full_name.startsWith('TEST') || personB.full_name.startsWith('TEST');
            const hasOpenReports = p.open_reports > 0;
            const isReleased = p.status !== 'ready';

            const keyA = `${p.id}_a`;
            const keyB = `${p.id}_b`;

            const messageA = composerState[keyA] || getDefaultTemplate(personA, personB);
            const messageB = composerState[keyB] || getDefaultTemplate(personB, personA);

            const hasOpenedA = openedWhatsAppState[keyA] || false;
            const hasOpenedB = openedWhatsAppState[keyB] || false;

            const isSentA = Boolean(p.a_message_sent_at);
            const isSentB = Boolean(p.b_message_sent_at);

            const currentNotes = notesState[p.id] ?? (p.notes || '');

            return (
              <div
                key={p.id}
                className="bg-raised rounded-lg p-6 sm:p-7 border border-hairline shadow-raise space-y-6"
              >
                {/* 1. Header: {A first name} and {B first name} + Status chip */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-sunken pb-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="font-serif text-2xl font-bold text-ink">
                      {personA.first_name} and {personB.first_name}
                    </h2>
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                        STATUS_CHIP_STYLES[p.status] || 'bg-sunken text-ink-soft border-hairline-strong'
                      }`}
                    >
                      {STATUS_LABELS[p.status] || p.status}
                    </span>
                  </div>

                  {p.released_at && (
                    <span className="text-xs text-sunken0 font-medium">
                      Contact released {formatLagosDateTime(p.released_at)}
                    </span>
                  )}
                </div>

                {/* Test Account Warning */}
                {hasTestAccount && (
                  <div className="p-3.5 rounded-md bg-gold-soft border border-gold text-gold text-xs flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-gold shrink-0" />
                    <span className="font-semibold">
                      Do not send real messages to the TEST accounts.
                    </span>
                  </div>
                )}

                {/* Open Safety Reports Banner */}
                {hasOpenReports && (
                  <div className="p-4 rounded-md bg-brand-soft border border-brand-line text-brand-deep text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 font-bold">
                      <ShieldAlert className="w-5 h-5 text-brand shrink-0" />
                      <span>
                        Open safety report on this pair. Resolve it before contacting anyone.
                      </span>
                    </div>
                    <Link
                      to="/admin/responses?tab=reports"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand text-white text-xs font-semibold hover:bg-brand-deep shrink-0 self-start sm:self-auto"
                    >
                      <span>Go to Reports</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                )}

                {/* 2. Two Person Blocks (Side by side on desktop) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* PERSON A BLOCK */}
                  <div className="bg-sunken/70 rounded-lg p-5 border border-hairline/90 space-y-4">
                    <div className="flex items-start justify-between gap-2 border-b border-hairline/60 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/admin/profiles/${personA.profile_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-serif text-lg font-bold text-ink hover:text-brand hover:underline flex items-center gap-1.5"
                          >
                            <span>{personA.full_name}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-ink-faint" />
                          </Link>
                        </div>
                        <p className="text-xs text-ink-muted mt-0.5">
                          {personA.age} yrs · {personA.gender} · {personA.state_of_residence}
                        </p>
                      </div>
                      <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-hairline/80 text-ink-soft">
                        {personA.plan_name}
                      </span>
                    </div>

                    {/* WhatsApp Display & Copy */}
                    <div className="flex items-center justify-between gap-2 bg-raised px-3 py-2 rounded-md border border-hairline text-xs">
                      <span className="font-mono text-ink-soft font-semibold">
                        +{personA.whatsapp}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(`+${personA.whatsapp}`, `wa_a_${p.id}`)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
                        title="Copy phone number"
                      >
                        {copiedKey === `wa_a_${p.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-trust" />
                            <span className="text-trust">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Message Composer for Person A (Informing A about B) */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                          Message to {personA.first_name}
                        </label>
                        <span className="text-[10px] text-ink-faint font-mono">
                          Template: Mutual interest
                        </span>
                      </div>

                      <textarea
                        rows={5}
                        value={messageA}
                        disabled={hasOpenReports}
                        onChange={(e) =>
                          setComposerState((prev) => ({ ...prev, [keyA]: e.target.value }))
                        }
                        className="w-full px-3 py-2.5 rounded-md border border-hairline text-xs text-ink bg-raised leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={hasOpenReports}
                            onClick={() =>
                              handleOpenWhatsApp(p.id, 'a', personA, messageA)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-trust hover:bg-trust text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Open WhatsApp</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopy(messageA, `msg_a_${p.id}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-hairline bg-raised hover:bg-sunken text-ink-soft text-xs font-semibold cursor-pointer transition-colors"
                          >
                            {copiedKey === `msg_a_${p.id}` ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-trust" />
                                <span className="text-trust">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy message</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Status / Mark as sent */}
                        {isSentA ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-trust bg-trust-soft px-2.5 py-1 rounded-md border border-trust-soft">
                            <CheckCircle2 className="w-3.5 h-3.5 text-trust" />
                            <span>Sent {formatLagosDateTime(p.a_message_sent_at)}</span>
                          </div>
                        ) : hasOpenedA ? (
                          <button
                            type="button"
                            disabled={hasOpenReports || markingSentMap[keyA]}
                            onClick={() => handleMarkContactSent(p.id, 'a')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors disabled:opacity-40"
                          >
                            {markingSentMap[keyA] && (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            )}
                            <span>Mark as sent</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* PERSON B BLOCK */}
                  <div className="bg-sunken/70 rounded-lg p-5 border border-hairline/90 space-y-4">
                    <div className="flex items-start justify-between gap-2 border-b border-hairline/60 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/admin/profiles/${personB.profile_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-serif text-lg font-bold text-ink hover:text-brand hover:underline flex items-center gap-1.5"
                          >
                            <span>{personB.full_name}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-ink-faint" />
                          </Link>
                        </div>
                        <p className="text-xs text-ink-muted mt-0.5">
                          {personB.age} yrs · {personB.gender} · {personB.state_of_residence}
                        </p>
                      </div>
                      <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-hairline/80 text-ink-soft">
                        {personB.plan_name}
                      </span>
                    </div>

                    {/* WhatsApp Display & Copy */}
                    <div className="flex items-center justify-between gap-2 bg-raised px-3 py-2 rounded-md border border-hairline text-xs">
                      <span className="font-mono text-ink-soft font-semibold">
                        +{personB.whatsapp}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(`+${personB.whatsapp}`, `wa_b_${p.id}`)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
                        title="Copy phone number"
                      >
                        {copiedKey === `wa_b_${p.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-trust" />
                            <span className="text-trust">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Message Composer for Person B (Informing B about A) */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                          Message to {personB.first_name}
                        </label>
                        <span className="text-[10px] text-ink-faint font-mono">
                          Template: Mutual interest
                        </span>
                      </div>

                      <textarea
                        rows={5}
                        value={messageB}
                        disabled={hasOpenReports}
                        onChange={(e) =>
                          setComposerState((prev) => ({ ...prev, [keyB]: e.target.value }))
                        }
                        className="w-full px-3 py-2.5 rounded-md border border-hairline text-xs text-ink bg-raised leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={hasOpenReports}
                            onClick={() =>
                              handleOpenWhatsApp(p.id, 'b', personB, messageB)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-trust hover:bg-trust text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Open WhatsApp</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopy(messageB, `msg_b_${p.id}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-hairline bg-raised hover:bg-sunken text-ink-soft text-xs font-semibold cursor-pointer transition-colors"
                          >
                            {copiedKey === `msg_b_${p.id}` ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-trust" />
                                <span className="text-trust">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy message</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Status / Mark as sent */}
                        {isSentB ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-trust bg-trust-soft px-2.5 py-1 rounded-md border border-trust-soft">
                            <CheckCircle2 className="w-3.5 h-3.5 text-trust" />
                            <span>Sent {formatLagosDateTime(p.b_message_sent_at)}</span>
                          </div>
                        ) : hasOpenedB ? (
                          <button
                            type="button"
                            disabled={hasOpenReports || markingSentMap[keyB]}
                            onClick={() => handleMarkContactSent(p.id, 'b')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand hover:bg-brand-deep text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors disabled:opacity-40"
                          >
                            {markingSentMap[keyB] && (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            )}
                            <span>Mark as sent</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Outcome & Notes Section */}
                <div className="border-t border-sunken pt-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-ink-soft">
                      Match Status & Relationship Notes
                    </span>
                    {p.released_by && (
                      <span className="text-[11px] text-ink-faint">
                        Released by: {p.released_by}
                      </span>
                    )}
                  </div>

                  {isReleased ? (
                    /* Released Card: Status select, Notes box (1000 limit), Save */
                    <div className="space-y-4 bg-sunken/50 p-4 rounded-md border border-hairline">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-full sm:w-64">
                          <label className="block text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-1">
                            Current Stage
                          </label>
                          <select
                            value={outcomeSelectState[p.id] || p.status}
                            onChange={(e) =>
                              setOutcomeSelectState((prev) => ({
                                ...prev,
                                [p.id]: e.target.value as MatchPairStatus,
                              }))
                            }
                            className="w-full px-3 py-2 rounded-md border border-hairline bg-raised text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-brand cursor-pointer"
                          >
                            <option value="released">Contact Released</option>
                            <option value="talking">Talking on WhatsApp</option>
                            <option value="met">Met in Person</option>
                            <option value="not_continuing">Not continuing</option>
                            <option value="engaged_married">Engaged / Married</option>
                          </select>
                        </div>

                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                              Desk Notes
                            </label>
                            <span className="text-[10px] font-mono text-ink-faint">
                              {currentNotes.length} / 1000
                            </span>
                          </div>
                          <textarea
                            rows={2}
                            maxLength={1000}
                            value={currentNotes}
                            onChange={(e) =>
                              setNotesState((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder="Add matchmaking notes (e.g. met in Abuja, mutual chemistry confirmed, etc.)"
                            className="w-full px-3 py-2 rounded-md border border-hairline bg-raised text-xs text-ink leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          disabled={savingOutcomeMap[p.id]}
                          onClick={() => handleSaveOutcome(p.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-ink hover:bg-ink text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {savingOutcomeMap[p.id] && (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>Save Changes</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Ready Card: Close as not continuing with confirmation */
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-sunken/50 p-4 rounded-md border border-hairline">
                      <div className="text-xs text-ink-muted">
                        This pair is currently waiting for WhatsApp contact release. If you wish to dismiss without releasing numbers:
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setConfirmCloseTarget({ pairId: p.id, isFromReady: true })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-hairline-strong bg-raised hover:bg-sunken text-ink-soft text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5 text-sunken0" />
                        <span>Close as not continuing</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal for Not Continuing */}
      {confirmCloseTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-raised rounded-lg max-w-md w-full p-6 space-y-4 shadow-2xl border border-hairline text-left animate-scale-in">
            <div className="flex items-center gap-2.5 text-ink">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <h3 className="font-serif text-lg font-bold">
                Confirm Close as Not Continuing
              </h3>
            </div>

            <p className="text-xs text-ink-muted leading-relaxed">
              Are you sure you want to close this match pair as{' '}
              <strong className="text-ink">Not Continuing</strong>?
              {confirmCloseTarget.isFromReady &&
                ' This will dismiss the pending introductions on both members’ queues.'}
            </p>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                Reason / Note (Optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={notesState[confirmCloseTarget.pairId] || ''}
                onChange={(e) =>
                  setNotesState((prev) => ({
                    ...prev,
                    [confirmCloseTarget.pairId]: e.target.value,
                  }))
                }
                placeholder="e.g. One member relocated or requested to pause."
                className="w-full px-3 py-2 rounded-md border border-hairline text-xs text-ink bg-sunken/50 focus:bg-raised focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-sunken">
              <button
                type="button"
                onClick={() => setConfirmCloseTarget(null)}
                className="px-4 py-2 rounded-md text-xs font-semibold text-ink-muted hover:bg-sunken cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseNotContinuing}
                className="px-4 py-2 rounded-md bg-ink hover:bg-ink text-white text-xs font-semibold shadow-xs cursor-pointer"
              >
                Confirm & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminMutualMatchesPage;
