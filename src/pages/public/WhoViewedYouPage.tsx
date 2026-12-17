import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Loader2, Lock, MapPin, MessageCircle, UserRound } from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { BackButton } from '../../components/BackButton';
import { memberKeys } from '../../lib/queryClient';
import { useConnections, useMemberIdentity } from '../../hooks/useMemberData';
import { useBadgeColors } from '../../hooks/useBadge';
import { signedPhotoUrls } from '../../services/memberProfile';
import { fetchContact, useConnection, whatsappUrl } from '../../services/interests';
import {
  fetchMyProfileViews,
  markProfileViewsSeen,
  type ProfileViewer,
} from '../../services/profileViews';

interface Row extends ProfileViewer {
  photoUrl: string | null;
  badgeColor?: string | null;
  badgeCheckColor?: string | null;
}

function firstName(name: string) {
  return (name || 'Member').split(' ')[0];
}

const ViewRow: React.FC<{
  item: Row;
  left: number;
  unlimited: boolean;
  known: boolean;
  busy: boolean;
  confirming: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  onWhatsApp: () => void;
}> = ({ item, left, unlimited, known, busy, confirming, onAsk, onCancel, onConfirm, onWhatsApp }) => {
  const outOfConnections = known && !unlimited && left <= 0;

  return (
    <div className="flex items-start gap-3 rounded-lg border border-hairline bg-raised p-4">
      <Link
        to={`/mates/${item.profile_id}`}
        className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-sunken ring-1 ring-hairline"
        aria-label={`Open ${item.full_name}'s profile`}
      >
        {item.photoUrl ? (
          <img
            src={item.photoUrl}
            alt=""
            width={56}
            height={56}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-ink-faint">
            <UserRound className="h-5 w-5" />
          </span>
        )}
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link
            to={`/mates/${item.profile_id}`}
            className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink hover:underline"
          >
            {firstName(item.full_name)}
            {item.age ? `, ${item.age}` : ''}
            {item.verified && (
              <BadgeCheck
                size={14}
                color={item.badgeColor || '#3B82F6'}
                checkColor={item.badgeCheckColor || '#FFFFFF'}
              />
            )}
          </Link>
          {(item.state_of_residence || item.country_of_residence) && (
            <span className="inline-flex items-center gap-1 text-[0.75rem] text-ink-faint">
              <MapPin className="h-3 w-3" />
              {item.state_of_residence || item.country_of_residence}
            </span>
          )}
        </div>

        {item.occupation && <p className="text-[0.75rem] text-ink-muted">{item.occupation}</p>}
        <p className="mt-2 text-[0.75rem] text-ink-faint">Viewed {item.viewed_label}</p>

        {item.connected ? (
          <button
            type="button"
            onClick={onWhatsApp}
            className="btn-secondary mt-2 !min-h-[36px] !text-[0.75rem]"
          >
            <MessageCircle className="h-3.5 w-3.5" /> Connect on WhatsApp
          </button>
        ) : confirming ? (
          <div className="mt-2 rounded-md border border-hairline bg-sunken px-3 py-3">
            <p className="text-[0.75rem] leading-relaxed text-ink-soft">
              {unlimited
                ? `Use a connection to connect with ${firstName(item.full_name)}?`
                : `Use 1 of your ${left} ${left === 1 ? 'connection' : 'connections'} to connect with ${firstName(item.full_name)}?`}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={onConfirm}
                disabled={busy}
                className="btn-primary !min-h-[34px] flex-1 !text-[0.75rem] disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Yes, connect
              </button>
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="btn-quiet !min-h-[34px] flex-1 !text-[0.75rem]"
              >
                Not now
              </button>
            </div>
          </div>
        ) : outOfConnections ? (
          <Link to="/plans" className="btn-secondary mt-2 !min-h-[36px] !text-[0.75rem]">
            <Lock className="h-3.5 w-3.5" /> Upgrade to connect
          </Link>
        ) : (
          <button
            type="button"
            onClick={onAsk}
            className="btn-primary mt-2 !min-h-[36px] !text-[0.75rem]"
          >
            <MessageCircle className="h-3.5 w-3.5" /> Connect
          </button>
        )}
      </div>
    </div>
  );
};

