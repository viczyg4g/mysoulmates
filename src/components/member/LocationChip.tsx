import React from 'react';
import { ChevronDown, MapPin } from 'lucide-react';
import { NIGERIAN_STATES } from '../../constants/profileOptions';
import { ALL_LOCATIONS } from '../../services/memberProfile';
import { ALL_LOCATIONS_REQUIRES_PAID_PLAN } from '../../config';

interface LocationChipProps {
  value: string;
  onChange: (value: string) => void;
  subscribed: boolean | null;
  /** The one-time glow + sweeping shine. */
  shine: boolean;
  /** Opening the selector retires both hints for this member. */
  onOpened: () => void;
  /** Called when the member picks one state (not "all states"). */
  onPicked?: () => void;
}

/**
 * The Discover state selector: the native select with the same glass pill and
 * the onboarding shine. When "All of Nigeria" is active it shows "All states";
 * picking any state narrows the grid back to that single state.
 */
export const LocationChip: React.FC<LocationChipProps> = ({
  value,
  onChange,
  subscribed,
  shine,
  onOpened,
  onPicked,
}) => {
  const showingAll = value === ALL_LOCATIONS;
  return (
    <div
      className={`relative shrink-0 ${shine ? 'location-hint' : ''}`}
      onPointerDown={onOpened}
    >
      <label htmlFor="feed-location" className="sr-only">
        Show people in state
      </label>
      <select
        id="feed-location"
        data-testid="state-chip"
        value={value}
        onChange={(event) => {
          onOpened();
          const next = event.target.value;
          if (next !== ALL_LOCATIONS) onPicked?.();
          onChange(next);
        }}
        className={`glass h-11 min-w-[7.25rem] max-w-[11rem] appearance-none truncate rounded-full pl-8 pr-8 text-[0.75rem] font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-brand/25 ${
          showingAll ? 'border-gold-line' : ''
        }`}
      >
        <option
          value={ALL_LOCATIONS}
          disabled={ALL_LOCATIONS_REQUIRES_PAID_PLAN && subscribed !== true}
        >
          All states
        </option>
        {NIGERIAN_STATES.map((state) => (
          <option key={state} value={state}>
            {state}
          </option>
        ))}
        <option value="Outside Nigeria">Outside Nigeria</option>
      </select>

      {/* Icons after the select: a native picker paints over anything drawn
          before it. The shine is pointer-transparent. */}
      <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand" />
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
      {shine && <span aria-hidden className="location-shine" />}
    </div>
  );
};
