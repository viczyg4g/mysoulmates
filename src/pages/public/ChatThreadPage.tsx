/**
 * One conversation. Text only: a bubble list, one text input and a send button.
 *
 * The bar at the top is the member's chat time: it follows the plan window, or
 * the free window for their gender, and it locks when that time ends.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, Loader2, Lock, Send, Sparkles, Trash2, X } from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import {
  fetchChatThread,
  markChatRead,
  sendChatMessage,
  deleteChatMessage,
  setChatThreadPresence,
  clearChatThreadPresence,
  type ChatMessage,
} from '../../services/chat';
import { triggerContactAlert } from '../../services/contactAlerts';
import { signedPhotoUrls } from '../../services/memberProfile';
import { supabaseMember } from '../../lib/supabaseMember';

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  if (sameDay) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const ChatThreadPage: React.FC = () => {
  const { threadId } = useParams<{ threadId: string }>();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const bottom = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const pressTimer = useRef<number | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const menuOpenedAt = useRef(0);
  const prevCount = useRef(0);
  const atBottomRef = useRef(true);
  const sendingRef = useRef(false);
  const typingTimer = useRef<number | null>(null);
  const stopTypingTimer = useRef<number | null>(null);
  const lastTypingSentAt = useRef(0);
  const typingChannelRef = useRef<any>(null);

  const threadQuery = useQuery({
    queryKey: ['chat', 'thread', threadId ?? 'none'],
    queryFn: async () => {
      const data = await fetchChatThread(threadId!);
      if (!data) return null;
      const signed = await signedPhotoUrls([data.other.photo_path]);
      return {
        ...data,
        photoUrl: data.other.photo_path ? signed[data.other.photo_path] ?? null : null,
      };
    },
    enabled: Boolean(threadId),
    refetchInterval: 5000,
  });

  const data = threadQuery.data;
  const messages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const access = data?.access;
  const locked = Boolean(access?.enabled) && access?.allowed === false;

  // Opening the thread clears its unread count.
  useEffect(() => {
    if (!threadId || !data) return;
    void markChatRead(threadId).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['chat', 'unread'] });
      void queryClient.invalidateQueries({ queryKey: ['chat', 'list'] });
    });
  }, [threadId, data, queryClient]);

  // Tell the server this thread is open, so a new message does not push.
  useEffect(() => {
    if (!threadId) return;
    void setChatThreadPresence(threadId);
    const heartbeat = window.setInterval(() => void setChatThreadPresence(threadId), 10000);
    return () => {
      window.clearInterval(heartbeat);
      void clearChatThreadPresence();
    };
  }, [threadId]);

  const isNearBottom = useCallback(() => {
    const el = listRef.current;
    if (el && el.scrollHeight > el.clientHeight) {
      return el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    }
    return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 90;
  }, []);

  // Scroll the whole conversation to its true bottom. The double rAF waits for
  // the new message to be in the DOM and for layout (and the keyboard) to
  // settle, so we never stop on the old bottom. Setting scrollTop to the full
  // scrollHeight keeps the bottom padding visible, which lifts the last bubble
  // above the composer instead of hiding it behind it.
  const scrollToBottom = useCallback((smooth = false) => {
    const run = () => {
      const el = listRef.current;
      const behavior: ScrollBehavior = smooth ? 'smooth' : 'auto';
      if (el && el.scrollHeight > el.clientHeight + 1) {
        el.scrollTo({ top: el.scrollHeight, behavior });
      } else {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
      }
      // Fallback for browsers that ignore the programmatic scroll above.
      bottom.current?.scrollIntoView({ behavior, block: 'end' });
    };
    requestAnimationFrame(() => requestAnimationFrame(run));
  }, []);

  // Track whether the reader is at the bottom, so new messages can either
  // follow them down or leave a "new message" affordance instead of yanking.
  useEffect(() => {
    const onScroll = () => {
      const near = isNearBottom();
      atBottomRef.current = near;
      if (near) setShowNew(false);
    };
    const el = listRef.current;
    if (el) el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      if (el) el.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll);
    };
  }, [isNearBottom, messages.length]);

  // Scroll on first load and when new messages arrive, but only yank the
  // reader when they are already near the bottom (or just sent).
  useEffect(() => {
    const count = messages.length;
    const increased = count > prevCount.current;
    if (count === 0) {
      prevCount.current = count;
      return;
    }
    if (prevCount.current === 0) {
      scrollToBottom();
    } else if (increased) {
      if (atBottomRef.current || sendingRef.current) {
        scrollToBottom();
        setShowNew(false);
      } else {
        setShowNew(true);
      }
    }
    prevCount.current = count;
    sendingRef.current = false;
  }, [messages, scrollToBottom]);

  // When the keyboard opens, keep the view pinned to the bottom.
  // Re-snap when the keyboard opens, closes or resizes the visual viewport.
  // A short guard stops the viewport's own scroll events from looping.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let lastHeight = vv.height;
    let guard = false;
    const snap = () => {
      if (guard) return;
      guard = true;
      scrollToBottom();
      window.setTimeout(() => {
        guard = false;
      }, 150);
    };
    const onResize = () => {
      const keyboardChanged = Math.abs(vv.height - lastHeight) > 40;
      if (keyboardChanged && (atBottomRef.current || sendingRef.current)) {
        snap();
      }
      lastHeight = vv.height;
    };
    const onViewportScroll = () => {
      if (atBottomRef.current || sendingRef.current) snap();
    };
    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onViewportScroll);
    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onViewportScroll);
    };
  }, [scrollToBottom]);

  // Long press opens the message menu. A small move cancels it, so scrolling
  // the conversation never opens the menu by accident.
  const cancelLongPress = () => {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
    pressStart.current = null;
  };

  const startLongPress = (message: ChatMessage, event: React.PointerEvent) => {
    if (message.deleted_for_all) return;
    cancelLongPress();
    pressStart.current = { x: event.clientX, y: event.clientY };
    pressTimer.current = window.setTimeout(() => {
      menuOpenedAt.current = Date.now();
      setMenuFor(message);
      pressTimer.current = null;
    }, 450);
  };

  const checkLongPressMove = (event: React.PointerEvent) => {
    const start = pressStart.current;
    if (!start) return;
    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
      cancelLongPress();
    }
  };

  useEffect(() => () => cancelLongPress(), []);

  useEffect(() => {
    if (!menuFor) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuFor(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuFor]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Typing signal over Supabase Realtime broadcast.
  useEffect(() => {
    if (!threadId || !supabaseMember) return;
    const client = supabaseMember;
    let cancelled = false;
    (async () => {
      const { data: userData } = await client.auth.getUser();
      const uid = userData?.user?.id ?? null;
      if (cancelled) return;
      setCurrentUserId(uid);
      const channel = client.channel(`chat:typing:${threadId}`, {
        config: { broadcast: { self: false } },
      });
      typingChannelRef.current = channel;
      channel.on('broadcast', { event: 'typing' }, (payload: { payload?: { user_id?: string; typing?: boolean } }) => {
        const p = payload?.payload;
        if (!p || (uid && p.user_id === uid)) return;
        if (p.typing) {
          setOtherTyping(true);
          if (typingTimer.current) window.clearTimeout(typingTimer.current);
          typingTimer.current = window.setTimeout(() => setOtherTyping(false), 3500);
        } else {
          setOtherTyping(false);
          if (typingTimer.current) window.clearTimeout(typingTimer.current);
        }
      });
      channel.subscribe();
    })();
    return () => {
      cancelled = true;
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      if (stopTypingTimer.current) window.clearTimeout(stopTypingTimer.current);
      const ch = typingChannelRef.current;
      typingChannelRef.current = null;
      if (ch) {
        try {
          client.removeChannel(ch);
        } catch {
          /* already removed */
        }
      }
    };
  }, [threadId]);

  const sendTyping = useCallback((typing: boolean) => {
    const ch = typingChannelRef.current;
    if (!ch || !currentUserId) return;
    try {
      void ch.send({ type: 'broadcast', event: 'typing', payload: { user_id: currentUserId, typing } });
    } catch {
      /* best effort */
    }
  }, [currentUserId]);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (locked || !currentUserId) return;
    const now = Date.now();
    if (value.trim() && now - lastTypingSentAt.current > 2000) {
      sendTyping(true);
      lastTypingSentAt.current = now;
    }
    if (stopTypingTimer.current) window.clearTimeout(stopTypingTimer.current);
    if (value.trim()) {
      stopTypingTimer.current = window.setTimeout(() => {
        sendTyping(false);
      }, 3000);
    } else {
      sendTyping(false);
    }
  };

  const removeMessage = async (scope: 'everyone' | 'me') => {
    const message = menuFor;
    if (!message || deleting || !threadId) return;
    setDeleting(true);
    setError(null);
    const result = await deleteChatMessage(message.id, scope);
    setDeleting(false);
    if (!result.ok) {
      setError('We could not delete that message. Please try again.');
      return;
    }
    setMenuFor(null);
    setToast(scope === 'everyone' ? 'Message deleted' : 'Message removed for you');
    await queryClient.invalidateQueries({ queryKey: ['chat', 'thread', threadId] });
    void queryClient.invalidateQueries({ queryKey: ['chat', 'list'] });
    void queryClient.invalidateQueries({ queryKey: ['chat', 'unread'] });
  };

  const copyMessage = async (body: string) => {
    try {
      await navigator.clipboard.writeText(body);
      setToast('Message copied');
    } catch {
      setError('We could not copy that message. Please try again.');
    }
    setMenuFor(null);
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || !threadId || sending) return;
    const isFirstMessage = messages.length === 0;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    sendTyping(false);
    if (stopTypingTimer.current) window.clearTimeout(stopTypingTimer.current);
    const result = await sendChatMessage(threadId, body);
    setSending(false);
    if (!result.ok) {
      sendingRef.current = false;
      if (result.error === 'chat_locked') {
        setError('Your chat time has ended. Upgrade to keep chatting.');
      } else if (result.error === 'too_long') {
        setError('That message is too long. Keep it under 2000 characters.');
      } else {
        setError('We could not send that just now. Please try again.');
      }
      return;
    }
    setDraft('');
    if (isFirstMessage && result.ok) {
      void triggerContactAlert({ type: 'message', threadId });
    }
    void queryClient.invalidateQueries({ queryKey: ['chat', 'thread', threadId] });
    void queryClient.invalidateQueries({ queryKey: ['chat', 'list'] });
    scrollToBottom();
  };

  const daysLeft = access?.days_left ?? null;
  const windowDays = access?.window_days ?? null;
  const progress =
    windowDays && daysLeft !== null
      ? Math.min(100, Math.max(0, Math.round(((windowDays - daysLeft) / windowDays) * 100)))
      : 0;

  const timerText = locked
    ? access?.reason === 'plan_expired'
      ? 'Your plan has ended'
      : 'Your free chat time has ended'
    : daysLeft === null
      ? 'Chat active · your plan'
      : `Chat active · ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;

  return (
    <MemberShell active="chat">
      <div className="shell min-h-[100dvh] py-4 sm:py-6">
        <div className="mx-auto max-w-2xl">
          {/* Header */}
          <div className="flex items-center gap-3">
            <Link
              to="/chat"
              aria-label="Back to chat list"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sunken text-ink-muted"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-sunken">
              {data?.photoUrl ? (
                <img
                  src={data.photoUrl}
                  alt=""
                  width={40}
                  height={40}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[0.75rem] font-semibold text-ink-muted">
                  {data?.other.full_name?.slice(0, 1).toUpperCase() ?? '?'}
                </span>
              )}
            </span>
            <div className="min-w-0">
              <p className="flex items-center gap-2 truncate text-[0.875rem] font-semibold text-ink">
                {data?.other.full_name ?? 'Chat'}
                {data?.other.verified && (
                  <BadgeCheck size={15} color="#3B82F6" checkColor="#FFFFFF" title="Verified" />
                )}
              </p>
              {otherTyping ? (
                <p className="text-[0.75rem] font-medium text-brand">typing…</p>
              ) : (
                data?.other.profile_id && (
                  <Link
                    to={`/mates/${data.other.profile_id}`}
                    className="text-[0.75rem] font-medium text-brand"
                  >
                    View profile
                  </Link>
                )
              )}
            </div>
          </div>

          {/* Chat time bar — the same style as the connections rectangle. */}
          {access?.enabled && (
            <div className="mt-3 rounded-md border border-hairline bg-ivory p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="text-[0.75rem] font-semibold text-ink">{timerText}</p>
                <Link to="/plans" className="text-[0.75rem] font-semibold text-brand">
                  {locked ? 'Renew' : 'Extend'}
                </Link>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sunken">
                <div
                  className={`h-full rounded-full ${locked ? 'bg-gold' : 'bg-brand'}`}
                  style={{ width: `${locked ? 100 : progress}%` }}
                />
              </div>
              {locked && (
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
                  You can still read this conversation. Upgrade to send new messages.
                </p>
              )}
            </div>
          )}

          {/* Messages */}
          <div ref={listRef} className="mt-4 min-h-[40svh] space-y-2 pb-36">
            {threadQuery.isLoading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-brand" />
              </div>
            ) : messages.length === 0 ? (
              <div className="rounded-lg border border-hairline bg-raised p-6 text-center">
                <p className="text-[0.875rem] font-semibold text-ink">Say hello</p>
                <p className="mx-auto mt-1 max-w-xs text-[0.75rem] leading-relaxed text-ink-muted">
                  Keep it short and polite. Never send money to anyone you meet here.
                </p>
              </div>
            ) : (
              messages.map((message, index) => {
                const previous = messages[index - 1];
                const showDay =
                  !previous ||
                  new Date(previous.created_at).toDateString() !==
                    new Date(message.created_at).toDateString();
                return (
                  <React.Fragment key={message.id}>
                    {showDay && (
                      <p className="py-2 text-center text-[0.75rem] font-medium uppercase tracking-wider text-ink-faint">
                        {dayLabel(message.created_at)}
                      </p>
                    )}
                    <div className={`flex ${message.mine ? 'justify-end' : 'justify-start'}`}>
                      {message.deleted_for_all ? (
                        <div
                          className={`max-w-[80%] rounded-2xl border border-hairline bg-sunken px-4 py-2 text-[0.75rem] italic leading-relaxed text-ink-muted ${
                            message.mine ? 'rounded-br-md' : 'rounded-bl-md'
                          }`}
                        >
                          <p>This message was deleted</p>
                          <p className="mt-1 text-right text-[0.75rem] not-italic text-ink-faint">
                            {timeLabel(message.created_at)}
                          </p>
                        </div>
                      ) : (
                        <div
                          onPointerDown={(event) => startLongPress(message, event)}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onPointerMove={checkLongPressMove}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            cancelLongPress();
                            menuOpenedAt.current = Date.now();
                            setMenuFor(message);
                          }}
                          className={`max-w-[80%] select-none rounded-2xl px-4 py-2 text-[0.875rem] leading-relaxed ${
                            message.mine
                              ? 'rounded-br-md bg-brand text-white'
                              : 'rounded-bl-md bg-night text-night-ink'
                          }`}
                          style={{ WebkitTouchCallout: 'none' }}
                        >
                          <p className="whitespace-pre-line break-words">{message.body}</p>
                          <p
                            className={`mt-1 text-right text-[0.75rem] ${
                              message.mine ? 'text-white/70' : 'text-white/55'
                            }`}
                          >
                            {timeLabel(message.created_at)}
                          </p>
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })
            )}
            {otherTyping && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md bg-night px-4 py-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/70" style={{ animationDelay: '0ms' }} />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/70" style={{ animationDelay: '120ms' }} />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/70" style={{ animationDelay: '240ms' }} />
                  </span>
                </div>
              </div>
            )}
            <div ref={bottom} />
          </div>

          {/* Composer — text only. */}
          {locked ? (
            <div className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+7rem)] mt-4 rounded-lg border border-gold-line bg-gold-soft p-4 md:bottom-4">
              <p className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
                <Lock className="h-4 w-4" />
                {access?.reason === 'plan_expired'
                  ? 'Your plan has ended'
                  : 'Your free chat time has ended'}
              </p>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                Upgrade to keep chatting with your connections.
              </p>
              <Link to="/plans" className="btn-primary mt-3 w-full !min-h-[42px] !text-[0.875rem]">
                <Sparkles className="h-4 w-4" />
                Upgrade to keep chatting
              </Link>
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
              className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+7rem)] mt-4 flex items-end gap-2 rounded-2xl border border-hairline bg-raised p-2 shadow-raise md:bottom-4"
            >
              <textarea
                rows={1}
                value={draft}
                maxLength={2000}
                onChange={(event) => handleDraftChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                onFocus={() => {
                  scrollToBottom();
                }}
                placeholder="Write a message"
                aria-label="Message"
                className="max-h-32 min-h-[44px] flex-1 resize-none bg-transparent px-2 py-2 text-base leading-relaxed text-ink placeholder:text-ink-faint focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white disabled:opacity-40"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          )}

          {error && (
            <p role="alert" className="mt-2 text-[0.75rem] text-brand">
              {error}
            </p>
          )}
        </div>
      </div>

      {showNew && (
        <button
          type="button"
          onClick={() => {
            scrollToBottom(true);
            setShowNew(false);
          }}
          className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+7rem)] right-4 z-[55] rounded-full bg-brand px-4 py-2 text-[0.75rem] font-semibold text-white shadow-lift"
        >
          New message
        </button>
      )}

      {/* Long-press menu */}
      {menuFor && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 px-4 pb-24 sm:items-center sm:pb-4"
          onClick={() => {
            // The pointer-up that ends a long press also fires a click on this
            // new backdrop; ignore that one so the menu stays open.
            if (Date.now() - menuOpenedAt.current < 400) return;
            setMenuFor(null);
          }}
          role="presentation"
        >
          <div
            role="menu"
            aria-label="Message options"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-hairline bg-raised shadow-raise"
          >
            <p className="truncate border-b border-hairline px-4 py-3 text-[0.75rem] text-ink-muted">
              {menuFor.body}
            </p>
            {menuFor.mine && !menuFor.deleted_for_all && (
              <button
                type="button"
                role="menuitem"
                disabled={deleting}
                onClick={() => void removeMessage('everyone')}
                className="flex w-full items-center gap-3 border-b border-hairline px-4 py-4 text-left text-[0.875rem] font-medium text-brand disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Delete for everyone
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              disabled={deleting}
              onClick={() => void removeMessage('me')}
              className="flex w-full items-center gap-3 border-b border-hairline px-4 py-4 text-left text-[0.875rem] font-medium text-ink disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Delete for me
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void copyMessage(menuFor.body)}
              className="flex w-full items-center gap-3 border-b border-hairline px-4 py-4 text-left text-[0.875rem] font-medium text-ink"
            >
              <Copy className="h-4 w-4" />
              Copy
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => setMenuFor(null)}
              className="flex w-full items-center gap-3 px-4 py-4 text-left text-[0.875rem] font-medium text-ink-muted"
            >
              <X className="h-4 w-4" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+7rem)] left-1/2 z-[60] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-[0.75rem] font-medium text-ivory shadow-raise"
        >
          {toast}
        </div>
      )}
    </MemberShell>
  );
};

export default ChatThreadPage;
