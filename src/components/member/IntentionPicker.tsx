import React from 'react';
import type { IntentionOption } from '../../services/intentions';

interface IntentionPickerProps {
  options: IntentionOption[];
  value: string | null;
  onChange: (id: string) => void;
  /** Radio group name, so two pickers on one page never share state. */
  name: string;
  disabled?: boolean;
}

/**
 * One single-choice list of intentions, used by the signup step and by the
 * edit sheet in My Profile. Buttons, not a native select, so the emoji shows.
 */
export const IntentionPicker: React.FC<IntentionPickerProps> = ({
  options,
  value,
  onChange,
  name,
  disabled = false,
}) => (
  <div role="radiogroup" aria-label="What are you looking for?" className="space-y-2">
    {options.map((option) => {
      const selected = option.id === value;
      return (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={selected}
          data-intention-id={option.id}
          disabled={disabled}
          onClick={() => onChange(option.id)}
          className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60 ${
            selected
              ? 'border-brand bg-brand-soft text-ink'
              : 'border-hairline bg-raised text-ink-soft hover:border-hairline-strong'
          }`}
          name={name}
        >
          <span aria-hidden className="text-[1.05rem] leading-none">
            {option.emoji}
          </span>
          <span className="min-w-0 flex-1 text-[0.875rem] font-semibold">{option.label}</span>
          <span
            aria-hidden
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
              selected ? 'border-brand bg-brand text-white' : 'border-hairline-strong'
            }`}
          >
            {selected && (
              <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none">
                <path
                  d="M2 6.2 4.6 8.8 10 3.2"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </span>
        </button>
      );
    })}
  </div>
);
