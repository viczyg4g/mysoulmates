import React from 'react';
import type { IntentionTagValue } from '../../services/intentions';

interface IntentionTagProps {
  intention?: IntentionTagValue | null;
  /** `photo` draws on a dark image, `light` on a normal surface. */
  tone?: 'light' | 'photo';
  className?: string;
}

/**
 * The small emoji + label tag. It draws nothing when the member has no
 * intention (or the database no longer returns one).
 */
export const IntentionTag: React.FC<IntentionTagProps> = ({
  intention,
  tone = 'light',
  className = '',
}) => {
  if (!intention?.label) return null;

  const look =
    tone === 'photo'
      ? 'glass-photo-flat text-white'
      : 'border border-hairline bg-sunken text-ink-soft';

  return (
    <span
      data-testid="intention-tag"
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-[0.75rem] font-medium leading-snug ${look} ${className}`}
    >
      <span aria-hidden className="shrink-0 text-[0.75rem] leading-none">
        {intention.emoji}
      </span>
      <span className="truncate">{intention.label}</span>
    </span>
  );
};
