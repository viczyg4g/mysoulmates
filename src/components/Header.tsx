import React, { useEffect, useState } from 'react';
import { Heart, MessageCircle, Menu, X, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getWhatsAppSupportUrl } from '../config';
import { useMemberSession } from '../lib/memberSession';

const NAV_LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#why-pay-first', label: 'Why pay first' },
  { href: '#standards', label: 'Our standards' },
  { href: '#faq', label: 'FAQ' },
];

export const Header: React.FC = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { session, loading: sessionLoading } = useMemberSession();
  const isMember = !sessionLoading && Boolean(session);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Lock the page behind the mobile sheet, and close it on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <>
      <header
        className={`app-bar transition-shadow duration-300 ${
          scrolled ? 'shadow-[0_10px_30px_-24px_rgba(27,23,20,0.5)]' : ''
        }`}
      >
        <div className="shell h-16 sm:h-18 flex items-center justify-between gap-6">
          {/* Brand lockup — the mark is the only filled shape in the bar */}
          <Link
            to="/"
            aria-label="MySoulmates home"
            className="flex items-center gap-2.5 shrink-0 group"
          >
            <span className="w-8 h-8 rounded-[10px] bg-brand text-gold-soft flex items-center justify-center shadow-raise transition-transform duration-200 group-hover:-translate-y-px">
              <Heart className="w-4 h-4 fill-current stroke-none" />
            </span>
            <span className="font-serif text-[1.3rem] sm:text-[1.45rem] font-semibold tracking-[-0.02em] text-ink leading-none">
              MySoulmates
              <span className="font-sans text-[0.68rem] font-semibold tracking-tight text-ink-faint ml-1 align-super">
                .com.ng
              </span>
            </span>
          </Link>

          {/* Desktop navigation — text weight carries the state, not colour alone */}
          <nav className="hidden lg:flex items-center gap-7 text-[0.8125rem]">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-ink-muted hover:text-ink font-medium transition-colors duration-150 py-2"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isMember ? (
              <Link to="/dashboard" className="hidden sm:inline-flex btn-secondary !min-h-[38px] !px-3 !text-[0.8rem]">
                My dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="hidden sm:inline-flex btn-quiet">
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="hidden sm:inline-flex btn-secondary !min-h-[38px] !px-3 !text-[0.8rem]"
                >
                  Sign up
                </Link>
              </>
            )}

            <a
              href={getWhatsAppSupportUrl()}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Chat with support on WhatsApp"
              className="hidden lg:inline-flex tap-target text-ink-muted hover:text-trust transition-colors"
            >
              <MessageCircle className="w-[1.05rem] h-[1.05rem]" />
            </a>

            <a href="#get-started" className="hidden sm:inline-flex btn-primary !min-h-[40px] !px-4 !text-[0.8125rem]">
              {isMember ? 'Find matches' : 'Begin matchmaking'}
              <ArrowRight className="w-4 h-4" />
            </a>

            {/* Mobile: one control, 44px, opens the app sheet */}
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              className="lg:hidden tap-target text-ink hover:bg-ivory-sunken transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile sheet */}
      {menuOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-scrim/35 backdrop-blur-[2px] animate-[fade-up_180ms_ease-out]"
          />

          <div
            id="mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[26px] bg-raised border-t border-hairline shadow-sheet pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] animate-drop-in"
          >
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-hairline">
              <span className="label-caps text-ink-faint">Menu</span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="tap-target -mr-2 text-ink-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="px-2 py-2">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-between px-3 py-3.5 rounded-md text-[0.95rem] font-medium text-ink hover:bg-ivory transition-colors"
                >
                  {link.label}
                  <ArrowRight className="w-4 h-4 text-ink-faint" />
                </a>
              ))}
            </nav>

            <div className="px-5 pt-2 space-y-2.5">
              <a
                href="#get-started"
                onClick={() => setMenuOpen(false)}
                className="btn-primary w-full"
              >
                Begin matchmaking
                <ArrowRight className="w-4 h-4" />
              </a>

              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  to={isMember ? '/dashboard' : '/login'}
                  onClick={() => setMenuOpen(false)}
                  className="btn-secondary w-full"
                >
                  {isMember ? 'My dashboard' : 'Log in'}
                </Link>
                <a
                  href={getWhatsAppSupportUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary w-full"
                >
                  <MessageCircle className="w-4 h-4 text-trust" />
                  Support
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
