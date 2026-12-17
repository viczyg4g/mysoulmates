/**
 * The two contact buttons a profile shows once chat is switched on:
 * a primary "Chat" (opens the in-app thread, spending 1 connection when this is
 * a new connection — the same rule as the Connect button) and a secondary
 * "Open on WhatsApp", which the "WhatsApp hand-off (paid)" knob can gate.
 *
 * Nothing here renders while the master chat knob is off, so the profile page
 * looks exactly as it does today until an admin turns chat on.
 */

import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Lock, MessageCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useChatAccess } from '../../hooks/useChat';
import { startChat } from '../../services/chat';
import { fetchContact, whatsappUrl } from '../../services/interests';

interface ChatActionsProps {
  profileId: string;
  firstName: string;
  /** Compact row for the Discover card; full width for the profile page. */
  compact?: boolean;
}

export const ChatActions: React.FC<ChatActionsProps> = ({ profileId, firstName, compact }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const access = useChatAccess();
  const [busy, setBusy] = useState<'chat' | 'whatsapp' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const state = access.data;

  const openChat = useCallback(async () => {
    setError(null);
    setBusy('chat');
    const result = await startChat(profileId);
    setBusy(null);

    if (result.ok && result.thread_id) {
      void queryClient.invalidateQueries({ queryKey: ['chat'] });
      navigate(`/chat/${result.thread_id}`);
      return;
    }

    if (result.error === 'chat_locked' || result.error === 'limit_reached') {
      navigate('/plans');
      return;
    }
    if (result.error === 'profile_incomplete') {
      setError('Add a photo and an About me to your profile first.');
      return;
    }
    if (result.error === 'no_account') {
      setError(`${firstName} cannot chat here yet. Use WhatsApp instead.`);
      return;
    }
    if (result.error === 'blocked' || result.error === 'profile_not_found') {
      setError('You cannot chat with this member.');
      return;
    }
    setError('We could not open the chat just now. Please try again.');
  }, [profileId, firstName, navigate, queryClient]);

  const openWhatsApp = useCallback(async () => {
    setError(null);
    if (state && !state.whatsapp_allowed) {
      navigate('/plans');
      return;
    }
    setBusy('whatsapp');
    const number = await fetchContact(profileId);
    setBusy(null);
    if (!number) {
      setError("This number isn't available yet. Connect first, then try again.");
      return;
    }
    window.open(whatsappUrl(number, firstName), '_blank', 'noopener,noreferrer');
  }, [profileId, firstName, navigate, state]);

  if (!state?.enabled) return null;

  const locked = !state.allowed;

  return (
    <div className={compact ? 'mt-3' : 'mt-4'}>
      <div className={compact ? 'flex items-center gap-2' : 'flex flex-col gap-2 sm:flex-row'}>
        <button
          type="button"
          onClick={() => void openChat()}
          disabled={busy !== null}
          className={`btn-primary ${compact ? 'flex-1 !min-h-[40px] !text-[0.75rem]' : 'flex-1'} disabled:opacity-60`}
        >
          {busy === 'chat' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : locked ? (
            <Lock className="h-4 w-4" />
          ) : (
            <MessageCircle className="h-4 w-4" />
          )}
          {locked ? 'Upgrade to chat' : 'Chat'}
        </button>
        <button
          type="button"
          onClick={() => void openWhatsApp()}
          disabled={busy !== null}
          className={`btn-secondary ${compact ? 'flex-1 !min-h-[40px] !text-[0.75rem]' : 'flex-1'} disabled:opacity-60`}
        >
          {busy === 'whatsapp' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : state.whatsapp_allowed ? (
            <MessageCircle className="h-4 w-4" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
          Open on WhatsApp
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[0.75rem] leading-snug text-brand">
          {error}
        </p>
      )}
      {!state.whatsapp_allowed && (
        <p className="mt-2 text-[0.75rem] leading-snug text-ink-faint">
          WhatsApp hand-off is for paid members. Upgrade to open it.
        </p>
      )}
    </div>
  );
};
