import React, { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import {
  hasInstallPrompt,
  isIos,
  isMobileBrowser,
  isStandalone,
  promptInstall,
  rememberInstallPromptDismissed,
  subscribeToInstallPrompt,
  wasInstallPromptDismissed,
} from '../lib/pwa';

/**
 * "Install app" call to action.
 *
 * Newcomers — anyone opening the site in a phone browser without the app
 * installed — see this straight away, and the browser's install sheet opens on
 * their first tap or scroll. Browsers only allow that sheet from a user
 * gesture, so the tap is all that is left for the visitor to do. iOS Safari has
 * no sheet at all, so it gets the Add to Home Screen steps instead.
 *
 * Dismissal is remembered for a week so the banner never nags.
 */
export const InstallAppPrompt: React.FC<{ className?: string }> = ({ className }) => {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const autoTried = useRef(false);

  useEffect(() => {
    if (isStandalone() || wasInstallPromptDismissed()) return;

    // Show when the browser offers an install, and on phones where the prompt
    // may arrive later (or never, on iOS) so the option is always discoverable.
    const reveal = () => {
      if (isStandalone()) return;
      if (hasInstallPrompt() || isMobileBrowser()) setVisible(true);
    };

    // The prompt event usually fires before this mounts; if it has not yet,
    // subscribe so the banner appears as soon as the browser offers it.
    const unsubscribe = subscribeToInstallPrompt(reveal);
    reveal();

    const timer = window.setTimeout(reveal, 2500);

    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  // Automatic for phones without the app: the first tap, scroll or key press
  // opens the browser's install sheet. One attempt per page load, and only
  // once the browser has actually offered an install.
  useEffect(() => {
    if (!visible || autoTried.current || isStandalone()) return;
    if (!isMobileBrowser()) return;

    let cancelled = false;

    const openSheet = async () => {
      if (cancelled || autoTried.current || !hasInstallPrompt()) return;
      autoTried.current = true;
      stopListening();
      const result = await promptInstall();
      if (cancelled || result === 'unavailable') return;
      // Accepted or declined in the native sheet: that is the visitor's answer.
      rememberInstallPromptDismissed();
      setVisible(false);
    };

    const stopListening = () => {
      window.removeEventListener('pointerdown', openSheet);
      window.removeEventListener('touchstart', openSheet);
      window.removeEventListener('scroll', openSheet);
      window.removeEventListener('keydown', openSheet);
    };

    window.addEventListener('pointerdown', openSheet, { passive: true });
    window.addEventListener('touchstart', openSheet, { passive: true });
    window.addEventListener('scroll', openSheet, { passive: true });
    window.addEventListener('keydown', openSheet);

    return () => {
      cancelled = true;
      stopListening();
    };
  }, [visible]);

  const dismiss = () => {
    rememberInstallPromptDismissed();
    setVisible(false);
  };

  const handleInstall = async () => {
    if (!hasInstallPrompt()) {
      setShowHelp((current) => !current);
      return;
    }

    setBusy(true);
    const result = await promptInstall();
    setBusy(false);

    if (result === 'accepted' || result === 'dismissed') {
      rememberInstallPromptDismissed();
    }
    setVisible(false);
  };

  if (!visible) return null;

  const manual = !hasInstallPrompt();
  const helpText = isIos()
    ? 'Tap the Share button in Safari, then choose “Add to Home Screen”.'
    : 'Open your browser menu (⋮), then choose “Install app” or “Add to Home screen”.';

  return (
    <div
      role="region"
      aria-label="Install the MySoulmates app"
      className={`animate-drop-in flex items-start gap-3 rounded-lg border border-brand-line bg-brand p-3 text-white shadow-lift sm:items-center ${className ?? ''}`}
    >
      <img
        src="/icons/icon-192.png"
        alt=""
        width={40}
        height={40}
        className="h-10 w-10 shrink-0 rounded-[10px]"
      />

      <div className="min-w-0 flex-1">
        <p className="text-[0.88rem] font-semibold leading-tight">Install the MySoulmates app</p>
        <p className="mt-0.5 text-[0.75rem] leading-snug text-white/80">
          {showHelp && manual
            ? helpText
            : 'Add it to your home screen — opens full screen, no browser bar.'}
        </p>
      </div>

      <button
        type="button"
        onClick={handleInstall}
        disabled={busy}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-white px-3 py-2 text-[0.78rem] font-semibold text-brand transition-colors hover:bg-ivory disabled:opacity-70"
      >
        <Download className="h-3.5 w-3.5" />
        {busy ? 'Opening…' : manual ? 'How' : 'Install'}
      </button>

      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install prompt"
        className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
