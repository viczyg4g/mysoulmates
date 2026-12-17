import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCheck, Loader2, X } from 'lucide-react';
import { memberKeys } from '../../lib/queryClient';
import { useBackToClose } from '../../hooks/useBackToClose';
import {
  enablePush,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  playNotificationSound,
  pushPermission,
  pushSupported,
  isIosNeedingInstall,
  rememberPushPromptDismissed,
  soundPreference,
  subscribeToNotifications,
  timeAgo,
  wasPushPromptDismissed,
  type AppNotification,
} from '../../services/notifications';

interface Props {
  userId: string;
  /** Called after a notification is opened, e.g. to leave a modal state. */
  onOpen?: () => void;
  /** Lets the dark admin bar use its own icon colours. */
  buttonClassName?: string;
}

/** Bell, unread badge, live list, toast and the friendly push opt-in card. */
export const NotificationBell: React.FC<Props> = ({ userId, onOpen, buttonClassName }) => {
  const navigate = useNavigate();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** The list is portalled to <body> and placed from the bell's real box, so
   *  it can never hang off the left edge on a narrow phone. */
  const [panelBox, setPanelBox] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<AppNotification | null>(null);
  const [pushCard, setPushCard] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState<string | null>(null);
  /** Bumped when the app returns to the foreground: forces a fresh channel. */
  const [resumeTick, setResumeTick] = useState(0);

  // Phone BACK closes the panel before it leaves the page.
  useBackToClose(open, () => setOpen(false));

  /** The list is shared cache: opening the bell paints instantly. */
  const notificationsQuery = useQuery({
    queryKey: memberKeys.notifications(userId),
    queryFn: () => fetchNotifications(30),
    enabled: Boolean(userId),
    staleTime: 60 * 1000,
    placeholderData: (previous) => previous,
  });

  const items = notificationsQuery.data ?? [];
  const loading = notificationsQuery.isPending;
  const unread = items.filter((item) => !item.is_read).length;

  const load = useCallback(async () => {
    await notificationsQuery.refetch();
  }, [notificationsQuery]);

  // A phone that suspended the app can leave the realtime socket closed for
  // good; coming back to the foreground re-subscribes so live interests keep
  // arriving without a reload.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setResumeTick((tick) => tick + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Live inserts: the bell updates, the chime plays and a tappable toast
  // appears. Sound is skipped when the member turned it off in My Profile.
  useEffect(() => {
    if (!userId) return;
    const key = memberKeys.notifications(userId);
    return subscribeToNotifications(userId, (notification) => {
      queryClient.setQueryData<AppNotification[]>(key, (current) => [
        notification,
        ...(current ?? []).filter((item) => item.id !== notification.id),
      ]);
      if (soundPreference()) playNotificationSound();
      setToast(notification);
    });
  }, [userId, queryClient, resumeTick]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Close on outside tap or Escape.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const placePanel = useCallback(() => {
    const anchor = buttonRef.current;
    if (!anchor) return;
    const gutter = 12;
    const viewportWidth = window.innerWidth;
    const rect = anchor.getBoundingClientRect();
    // On a phone the list is centred with equal gutters, which is where the
    // eye expects a pop-over and is always reachable with one thumb. From
    // tablet up it hangs under the bell like a normal dropdown.
    const isPhone = viewportWidth < 640;
    const width = Math.min(isPhone ? 360 : 320, viewportWidth - gutter * 2);
    const left = isPhone
      ? Math.round((viewportWidth - width) / 2)
      : Math.min(
          Math.max(rect.right - width, gutter),
          Math.max(gutter, viewportWidth - gutter - width)
        );
    const top = Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 180));
    setPanelBox({
      top,
      left,
      width,
      maxHeight: Math.max(180, window.innerHeight - top - gutter),
    });
  }, []);

  // Keep the panel glued to the bell as the page scrolls, rotates or resizes,
  // and always inside the visible area.
  useEffect(() => {
    if (!open) return;
    placePanel();
    const viewport = window.visualViewport;
    window.addEventListener('resize', placePanel);
    window.addEventListener('orientationchange', placePanel);
    window.addEventListener('scroll', placePanel, { passive: true });
    viewport?.addEventListener('resize', placePanel);
    return () => {
      window.removeEventListener('resize', placePanel);
      window.removeEventListener('orientationchange', placePanel);
      window.removeEventListener('scroll', placePanel);
      viewport?.removeEventListener('resize', placePanel);
    };
  }, [open, placePanel]);

  // Ask about push only after the member has settled in, and never twice in a
  // week after they tap Later.
  useEffect(() => {
    if (!pushSupported() || pushPermission() !== 'default' || wasPushPromptDismissed()) return;
    const timer = window.setTimeout(() => setPushCard(true), 7000);
    return () => window.clearTimeout(timer);
  }, []);

  const openNotification = async (notification: AppNotification) => {
    if (!notification.is_read) {
      const key = memberKeys.notifications(userId);
      queryClient.setQueryData<AppNotification[]>(key, (current) =>
        (current ?? []).map((item) =>
          item.id === notification.id ? { ...item, is_read: true } : item
        )
      );
      void markNotificationRead(notification.id);
    }
    setToast(null);
    setOpen(false);
    onOpen?.();
    // An "interest received" now opens the Likes tab; everything else keeps
    // the destination the notification already carries.
    navigate(notification.type === 'new_interest' ? '/likes' : notification.url || '/interests');
  };

  const markAll = async () => {
    const key = memberKeys.notifications(userId);
    queryClient.setQueryData<AppNotification[]>(key, (current) =>
      (current ?? []).map((item) => ({ ...item, is_read: true }))
    );
    await markAllNotificationsRead(userId);
  };

  const turnOnPush = async () => {
    setPushBusy(true);
    setPushNote(null);
    const result = await enablePush(userId);
    setPushBusy(false);
    if (result.ok) {
      setPushCard(false);
      return;
    }
    if (result.error === 'denied') {
      setPushNote('Notifications are blocked in your browser settings.');
    } else if (result.error === 'not_configured') {
      setPushNote('Push is not configured yet.');
    } else if (result.error === 'unsupported') {
      setPushNote('This browser does not support push notifications.');
    } else {
      setPushNote('We could not turn on notifications. Please try again.');
    }
  };

  const dismissPush = () => {
    rememberPushPromptDismissed();
    setPushCard(false);
  };

  const iosGuide = isIosNeedingInstall();

  return (
    <>
      <div ref={panelRef} className="relative shrink-0">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => {
            const next = !open;
            setOpen(next);
            // Refresh quietly only when the cached list is already stale.
            if (next && notificationsQuery.isStale) void load();
          }}
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          aria-haspopup="menu"
          aria-expanded={open}
          className={
            buttonClassName ||
            'tap-target relative rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink'
          }
        >
          {unread > 0 ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c8102e] px-1 text-[0.75rem] font-bold leading-none text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>

        {open &&
          panelBox &&
          createPortal(
          <div
            ref={panelRef}
            role="menu"
            aria-label="Notifications"
            style={{
              top: panelBox.top,
              left: panelBox.left,
              width: panelBox.width,
              maxHeight: panelBox.maxHeight,
            }}
            className="fixed z-[75] flex flex-col overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-3 py-3">
              <p className="text-[0.75rem] font-semibold text-ink">Notifications</p>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markAll}
                  className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-brand hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-brand" />
                </div>
              ) : items.length === 0 ? (
                <p className="px-4 py-8 text-center text-[0.75rem] leading-relaxed text-ink-muted">
                  Nothing yet. When someone is interested in you, it will show up here.
                </p>
              ) : (
                items.map((notification) => (
                  <button
                    key={notification.id}
                    type="button"
                    role="menuitem"
                    onClick={() => void openNotification(notification)}
                    className={`block w-full border-b border-hairline px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-ivory ${
                      notification.is_read ? '' : 'bg-brand-soft/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
                          notification.is_read ? 'bg-transparent' : 'bg-brand'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-[0.75rem] font-semibold leading-snug text-ink">
                          {notification.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[0.75rem] leading-relaxed text-ink-muted">
                          {notification.body}
                        </p>
                        <p className="mt-1 text-[0.75rem] text-ink-faint">
                          {timeAgo(notification.created_at)}
                        </p>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpen?.();
                navigate('/interests');
              }}
              className="block w-full shrink-0 border-t border-hairline px-3 py-3 text-center text-[0.75rem] font-semibold text-brand hover:bg-ivory"
            >
              Open Interests
            </button>
          </div>,
          document.body
        )}
      </div>

      {toast && (
        <button
          type="button"
          onClick={() => void openNotification(toast)}
          className="fixed left-1/2 top-3 z-[80] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-lg border border-hairline bg-raised px-4 py-3 text-left shadow-raise"
        >
          <p className="text-[0.875rem] font-semibold text-ink">{toast.title}</p>
          <p className="mt-1 line-clamp-2 text-[0.75rem] leading-relaxed text-ink-muted">
            {toast.body}
          </p>
        </button>
      )}

      {pushCard && !open && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+7rem)] left-3 right-3 z-40 rounded-lg border border-hairline bg-raised p-4 shadow-raise md:bottom-6 md:left-auto md:right-5 md:w-80">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[0.875rem] font-semibold leading-snug text-ink">
              Turn on notifications so you never miss someone who's interested in you 💌
            </p>
            <button
              type="button"
              onClick={dismissPush}
              aria-label="Dismiss"
              className="-mr-1 -mt-1 rounded-full p-1 text-ink-faint hover:bg-sunken"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {iosGuide ? (
            <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
              To get notifications on iPhone: tap <strong>Share</strong> →{' '}
              <strong>Add to Home Screen</strong>, then open MySoulmates from your Home Screen.
            </p>
          ) : (
            <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
              We only ask your browser when you tap Turn on.
            </p>
          )}

          {pushNote && <p className="mt-2 text-[0.75rem] text-brand">{pushNote}</p>}

          <div className="mt-3 flex gap-2">
            {!iosGuide && (
              <button
                type="button"
                onClick={turnOnPush}
                disabled={pushBusy}
                className="btn-primary flex-1 !min-h-[38px] !text-[0.75rem] disabled:opacity-60"
              >
                {pushBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Turn on'}
              </button>
            )}
            <button type="button" onClick={dismissPush} className="btn-quiet !min-h-[38px] !text-[0.75rem]">
              Later
            </button>
          </div>
        </div>
      )}
    </>
  );
};
