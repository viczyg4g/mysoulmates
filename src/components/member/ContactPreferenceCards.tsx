import React from 'react';
import { Check } from 'lucide-react';
import { CONTACT_PREFERENCES, type ContactPreference } from '../../services/interests';

interface Props {
  value: ContactPreference;
  onChange: (value: ContactPreference) => void;
  disabled?: boolean;
  name?: string;
}

/** The three consent choices, shared by profile setup, My Profile and the prompt. */
export const ContactPreferenceCards: React.FC<Props> = ({
  value,
  onChange,
  disabled = false,
  name = 'contact-preference',
}) => (
  <div className="space-y-2.5" role="radiogroup" aria-label="How people reach you">
    {CONTACT_PREFERENCES.map((option) => {
      const selected = value === option.value;
      return (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={selected}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={`flex w-full items-start gap-3 rounded-lg border p-3.5 text-left transition-colors disabled:opacity-60 ${
            selected
              ? 'border-brand bg-brand-soft/60'
              : 'border-hairline bg-raised hover:border-brand/40 hover:bg-ivory'
          }`}
        >
          <span className="mt-0.5 text-[1.05rem] leading-none" aria-hidden="true">
            {option.emoji}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[0.88rem] font-semibold text-ink">{option.title}</span>
              {option.recommended && (
                <span className="rounded-full bg-brand px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.06em] text-white">
                  Recommended
                </span>
              )}
            </span>
            <span className="mt-1 block text-[0.78rem] leading-relaxed text-ink-muted">
              {option.description}
            </span>
          </span>
          <span
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
              selected ? 'border-brand bg-brand text-white' : 'border-hairline-strong bg-raised'
            }`}
            aria-hidden="true"
          >
            {selected && <Check className="h-3 w-3" />}
          </span>
          <input type="radio" name={name} value={option.value} checked={selected} readOnly className="sr-only" />
        </button>
      );
    })}
  </div>
);
