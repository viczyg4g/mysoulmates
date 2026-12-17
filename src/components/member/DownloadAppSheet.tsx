import React, { useEffect } from 'react';
import { Share, Smartphone, X } from 'lucide-react';
import { isAppleMobile, isIosSafari } from '../../lib/pwa';

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * The written "how to install" sheet.
 *
 * Shown when the browser cannot open its own install sheet — most often iOS
 * Safari, which has no install prompt at all and needs three taps by hand — or
 * when someone is on an iPhone outside Safari, where installing is impossible.
 */
export const DownloadAppSheet: React.FC<Props> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const apple = isAppleMobile();
  const safari = isIosSafari();

  const title = apple && !safari ? 'Open this page in Safari first' : 'Add MySoulmates to your phone';
  const lead =
    apple && !safari
      ? 'iPhone and iPad add apps from Safari only. Open mysoulmates.com.ng in Safari, then follow these three steps.'
      : apple
        ? 'Three taps in Safari — no App Store needed.'
        : 'Add MySoulmates to your home screen from your browser menu.';

  const steps = apple
    ? [
        'Tap the Share button (square with an arrow) at the bottom of Safari.',
        "Tap 'Add to Home Screen'.",
        "Tap 'Add'.",
      ]
    : [
        'Open your browser menu (⋮ in Chrome, … in Edge).',
        "Choose 'Install app' or 'Add to Home screen'.",
        "Tap 'Install'.",
      ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-help-title"
      className="fixed inset-0 z-[80] flex items-end justify-center bg-scrim/60 p-3 sm:items-center"
      onClick={onClose}
    >
      <div
        className="max-h-[92svh] w-full max-w-sm overflow-y-auto rounded-lg border border-hairline bg-raised p-5 shadow-raise"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-brand">
            {apple ? <Share className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install steps"
            className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2
          id="install-help-title"
          className="mt-3 font-display text-[1.25rem] font-semibold leading-tight text-ink"
        >
          {title}
        </h2>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">{lead}</p>

        <ol className="mt-4 space-y-3">
          {steps.map((step, index) => (
            <li key={step} className="flex items-start gap-3 text-[0.875rem] leading-relaxed text-ink">
              <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[0.75rem] font-semibold text-white">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <button type="button" onClick={onClose} className="btn-primary mt-6 w-full">
          Got it
        </button>
      </div>
    </div>
  );
};
