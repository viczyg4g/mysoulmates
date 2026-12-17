import React, { useEffect, useRef, useState } from 'react';
import { Check, Megaphone, X } from 'lucide-react';
import {
  MemberAnnouncement,
  fetchActiveAnnouncement,
  markAnnouncementSeen,
} from '../../services/announcements';

/**
 * Admin broadcast notice.
 *
 * Every signed-in member sees the live message at the top of their account the
 * first time it is live, and hears a short chime with it. Browsers block sound
 * until the member has interacted with the page, so the chime is retried on the
 * first tap. The receipt is stored per account, so it does not nag.
 */
export const AnnouncementNotice: React.FC<{ className?: string }> = ({ className }) => {
  const [announcement, setAnnouncement] = useState<MemberAnnouncement | null>(null);
  const [visible, setVisible] = useState(false);
  const chimePlayed = useRef(false);
  const visibleRef = useRef(false);
  const dismissedIds = useRef<Set<string>>(new Set());

  visibleRef.current = visible;

  const playChime = () => {
    if (chimePlayed.current) return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      const ctx = new AudioCtor();
      const start = ctx.currentTime + 0.02;

      [880, 1174.66].forEach((frequency, index) => {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        const at = start + index * 0.18;
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.14, at + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.36);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.4);
      });

      // Only count it once the browser actually let us make noise.
      if (ctx.state === 'running') chimePlayed.current = true;
      ctx.resume?.().catch(() => undefined);
      if (!chimePlayed.current) {
        // Suspended until a gesture: the retry below plays it for real.
        window.setTimeout(() => {
          if (ctx.state === 'running') chimePlayed.current = true;
          ctx.close().catch(() => undefined);
        }, 1400);
      } else {
        window.setTimeout(() => ctx.close().catch(() => undefined), 1400);
      }
    } catch {
      /* sound is a bonus; never let it break the page */
    }
  };

  useEffect(() => {
    let active = true;

    const check = async () => {
      const { announcement: live, seen } = await fetchActiveAnnouncement();
      if (!active) return;
      if (!live) {
        setVisible(false);
        return;
      }
      if (seen || dismissedIds.current.has(live.id)) return;
      setAnnouncement(live);
      setVisible(true);
      playChime();
    };

    check();

    // A message published while the member is browsing arrives without a reload.
    const timer = window.setInterval(check, 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);

    // Autoplay is usually blocked before the first gesture: retry once then.
    const retrySound = () => {
      if (visibleRef.current) playChime();
    };
    window.addEventListener('pointerdown', retrySound, { once: true });

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', retrySound);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const acknowledge = () => {
    if (announcement) {
      dismissedIds.current.add(announcement.id);
      markAnnouncementSeen(announcement.id);
    }
    setVisible(false);
  };

  if (!visible || !announcement) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-announcement-notice
      className={`animate-drop-in border-b border-brand-line bg-brand text-white ${className ?? ''}`}
    >
      <div className="shell flex items-start gap-3 py-4">
        <span className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
          <Megaphone className="h-[1.1rem] w-[1.1rem]" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="label-caps text-gold-soft">Message from MySoulmates</p>
          <p className="mt-1 text-[0.875rem] font-semibold leading-tight">{announcement.title}</p>
          <p className="mt-1 whitespace-pre-line text-[0.75rem] leading-relaxed text-white/85">
            {announcement.body}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={acknowledge}
            className="inline-flex items-center gap-2 rounded-md bg-white px-3 py-2 text-[0.75rem] font-semibold text-brand transition-colors hover:bg-ivory"
          >
            <Check className="h-3.5 w-3.5" />
            Got it
          </button>
          <button
            type="button"
            onClick={acknowledge}
            aria-label="Dismiss message"
            className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
