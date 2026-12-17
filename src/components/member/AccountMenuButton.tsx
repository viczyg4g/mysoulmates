import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Download, LogOut, Menu, MessageCircle, RefreshCw, Send } from 'lucide-react';
import { signOutMember } from '../../lib/memberSession';
import { TELEGRAM_COMMUNITY_URL, getWhatsAppSupportUrl } from '../../config';
import { useBackToClose } from '../../hooks/useBackToClose';
import { clearMemberCaches } from '../../hooks/useMemberData';
import { refreshNow } from '../../lib/refresh';
import { isAppInstalled, subscribeToInstallPrompt } from '../../lib/pwa';
import { startInstall } from '../../lib/installApp';
import { DownloadAppSheet } from './DownloadAppSheet';
import { ThemeToggle } from './ThemeToggle';

/**
 * The three-line account menu.
 *
 * It lives in its own component because two shells draw it: the member bar on
 * every inner page, and the top row of the Discover hero. Both get the same
 * menu, the same sign-out and the same BACK-to-close behaviour — only the
 * button's skin differs.
 */
export const AccountMenuButton: React.FC<{
  /** Replaces the default 44px bar styling, e.g. glass over a photo. */
  buttonClassName?: string;
}> = ({ buttonClassName }) => {
  const navigate = useNavigate();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
  // "Download app" disappears for good once the app is on the phone.
  const [installed, setInstalled] = useState(() => isAppInstalled());
  const [showInstallSteps, setShowInstallSteps] = useState(false);

  useEffect(() => subscribeToInstallPrompt(() => setInstalled(isAppInstalled())), []);

  // Position the portalled menu under the button, right-aligned to it.
  useEffect(() => {
    if (!menuOpen) {
      setMenuPos(null);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuPos({ top: rect.bottom + 8, right: window.innerWidth - rect.right });
  }, [menuOpen]);

  // Phone BACK closes the account menu before it leaves the page.
  useBackToClose(menuOpen, () => setMenuOpen(false));

  // Close on an outside tap or Escape, like every other popover on the site.
  useEffect(() => {
    if (!menuOpen) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target)) return;
      if (menuContainerRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleDownloadApp = async () => {
    setMenuOpen(false);
    const outcome = await startInstall();
    if (outcome === 'manual') setShowInstallSteps(true);
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    // Nothing private may be shown after BACK from the signed-out page.
    clearMemberCaches();
    await signOutMember();
    navigate('/', { replace: true });
  };

  const menuItemClass =
    'flex w-full items-center gap-3 rounded-md px-3 py-3 text-left text-[0.875rem] font-medium text-ink transition-colors hover:bg-sunken';

  return (
    <>
    <div ref={menuRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={
          (buttonClassName || 'tap-target rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink') +
          ' relative z-[95]'
        }
      >
        <Menu className="h-5 w-5" />
      </button>
    </div>

    {menuOpen &&
      createPortal(
        <>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
            className="fixed inset-0 z-[90] cursor-default bg-scrim/45 backdrop-blur-[2px]"
          />
          <div
            ref={menuContainerRef}
            role="menu"
            aria-label="Account"
            style={
              menuPos
                ? { position: 'fixed', top: menuPos.top, right: menuPos.right }
                : { position: 'fixed', top: 0, right: 0 }
            }
            className="z-[100] w-56 overflow-hidden rounded-lg border border-hairline bg-raised p-1 shadow-raise"
          >
            <a
              role="menuitem"
              href={getWhatsAppSupportUrl('Hello MySoulmates team, I need help with my account.')}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className={menuItemClass}
            >
              <MessageCircle className="h-4 w-4 text-trust" />
              Contact admin
            </a>
            <a
              role="menuitem"
              href={TELEGRAM_COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className={menuItemClass}
            >
              <Send className="h-4 w-4 text-blue-600" />
              Join Telegram
            </a>
            {!installed && (
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleDownloadApp()}
                className={menuItemClass}
              >
                <Download className="h-4 w-4 text-ink-muted" />
                Download app
              </button>
            )}
            <div className="my-1 h-px bg-hairline" />
            <div className="flex items-center justify-between gap-2 rounded-md px-3 py-2">
              <span className="text-[0.875rem] font-medium text-ink">Light / dark</span>
              <ThemeToggle />
            </div>
            <div className="my-1 h-px bg-hairline" />
            {/* The same refresh as the pull gesture, for anyone who cannot pull. */}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void refreshNow();
              }}
              className={menuItemClass}
            >
              <RefreshCw className="h-4 w-4 text-ink-muted" />
              Refresh
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              className={`${menuItemClass} text-brand hover:bg-brand-soft`}
            >
              <LogOut className="h-4 w-4" />
              Log out
            </button>
          </div>
        </>,
        document.body
      )}

      {/* iOS Safari has no install prompt, so the menu explains the three taps. */}
      <DownloadAppSheet open={showInstallSteps} onClose={() => setShowInstallSteps(false)} />
    </>
  );
};
