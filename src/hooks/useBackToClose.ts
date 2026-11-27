/**
 * Makes the phone/browser BACK button close an open overlay first.
 *
 * Opening a panel, drawer or modal pushes one history entry; the next BACK
 * pops it and closes the overlay instead of leaving the page. Closing from the
 * UI (the X, a backdrop tap, Escape) removes that entry again, so the history
 * stack never fills with dead states.
 */

import { useEffect, useRef } from 'react';

export function useBackToClose(open: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pushed = useRef(false);

  useEffect(() => {
    if (open && !pushed.current) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __overlay: true },
          '',
          window.location.href
        );
        pushed.current = true;
      } catch {
        /* history is unavailable — the overlay still closes normally */
      }
    } else if (!open && pushed.current) {
      pushed.current = false;
      // Only unwind the entry we pushed. If closing also navigated (tapping a
      // notification, for example) the current entry is the new page and going
      // back here would undo the member's tap.
      const state = window.history.state as { __overlay?: boolean } | null;
      if (state?.__overlay) {
        try {
          window.history.back();
        } catch {
          /* nothing to undo */
        }
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPop = () => {
      if (!pushed.current) return;
      pushed.current = false;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [open]);
}
