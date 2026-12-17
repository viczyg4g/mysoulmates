import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Heart, Loader2, MapPin, MessageCircle, UserRound } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { BackButton } from '../../components/BackButton';
import { memberKeys } from '../../lib/queryClient';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { useBadgeColors } from '../../hooks/useBadge';
import { signedPhotoUrls } from '../../services/memberProfile';
import {
  fetchContact,
  fetchMyInterests,
  respondToInterest,
  whatsappUrl,
  type InterestItem,
  type MyInterests,
} from '../../services/interests';
import { timeAgo } from '../../services/notifications';

type Tab = 'received' | 'sent' | 'connected';

const TABS: { key: Tab; label: string }[] = [
  { key: 'received', label: 'Received' },
  { key: 'sent', label: 'Sent' },
  { key: 'connected', label: 'Connected' },
];

interface Row extends InterestItem {
  photoUrl: string | null;
  badgeColor?: string | null;
  badgeCheckColor?: string | null;
}

function firstName(name: string) {
  return (name || 'Member').split(' ')[0];
}

const InterestRow: React.FC<{
  item: Row;
  tab: Tab;
  busyId: string | null;
  onAnswer: (id: string, accept: boolean) => void;
  onConnect: (item: Row) => void;
}> = ({ item, tab, busyId, onAnswer, onConnect }) => (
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
        <Link to={`/mates/${item.profile_id}`} className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink hover:underline">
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
        {item.state_of_residence && (
          <span className="inline-flex items-center gap-1 text-[0.75rem] text-ink-faint">
            <MapPin className="h-3 w-3" /> {item.state_of_residence}
          </span>
        )}
      </div>
      {item.occupation && <p className="text-[0.75rem] text-ink-muted">{item.occupation}</p>}

      {item.note && (
        <p className="mt-2 rounded-sm bg-ivory px-3 py-2 text-[0.75rem] leading-relaxed text-ink-soft">
          “{item.note}”
        </p>
      )}

      <p className="mt-2 text-[0.75rem] text-ink-faint">
        {tab === 'sent'
          ? item.status === 'admin_reviewing' || item.status === 'admin_rejected'
            ? 'Introduction requested'
            : item.status === 'accepted' || item.status === 'admin_approved'
              ? 'Connected'
              : 'Interest sent'
          : timeAgo(item.created_at || '')}
      </p>

      {tab === 'received' && item.status === 'pending' && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => onAnswer(item.interest_id, true)}
            disabled={busyId === item.interest_id}
            className="btn-primary !min-h-[36px] flex-1 !text-[0.75rem] disabled:opacity-60"
          >
            {busyId === item.interest_id ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Heart className="h-3.5 w-3.5" />
            )}
            {item.type === 'intro_request' ? 'Accept introduction' : 'Interested too'}
          </button>
          <button
            type="button"
            onClick={() => onAnswer(item.interest_id, false)}
            disabled={busyId === item.interest_id}
            className="btn-quiet !min-h-[36px] flex-1 !text-[0.75rem]"
          >
            Not now
          </button>
        </div>
      )}

      {tab === 'received' && item.status === 'accepted' && (
        <p className="mt-2 inline-flex items-center gap-1 text-[0.75rem] font-medium text-trust">
          <Check className="h-3.5 w-3.5" /> Connected
        </p>
      )}

      {(tab === 'connected' || (tab === 'received' && item.status === 'accepted')) && (
        <button
          type="button"
          onClick={() => onConnect(item)}
          className="btn-secondary mt-2 !min-h-[36px] !text-[0.75rem]"
        >
          <MessageCircle className="h-3.5 w-3.5" /> Connect on WhatsApp
        </button>
      )}
    </div>
  </div>
);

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

