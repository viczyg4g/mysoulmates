/**
 * One back button for every inner page.
 *
 * If the member arrived from inside the app, going back must replay history so
 * the previous page keeps its filters and its scroll position. If the page was
 * opened directly (a link, a notification, a bookmark), there is no in-app
 * history to replay, so it goes to the page's parent instead.
 */

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export interface BackButtonProps {
  /** Text next to the arrow. */
  label?: string;
  /** Where to go when there is no in-app history. */
  fallback?: string;
  className?: string;
}

/** React Router stamps `idx` on the history entry; 0 means "first page". */
export function hasInAppHistory(): boolean {
  try {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    return typeof idx === 'number' && idx > 0;
  } catch {
    return false;
  }
}

export const BackButton: React.FC<BackButtonProps> = ({
  label = 'Back',
  fallback = '/dashboard',
  className = '',
}) => {
  const navigate = useNavigate();

  const handleBack = () => {
    if (hasInAppHistory()) navigate(-1);
    else navigate(fallback, { replace: true });
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      data-testid="back-button"
      className={`btn-quiet -ml-1 ${className}`}
    >
      <ArrowLeft className="h-4 w-4" />
      {label}
    </button>
  );
};
