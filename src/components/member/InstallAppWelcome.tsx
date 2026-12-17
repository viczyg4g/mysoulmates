import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, X } from 'lucide-react';
import { useMemberSession } from '../../lib/memberSession';
import {
  hasInstallPrompt,
  isAppleMobile,
  isAppInstalled,
  isMobileBrowser,
  rememberInstallPromptDismissed,
  subscribeToInstallPrompt,
  wasInstallPromptDismissed,
} from '../../lib/pwa';
import { startInstall } from '../../lib/installApp';
import { useBackToClose } from '../../hooks/useBackToClose';
import { DownloadAppSheet } from './DownloadAppSheet';

/** Member screens only: never over the public funnel or the admin console. */
const MEMBER_ROUTES = ['/dashboard', '/profile-setup', '/interests', '/plans', '/me', '/boost'];

function isMemberArea(pathname: string): boolean {
  if (pathname.startsWith('/mates/')) return true;
  return MEMBER_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/**
 * "Get MySoulmates on your phone" — one nudge, after registering or on the
 * first member visit, and never again for a week once answered.
 *
 * It waits for anything already on screen (a broadcast notice, the contact
 * preference question) so two overlays are never stacked. A member who already
 * runs the installed app is never asked.
 */
export const InstallAppWelcome: React.FC = () => {
  const location = useLocation();
  const { loading, session } = useMemberSession();

  const [open, setOpen] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const offered = useRef(false);

  const dismiss = () => {
    rememberInstallPromptDismissed();
    setOpen(false);
  };

  // Phone BACK closes the nudge like every other overlay on the site.
  useBackToClose(open, dismiss);

  useEffect(() => {
    if (offered.current || loading || !session) return;
    if (!isMemberArea(location.pathname)) return;
    if (isAppInstalled() || wasInstallPromptDismissed()) return;
    if (!hasInstallPrompt() && !isAppleMobile() && !isMobileBrowser()) return;

    offered.current = true;
    let cancelled = false;
    let attempts = 0;
    let timer = 0;

    const reveal = () => {
      if (cancelled || isAppInstalled()) return;
      if (wasInstallPromptDismissed()) return;

      // Something is already open — the welcome notice or a one-time question.
      // Give it room, and if it stays up for a full minute simply skip today.
      const busy = document.querySelector(
        '[data-announcement-notice], [role="dialog"][aria-modal="true"]'
      );
      if (busy) {
        attempts += 1;
        if (attempts < 40) timer = window.setTimeout(reveal, 1500);
        return;
      }

      setOpen(true);
    };

    timer = window.setTimeout(reveal, 1200);

    // Installed in another tab while this one is open: nothing left to offer.
    const unsubscribe = subscribeToInstallPrompt(() => {
      if (isAppInstalled()) setOpen(false);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [loading, session, location.pathname]);

  const handleInstall = async () => {
    // Treated as an answer either way: the browser asked, or the steps were shown.
    rememberInstallPromptDismissed();
    setOpen(false);
    const outcome = await startInstall();
    if (outcome === 'manual') {
      window.setTimeout(() => setShowSteps(true), 120);
    }
  };

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-welcome-title"
          className="fixed inset-0 z-[80] flex items-end justify-center bg-scrim/60 p-3 sm:items-center"
          onClick={dismiss}
        >
          <div
            className="relative w-full max-w-sm rounded-lg border border-hairline bg-raised p-5 shadow-raise"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={dismiss}
              aria-label="Close install message"
              className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>

            <img
              src="/icons/icon-192.png"
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 rounded-[14px] shadow-raise"
            />

            <h2
              id="install-welcome-title"
              className="mt-3 pr-8 font-display text-[1.3rem] font-semibold leading-tight text-ink"
            >
              Get MySoulmates on your phone 📲
            </h2>
            <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
              Install the app to get notified instantly when someone shows interest, and open your
              matches with one tap.
            </p>

            <button
              type="button"
              onClick={() => void handleInstall()}
              className="btn-primary mt-6 w-full"
            >
              <Download className="h-4 w-4" />
              Download app
            </button>
            <button type="button" onClick={dismiss} className="btn-quiet mt-2 w-full">
              Not now
            </button>
          </div>
        </div>
      )}

      <DownloadAppSheet open={showSteps} onClose={() => setShowSteps(false)} />
    </>
  );
};
