import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useBackToClose } from '../../hooks/useBackToClose';
import { BadgeCheck } from './BadgeCheck';
import { fetchPlans } from '../../services/plans';
import type { BadgeStatus } from '../../services/badge';

interface Props {
  open: boolean;
  onClose: () => void;
  kind: 'profile' | 'dock';
  firstName?: string;
  status?: BadgeStatus;
  /** Explicit colour info (another member's badge). */
  badgeName?: string | null;
  badgeColor?: string | null;
  badgeCheckColor?: string | null;
  planName?: string | null;
}

export const VerifiedBadgeSheet: React.FC<Props> = ({
  open,
  onClose,
  kind,
  firstName,
  status,
  badgeName,
  badgeColor,
  badgeCheckColor,
  planName,
}) => {
  const navigate = useNavigate();
  useBackToClose(open, onClose);

  const plansQuery = useQuery({
    queryKey: ['plans', 'badge-sheet'],
    queryFn: fetchPlans,
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });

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

  const goPlans = () => {
    onClose();
    navigate('/verified');
  };

  const name = badgeName || status?.badge_name || 'Blue badge';
  const color = badgeColor || status?.badge_color || '#3B82F6';
  const check = badgeCheckColor || status?.badge_check_color || '#FFFFFF';
  const plan = planName || status?.plan_name || null;

  const paid = (plansQuery.data?.data ?? []).filter((item) => item.is_paid ?? item.price_ngn > 0);
  const highest = paid.reduce<number>((max, item) => Math.max(max, item.price_ngn), 0);
  const mine = plan ? paid.find((item) => item.name === plan) : undefined;
  const isHighest = Boolean(mine && highest > 0 && mine.price_ngn >= highest);

  const colourTint = color.startsWith('#') ? `${color}12` : '#F5B5441a';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[80] flex items-end justify-center bg-scrim/60 p-3 sm:items-center"
      onClick={onClose}
    >
      <div
        className="max-h-[92svh] w-full max-w-sm overflow-y-auto rounded-lg border border-hairline bg-raised p-5 shadow-raise"
        onClick={(event) => event.stopPropagation()}
        style={{ borderTopColor: color.startsWith('#') ? color : '#F5B544', borderTopWidth: 3 }}
      >
        <div className="flex items-start justify-between gap-3">
          <div
            className="flex h-16 w-16 items-center justify-center rounded-full"
            style={{ backgroundColor: colourTint }}
          >
            <BadgeCheck size={42} color={color} checkColor={check} title={name} />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2 className="mt-3 font-display text-[1.3rem] font-semibold leading-tight text-ink">{name}</h2>
        {kind === 'profile' && plan && (
          <p className="mt-1 text-[0.75rem] font-medium text-ink-muted">
            {plan} member{isHighest ? ' · our highest level' : ''}
          </p>
        )}

        <p className="mt-3 text-[0.875rem] leading-relaxed text-ink-soft">
          {firstName ? `${firstName} has` : 'This member has'} an active {plan || 'paid'} plan on
          MySoulmates, which shows they&apos;re serious about finding a partner.
        </p>

        <p className="mt-3 rounded-md bg-sunken px-3 py-3 text-[0.75rem] leading-relaxed text-ink-muted">
          Stay safe with everyone: meet in a public place first, and never send money to anyone you
          meet here.
        </p>

        <div className="mt-6 flex flex-col gap-2">
          <button type="button" onClick={goPlans} className="btn-primary w-full">
            See all badge levels
          </button>
          <button type="button" onClick={onClose} className="btn-quiet w-full">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default VerifiedBadgeSheet;
