import React, { useEffect, useState } from 'react';
import { Heart, Loader2 } from 'lucide-react';
import { supabaseAdmin } from '../../lib/supabaseAdmin';

interface RowProps {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}

const Switch: React.FC<RowProps> = ({ label, hint, checked, disabled, onChange }) => (
  <div className="flex items-start justify-between gap-4">
    <div className="min-w-0">
      <p className="text-[0.75rem] font-semibold text-ink">{label}</p>
      <p className="mt-1 text-[0.75rem] leading-relaxed text-sunken0">{hint}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-brand' : 'bg-sunken'
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${
          checked ? 'left-[1.375rem]' : 'left-0.5'
        }`}
      />
    </button>
  </div>
);

/**
 * Admin switches for the Likes tab. Both settings apply immediately: the next
 * time a member opens Likes, the server reads the new values.
 */
export const AdminLikesSettings: React.FC = () => {
  const [womenFree, setWomenFree] = useState(false);
  const [newestFree, setNewestFree] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabaseAdmin) {
        if (alive) setLoading(false);
        return;
      }
      const { data, error: readError } = await supabaseAdmin.rpc('admin_likes_settings');
      if (!alive) return;
      if (readError || !data?.ok) {
        setError('Could not read the Likes settings.');
      } else {
        setWomenFree(Boolean(data.women_see_likes_free));
        setNewestFree(data.newest_like_free !== false);
      }
      setLoading(false);
    };
    void load();
    return () => {
      alive = false;
    };
  }, []);

  const save = async (next: { womenFree: boolean; newestFree: boolean }) => {
    if (!supabaseAdmin) return;
    setSaving(true);
    setError(null);
    const { data, error: saveError } = await supabaseAdmin.rpc('admin_set_likes_settings', {
      p_women_free: next.womenFree,
      p_newest_free: next.newestFree,
    });
    setSaving(false);
    if (saveError || !data?.ok) {
      setError('Could not save that setting. Please try again.');
      return;
    }
    setWomenFree(Boolean(data.women_see_likes_free));
    setNewestFree(data.newest_like_free !== false);
  };

  return (
    <div className="bg-raised rounded-lg p-5 border border-hairline shadow-raise space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wider font-mono flex items-center gap-2">
          <Heart className="w-3.5 h-3.5 text-brand" />
          Likes page
        </h3>
        {(loading || saving) && <Loader2 className="w-4 h-4 animate-spin text-brand" />}
      </div>

      {error && (
        <p role="alert" className="text-[0.75rem] text-brand">
          {error}
        </p>
      )}

      <Switch
        label="Women see likes free"
        hint="When on, every woman sees everyone who tapped “I’m interested” without a plan. Liking back still uses a connection."
        checked={womenFree}
        disabled={loading || saving}
        onChange={(next) => {
          setWomenFree(next);
          void save({ womenFree: next, newestFree });
        }}
      />

      <Switch
        label="Show newest like free"
        hint="When on, a member without a plan sees the single newest person who liked them. Everyone else stays locked with only age and state."
        checked={newestFree}
        disabled={loading || saving}
        onChange={(next) => {
          setNewestFree(next);
          void save({ womenFree, newestFree: next });
        }}
      />

      <p className="text-[0.75rem] text-sunken0">Changes apply immediately.</p>
    </div>
  );
};
