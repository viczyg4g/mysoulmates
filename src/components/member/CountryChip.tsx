import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { ACTIVE_COUNTRY, COUNTRIES } from '../../constants/countries';
import { noteCountryTipShown, shouldShowCountryTip } from '../../utils/countryTip';

interface CountryChipProps {
  /** True when the grid is showing every state in Nigeria. */
  allStates: boolean;
  /** Switch the grid to every state in Nigeria. */
  onViewAllStates: () => void;
}

/**
 * The Discover country selector. Tapping it switches the grid to all of
 * Nigeria (the active country) and opens a small picker anchored to the
 * button. The first 1–2 times it also explains what "all of Nigeria" means.
 */
export const CountryChip: React.FC<CountryChipProps> = ({ allStates, onViewAllStates }) => {
  const [open, setOpen] = useState(false);
  const [tip, setTip] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Place the anchored card below the button when it fits, otherwise above it
  // (on a phone the chip row sits low on screen, so above keeps the list visible).
  useLayoutEffect(() => {
    if (!open) return;
    const rect = buttonRef.current?.getBoundingClientRect();
    const card = popoverRef.current;
    if (!rect || !card) return;
    const height = card.offsetHeight;
    const width = Math.min(320, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const below = rect.bottom + 8;
    const above = rect.top - height - 8;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, above);
    setPlace({ top, left, width });
  }, [open, tip]);

  const openPicker = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (!allStates) onViewAllStates();
    if (shouldShowCountryTip()) {
      setTip(true);
      noteCountryTipShown();
    } else {
      setTip(false);
    }
    setPlace(null);
    setOpen(true);
  };

  // Tap anywhere outside closes; Escape and scrolling also close so the
  // anchored card never drifts away from its button.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onMove = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        id="feed-country"
        data-testid="country-chip"
        data-active={allStates ? 'true' : 'false'}
        onClick={openPicker}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Country: Nigeria. Show every state"
        className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-3 text-[0.75rem] font-semibold text-ink transition-colors ${
          allStates
            ? 'border border-gold bg-gold-soft shadow-raise ring-1 ring-gold/35'
            : 'glass border-gold-line hover:bg-sunken'
        }`}
      >
        <span aria-hidden className="text-[0.875rem] leading-none">
          {ACTIVE_COUNTRY.flag}
        </span>
        <span>{ACTIVE_COUNTRY.name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Choose country"
            data-testid="country-picker"
            className="fixed z-[75] max-h-[calc(100dvh-1rem)] animate-drop-in overflow-y-auto overscroll-contain rounded-2xl border border-hairline bg-raised p-3 text-ink shadow-lift"
            style={{
              top: place?.top ?? 0,
              left: place?.left ?? 0,
              width: place?.width ?? Math.min(320, 280),
              visibility: place ? 'visible' : 'hidden',
            }}
          >
            {tip && (
              <div
                role="status"
                data-testid="country-tip"
                className="relative mb-3 rounded-xl border border-gold-line bg-gold-soft px-3 py-3 pr-8 text-[0.75rem] leading-relaxed text-ink"
              >
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close tip"
                  className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-white/40"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <span aria-hidden>🇳🇬</span> Showing all of Nigeria — you're now seeing profiles from
                every state. Tap a state to narrow it down, or change country as we go
                international. <span aria-hidden>🌍</span>
              </div>
            )}

            <p className="eyebrow px-1 pb-2">Country</p>
            <div className="space-y-1">
              {COUNTRIES.map((country) =>
                country.active ? (
                  <button
                    key={country.code}
                    type="button"
                    data-testid={`country-option-${country.code}`}
                    onClick={() => {
                      onViewAllStates();
                      setOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-gold-line bg-gold-soft px-3 py-3 text-left"
                  >
                    <span aria-hidden className="text-[1.05rem] leading-none">
                      {country.flag}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.875rem] font-semibold text-ink">
                        {country.name}
                      </span>
                      <span className="block text-[0.75rem] text-ink-muted">{country.detail}</span>
                    </span>
                    <Check className="h-4 w-4 shrink-0 text-gold" />
                  </button>
                ) : (
                  <button
                    key={country.code}
                    type="button"
                    disabled
                    aria-disabled="true"
                    data-testid={`country-option-${country.code}`}
                    className="flex w-full items-center gap-3 rounded-xl border border-hairline px-3 py-3 text-left opacity-60"
                  >
                    <span aria-hidden className="text-[1.05rem] leading-none">
                      {country.flag}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.875rem] font-semibold text-ink">
                        {country.name}
                      </span>
                      <span className="block text-[0.75rem] text-ink-muted">{country.detail}</span>
                    </span>
                  </button>
                )
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
