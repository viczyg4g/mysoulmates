import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Menu, MessageCircle, RefreshCw, Send } from 'lucide-react';
import { signOutMember } from '../../lib/memberSession';
import { TELEGRAM_COMMUNITY_URL, getWhatsAppSupportUrl } from '../../config';
import { useBackToClose } from '../../hooks/useBackToClose';
import { clearMemberCaches } from '../../hooks/useMemberData';
import { refreshNow } from '../../lib/refresh';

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
  const [menuOpen, setMenuOpen] = useState(false);

  // Phone BACK closes the account menu before it leaves the page.
  useBackToClose(menuOpen, () => setMenuOpen(false));

  // Close on an outside tap or Escape, like every other popover on the site.
  useEffect(() => {
    if (!menuOpen) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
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

  const handleSignOut = async () => {
    setMenuOpen(false);
    // Nothing private may be shown after BACK from the signed-out page.
    clearMemberCaches();
    await signOutMember();
    navigate('/', { replace: true });
  };

  const menuItemClass =
    'flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-[0.85rem] font-medium text-ink transition-colors hover:bg-sunken';

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={
          buttonClassName || 'tap-target rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink'
        }
      >
        <Menu className="h-5 w-5" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label="Account"
          className="absolute right-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-lg border border-hairline bg-raised p-1 shadow-raise"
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
      )}
    </div>
  );
};
