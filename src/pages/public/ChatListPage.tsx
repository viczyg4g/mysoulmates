/**
 * The chat list: one row per conversation, newest first.
 * Text only — there is no attach, mic or camera control anywhere in chat.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Lock, MessageCircle, Sparkles } from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { fetchChatList } from '../../services/chat';
import { signedPhotoUrls } from '../../services/memberProfile';

function whenLabel(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const ChatListPage: React.FC = () => {
  const listQuery = useQuery({
    queryKey: ['chat', 'list'],
    queryFn: async () => {
      const { access, items } = await fetchChatList();
      const signed = await signedPhotoUrls(items.map((item) => item.photo_path));
      return {
        access,
        items: items.map((item) => ({
          ...item,
          photoUrl: item.photo_path ? signed[item.photo_path] ?? null : null,
        })),
      };
    },
    refetchInterval: 15000,
  });

  const access = listQuery.data?.access;
  const items = listQuery.data?.items ?? [];
  const locked = Boolean(access?.enabled) && access?.allowed === false;

  return (
    <MemberShell active="chat">
      <div className="shell py-6 sm:py-8">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Messages</p>
              <h1 className="mt-1 font-display text-[clamp(1.4rem,4.5vw,1.85rem)] font-semibold leading-tight text-ink">
                Chat
              </h1>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-brand">
              <MessageCircle className="h-5 w-5" />
            </span>
          </div>

          {locked && (
            <div className="mt-4 rounded-lg border border-gold-line bg-gold-soft p-4">
              <p className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
                <Lock className="h-4 w-4" />
                {access?.reason === 'plan_expired'
                  ? 'Your plan has ended'
                  : 'Your free chat time has ended'}
              </p>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                You can still read your conversations. Upgrade to keep chatting.
              </p>
              <Link to="/plans" className="btn-primary mt-3 w-full !min-h-[42px] !text-[0.875rem]">
                <Sparkles className="h-4 w-4" />
                Upgrade to keep chatting
              </Link>
            </div>
          )}

          {listQuery.isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-brand" />
            </div>
          ) : items.length === 0 ? (
            <div className="mt-6 rounded-lg border border-hairline bg-raised p-6 text-center">
              <p className="text-[0.875rem] font-semibold text-ink">No conversations yet</p>
              <p className="mx-auto mt-1 max-w-xs text-[0.75rem] leading-relaxed text-ink-muted">
                Open a profile and tap Chat. A new chat uses one connection, the same as Connect.
              </p>
              <Link to="/dashboard" className="btn-secondary mt-4">
                Find someone
              </Link>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-raised">
              {items.map((item) => (
                <li key={item.thread_id}>
                  <Link
                    to={`/chat/${item.thread_id}`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-ivory"
                  >
                    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-sunken">
                      {item.photoUrl ? (
                        <img
                          src={item.photoUrl}
                          alt=""
                          width={48}
                          height={48}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[0.75rem] font-semibold text-ink-muted">
                          {item.full_name?.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[0.875rem] font-semibold text-ink">
                          {item.full_name}
                        </span>
                        {item.verified && (
                          <BadgeCheck size={15} color="#3B82F6" checkColor="#FFFFFF" title="Verified" />
                        )}
                      </span>
                      <span className="mt-1 block truncate text-[0.75rem] text-ink-muted">
                        {item.last_message
                          ? `${item.last_mine ? 'You: ' : ''}${item.last_message}`
                          : 'Say hello'}
                      </span>
                    </span>

                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[0.75rem] text-ink-faint">{whenLabel(item.last_at)}</span>
                      {item.unread > 0 && (
                        <span className="min-w-[18px] rounded-full bg-brand px-2 text-center text-[0.75rem] font-bold leading-[18px] text-white">
                          {item.unread > 9 ? '9+' : item.unread}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </MemberShell>
  );
};

export default ChatListPage;
