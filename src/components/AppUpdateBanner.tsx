import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  applyUpdate,
  getUpdateState,
  startUpdateChecks,
  subscribeToUpdateState,
  type UpdateState,
} from '../lib/appUpdates';

/**
 * "A new version of MySoulmates is ready".
 *
 * Sits above the dock on a phone and in the corner on a desktop. The Update
 * button hands over to a waiting service worker and reloads once on the same
 * page. A pull-to-refresh applies the same update automatically.
 */
export const AppUpdateBanner: React.FC = () => {
  const [state, setState] = useState<UpdateState>(getUpdateState);

  useEffect(() => subscribeToUpdateState(setState), []);
  useEffect(() => startUpdateChecks(), []);

  if (state === 'idle') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] left-1/2 z-[70] flex w-[min(23rem,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-3 rounded-full border border-hairline bg-raised py-2 pl-3.5 pr-2 shadow-lift md:bottom-6 md:left-auto md:right-6 md:translate-x-0"
    >
      <p className="min-w-0 flex-1 text-[0.78rem] font-medium leading-snug text-ink">
        A new version of MySoulmates is ready
      </p>
      <button
        type="button"
        onClick={applyUpdate}
        disabled={state === 'applying'}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-3.5 py-2 text-[0.75rem] font-semibold text-white transition-opacity disabled:opacity-70"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${state === 'applying' ? 'ptr-rotate' : ''}`} />
        {state === 'applying' ? 'Updating…' : 'Update'}
      </button>
    </div>
  );
};