export const InterestsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const [searchParams, setSearchParams] = useSearchParams();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The tab lives in the URL (replaced, not pushed), so BACK leaves Interests
  // in one step instead of walking through every tab the member tapped.
  const tabParam = searchParams.get('tab');
  const tab: Tab = TABS.some((item) => item.key === tabParam)
    ? (tabParam as Tab)
    : 'received';

  const setTab = (next: Tab) => {
    setSearchParams(next === 'received' ? {} : { tab: next }, { replace: true });
  };

  useEffect(() => {
    document.title = 'Interests | MySoulmates';
  }, []);

  useEffect(() => {
    if (identity.loading) return;
    if (!identity.userId) navigate('/login?next=/interests', { replace: true });
  }, [identity.loading, identity.userId, navigate]);

  const interestsQuery = useQuery({
    queryKey: memberKeys.interests,
    queryFn: async () => {
      const next = await fetchMyInterests();
      const all = [...next.received, ...next.sent, ...next.connected]
        .map((item) => item.photo_path)
        .filter((path): path is string => Boolean(path));
      const photos = await signedPhotoUrls(all);
      return { data: next as MyInterests, photos };
    },
    enabled: Boolean(identity.userId),
    staleTime: 60 * 1000,
  });

  const mutation = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      respondToInterest(id, accept),
    onSuccess: (result, variables) => {
      if (!result.ok) {
        setError('We could not save that just now. Please try again.');
        return;
      }
      // Only the interests list changed — nothing else is refetched.
      void queryClient.invalidateQueries({ queryKey: memberKeys.interests });
      if (variables.accept) setTab('connected');
    },
  });

  const answer = async (id: string, accept: boolean) => {
    setBusyId(id);
    setError(null);
    await mutation.mutateAsync({ id, accept });
    setBusyId(null);
  };

  const connect = async (item: Row) => {
    setError(null);
    const number = await fetchContact(item.profile_id);
    if (!number) {
      setError('That number is not available right now.');
      return;
    }
    window.open(whatsappUrl(number, firstName(item.full_name)), '_blank', 'noopener,noreferrer');
  };

  const data: MyInterests = interestsQuery.data?.data ?? { received: [], sent: [], connected: [] };
  const photos = interestsQuery.data?.photos ?? {};

  const colorIds = useMemo(
    () =>
      [
        ...new Set(
          [...data.received, ...data.sent, ...data.connected].map((item) => item.profile_id)
        ),
      ],
    [data]
  );
  const badgeColors = useBadgeColors(colorIds);

  const rows = useMemo<Row[]>(
    () =>
      data[tab].map((item) => ({
        ...item,
        photoUrl: item.photo_path ? photos[item.photo_path] ?? null : null,
        badgeColor: badgeColors.data?.[item.profile_id]?.badge_color,
        badgeCheckColor: badgeColors.data?.[item.profile_id]?.badge_check_color,
      })),
    [data, photos, tab, badgeColors.data]
  );

  /** Pull refreshes every tab at once — the query holds all three lists. */
  const refreshInterests = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: memberKeys.interests });
  }, [queryClient]);

  const counts = {
    received: data.received.length,
    sent: data.sent.length,
    connected: data.connected.length,
  };
  const busy = interestsQuery.isPending;

  return (
    <MemberShell active="discover">
      <PullToRefresh onRefresh={refreshInterests}>
      <div className="shell py-6 sm:py-8">
        <div className="mx-auto max-w-2xl">
          <BackButton label="Back" fallback="/dashboard" className="mb-3" />

          <p className="eyebrow">Connections</p>
          <h1 className="mt-1 font-display text-[clamp(1.5rem,4.5vw,1.9rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Interests
          </h1>
          <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
            You decide who reaches you. Nobody sees your WhatsApp number until you accept.
          </p>

          <div className="mt-4 flex gap-1 rounded-full border border-hairline bg-raised p-1" role="tablist">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => setTab(item.key)}
                className={`flex-1 rounded-full px-2 py-2 text-[0.75rem] font-semibold transition-colors ${
                  tab === item.key ? 'bg-brand text-white' : 'text-ink-muted hover:bg-ivory'
                }`}
              >
                {item.label}
                {counts[item.key] > 0 && (
                  <span className={`ml-1 text-[0.75rem] ${tab === item.key ? 'text-white/80' : 'text-ink-faint'}`}>
                    {counts[item.key]}
                  </span>
                )}
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="mt-3 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
              {error}
            </p>
          )}

          <div className="mt-4 space-y-3">
            {busy ? (
              <RowSkeletons />
            ) : interestsQuery.error ? (
              <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-8 text-center">
                <p className="text-[0.875rem] font-semibold text-ink">
                  Your interests did not load
                </p>
                <button
                  type="button"
                  onClick={() => void interestsQuery.refetch()}
                  className="btn-secondary mt-3"
                >
                  Try again
                </button>
              </div>
            ) : rows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-12 text-center">
                <p className="text-[0.875rem] font-semibold text-ink">
                  {tab === 'received'
                    ? 'No interests yet'
                    : tab === 'sent'
                      ? 'You have not sent an interest yet'
                      : 'No connections yet'}
                </p>
                <p className="mx-auto mt-1 max-w-xs text-[0.75rem] leading-relaxed text-ink-muted">
                  {tab === 'received'
                    ? 'When someone taps “I’m interested” on your profile, they appear here.'
                    : tab === 'sent'
                      ? 'Open a profile on your dashboard and send your first interest.'
                      : 'When an interest is accepted, you can connect on WhatsApp here.'}
                </p>
                {tab !== 'received' && (
                  <Link to="/dashboard" className="btn-secondary mt-4">
                    Browse profiles
                  </Link>
                )}
              </div>
            ) : (
              rows.map((item) => (
                <InterestRow
                  key={`${tab}-${item.interest_id}-${item.profile_id}`}
                  item={item}
                  tab={tab}
                  busyId={busyId}
                  onAnswer={answer}
                  onConnect={connect}
                />
              ))
            )}
          </div>

          <p className="mt-6 text-[0.75rem] leading-relaxed text-ink-faint">
            Take your time, meet in a public place first, and never send money to anyone you meet
            here.
          </p>
        </div>
      </div>
      </PullToRefresh>
    </MemberShell>
  );
};
