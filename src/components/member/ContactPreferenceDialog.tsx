import React, { useEffect, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { ContactPreferenceCards } from './ContactPreferenceCards';
import {
  updateContactPreference,
  type ContactPreference,
} from '../../services/interests';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: (preference: ContactPreference) => void;
}

/**
 * One-time prompt for members who joined before contact preferences existed.
 * Closing it leaves them on the protective default (`interest_first`); the
 * question is asked again on the next visit until they choose.
 */
export const ContactPreferenceDialog: React.FC<Props> = ({ open, onClose, onSaved }) => {
  const [preference, setPreference] = useState<ContactPreference>('interest_first');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await updateContactPreference(preference);
    setSaving(false);
    if (!result.ok) {
      setError('We could not save that just now. Please try again.');
      return;
    }
    onSaved?.(preference);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-preference-title"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-scrim/60 p-3 sm:items-center"
      onClick={onClose}
    >
      <div
        className="max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-lg border border-hairline bg-raised p-5 shadow-raise"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-trust-soft text-trust">
          <Lock className="h-4 w-4" />
        </span>
        <h2
          id="contact-preference-title"
          className="mt-3 font-display text-[1.25rem] font-semibold leading-tight text-ink"
        >
          New: you now control how people reach you
        </h2>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
          Choose who can see your WhatsApp number. Until you choose, only people you accept can
          reach you — nobody gets your number just by opening your profile.
        </p>

        <div className="mt-4">
          <ContactPreferenceCards value={preference} onChange={setPreference} disabled={saving} name="contact-preference-prompt" />
        </div>

        <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-faint">
          You can change this anytime in My Profile.
        </p>

        {error && (
          <p role="alert" className="mt-3 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
            {error}
          </p>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={save} disabled={saving} className="btn-primary flex-1 disabled:opacity-60">
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Saving…
              </>
            ) : (
              'Save my choice'
            )}
          </button>
          <button type="button" onClick={onClose} disabled={saving} className="btn-quiet sm:w-auto">
            Later
          </button>
        </div>
      </div>
    </div>
  );
};