const RowSkeletons = () => (
  <div className="space-y-3" aria-hidden>
    {Array.from({ length: 3 }).map((_, index) => (
      <div key={index} className="flex items-start gap-3 rounded-lg border border-hairline bg-raised p-4">
        <div className="h-14 w-14 shrink-0 animate-pulse rounded-full bg-sunken" />
        <div className="flex-1 space-y-2 py-1">
          <div className="h-3 w-1/3 animate-pulse rounded bg-sunken" />
          <div className="h-2.5 w-1/4 animate-pulse rounded bg-sunken" />
          <div className="h-2.5 w-2/3 animate-pulse rounded bg-sunken" />
        </div>
      </div>
    ))}
  </div>
);

export const WhoViewedYouPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const connections = useConnections();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seen = useRef(false);

  useEffect(() => {
    document.title = 'Who viewed you | MySoulmates';
  }, []);

  useEffect(() => {
    if (identity.loading) return;
    if (!identity.userId) navigate('/login?next=/viewed-you', { replace: true });
  }, [identity.loading, identity.userId, navigate]);

  const viewsQuery = useQuery({
    queryKey: memberKeys.profileViews,
    queryFn: async () => {
      const next = await fetchMyProfileViews();
      const paths = next.viewers
        .map((viewer) => viewer.photo_path)
        .filter((path): path is string => Boolean(path));
      const photos = await signedPhotoUrls(paths);
      return { data: next, photos };
    },
    enabled: Boolean(identity.userId),
    staleTime: 60 * 1000,
  });

  // Opening this screen is what clears the count and the bell's dot. It runs
  // once per visit, after the list has actually loaded.
  useEffect(() => {
    if (seen.current || !viewsQuery.data) return;
    seen.current = true;
    if (viewsQuery.data.data.unseen_count <= 0) return;
    void (async () => {
      await markProfileViewsSeen();
      queryClient.setQueryData(memberKeys.profileViews, (current: typeof viewsQuery.data) =>
        current
          ? {
              ...current,
              data: { ...current.data, unseen_count: 0 },
            }
          : current
      );
      if (identity.userId) {
        await queryClient.invalidateQueries({
          queryKey: memberKeys.notifications(identity.userId),
        });
      }
    })();
  }, [viewsQuery.data, queryClient, identity.userId]);

  const data = viewsQuery.data?.data;
  const photos = viewsQuery.data?.photos ?? {};

  const colorIds = data?.viewers.map((viewer) => viewer.profile_id) ?? [];
  const badgeColors = useBadgeColors(colorIds);

  const rows: Row[] =
    data?.viewers.map((viewer) => ({
      ...viewer,
      photoUrl: viewer.photo_path ? photos[viewer.photo_path] ?? null : null,
      badgeColor: badgeColors.data?.[viewer.profile_id]?.badge_color,
      badgeCheckColor: badgeColors.data?.[viewer.profile_id]?.badge_check_color,
    })) ?? [];

  const connect = async (item: Row) => {
    setConfirmId(null);
    setBusyId(item.profile_id);
    setError(null);

    const result = await useConnection(item.profile_id);
    setBusyId(null);

    if (!result.ok) {
      if (result.error === 'limit_reached') {
        // The server is the source of truth for the balance; a refresh shows
        // the locked button and the upgrade prompt.
        if (identity.userId) {
          await queryClient.invalidateQueries({ queryKey: memberKeys.plan(identity.userId) });
        }
        setError('You have used all your connections. Upgrade to keep connecting.');
        return;
      }
      setError('We could not connect you just now. Please try again.');
      return;
    }

    queryClient.setQueryData(memberKeys.profileViews, (current: typeof viewsQuery.data) =>
      current
        ? {
            ...current,
            data: {
              ...current.data,
              viewers: current.data.viewers.map((viewer) =>
                viewer.profile_id === item.profile_id ? { ...viewer, connected: true } : viewer
              ),
            },
          }
        : current
    );
    if (identity.userId) {
      await queryClient.invalidateQueries({ queryKey: memberKeys.plan(identity.userId) });
    }

    const number = result.contact ?? (await fetchContact(item.profile_id));
    if (number) {
      window.open(whatsappUrl(number, firstName(item.full_name)), '_blank', 'noopener,noreferrer');
    }
  };

  const openWhatsApp = async (item: Row) => {
    const number = await fetchContact(item.profile_id);
    if (!number) {
      setError('That number is not available right now.');
      return;
    }
    window.open(whatsappUrl(number, firstName(item.full_name)), '_blank', 'noopener,noreferrer');
  };

  const refresh = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: memberKeys.profileViews });
  }, [queryClient]);

  const count = data?.count_7d ?? 0;
  const busy = viewsQuery.isPending;

  return (
    <MemberShell active="discover">
      <PullToRefresh onRefresh={refresh}>
        <div className="shell py-6 sm:py-8">
          <div className="mx-auto max-w-2xl">
            <BackButton label="Back" fallback="/dashboard" className="mb-3" />

            <p className="eyebrow">Profile views</p>
            <h1 className="mt-1 font-display text-[clamp(1.5rem,4.5vw,1.9rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
              Who viewed you
            </h1>
            <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
              {count === 0
                ? 'Nobody has viewed your profile in the last 7 days. Keep your photos fresh — it helps.'
                : count === 1
                  ? '1 person viewed your profile in the last 7 days.'
                  : `${count} people viewed your profile in the last 7 days.`}
            </p>

            {error && (
              <p role="alert" className="mt-3 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                {error}
              </p>
            )}

            <div className="mt-4 space-y-3">
              {busy ? (
                <RowSkeletons />
              ) : viewsQuery.error ? (
                <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-8 text-center">
                  <p className="text-[0.875rem] font-semibold text-ink">This list did not load</p>
                  <button
                    type="button"
                    onClick={() => void viewsQuery.refetch()}
                    className="btn-secondary mt-3"
                  >
                    Try again
                  </button>
                </div>
              ) : rows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-12 text-center">
                  <Eye className="mx-auto h-6 w-6 text-ink-faint" />
                  <p className="mt-2 text-[0.875rem] font-semibold text-ink">
                    No profile views yet
                  </p>
                  <p className="mx-auto mt-1 max-w-xs text-[0.75rem] leading-relaxed text-ink-muted">
                    When someone opens your profile, they will appear here. They are never told that
                    you can see them.
                  </p>
                  <Link to="/dashboard" className="btn-secondary mt-4">
                    Back to Discover
                  </Link>
                </div>
              ) : (
                rows.map((item) => (
                  <ViewRow
                    key={item.profile_id}
                    item={item}
                    left={connections.left}
                    unlimited={connections.unlimited}
                    known={connections.known}
                    busy={busyId === item.profile_id}
                    confirming={confirmId === item.profile_id}
                    onAsk={() => {
                      setError(null);
                      setConfirmId(item.profile_id);
                    }}
                    onCancel={() => setConfirmId(null)}
                    onConfirm={() => void connect(item)}
                    onWhatsApp={() => void openWhatsApp(item)}
                  />
                ))
              )}
            </div>

            <p className="mt-4 rounded-md border border-hairline bg-sunken px-3 py-2 text-[0.75rem] leading-relaxed text-ink-soft">
              Profile views are private. People who open your profile are not told that you can see
              them, and you will never see an exact time.
            </p>
          </div>
        </div>
      </PullToRefresh>
    </MemberShell>
  );
};
