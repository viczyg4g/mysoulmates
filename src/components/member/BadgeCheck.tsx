import React, { useId } from 'react';

export interface BadgeCheckProps {
  size?: number;
  className?: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement | HTMLSpanElement>) => void;
  title?: string;
  asButton?: boolean;
  /** A solid hex colour or one of the plan gradients from the database. */
  color?: string;
  /** White or dark check, chosen by contrast on the server/admin palette. */
  checkColor?: string;
  /** Soft glow in the badge's own colour. On by default. */
  glow?: boolean;
}

const HEX = /#[0-9a-fA-F]{6}/g;

/**
 * The single badge glyph used everywhere: a circle filled with the member's
 * plan colour (or the Gold gradient) and a readable check. Size is in px.
 * `asButton` makes it tappable and opens the badge sheet.
 */
export const BadgeCheck: React.FC<BadgeCheckProps> = ({
  size = 16,
  className = '',
  onClick,
  title,
  asButton = false,
  color = '#3B82F6',
  checkColor = '#FFFFFF',
  glow = true,
}) => {
  const rawId = useId();
  const gradientId = `badge-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isGradient = color.startsWith('linear-gradient');
  const stops = isGradient ? color.match(HEX) ?? ['#F5B544'] : [];
  const glowColor = isGradient ? stops[1] || '#F5B544' : color;
  const filter =
    glow && /^#[0-9a-fA-F]{6}$/.test(glowColor)
      ? `drop-shadow(0 0 ${Math.max(2, Math.round(size * 0.2))}px ${glowColor}80)`
      : undefined;

  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      style={filter ? { filter } : undefined}
    >
      {isGradient && (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            {(stops.length ? stops : ['#F5B544']).map((stop, index, all) => (
              <stop
                key={`${stop}-${index}`}
                offset={`${all.length === 1 ? 0 : (index / (all.length - 1)) * 100}%`}
                stopColor={stop}
              />
            ))}
          </linearGradient>
        </defs>
      )}
      <circle cx="12" cy="12" r="11" fill={isGradient ? `url(#${gradientId})` : color} />
      <path
        d="M7.5 12.5l3 3 6-6.5"
        stroke={checkColor}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (asButton || onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={title || 'Verified member'}
        className={`inline-flex shrink-0 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${className}`}
      >
        {svg}
      </button>
    );
  }

  return (
    <span title={title} className={`inline-flex shrink-0 items-center justify-center ${className}`}>
      {svg}
    </span>
  );
};

export default BadgeCheck;
