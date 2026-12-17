import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Heart, Loader2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchIntentionCounts,
  intentionKeys,
  type IntentionOption,
} from '../../services/intentions';

interface IntentionFilterChipProps {
  options: IntentionOption[];
  /** The chosen intention, or null for "no intention filter". */
  value: string | null;
  /** The location the grid is showing; the counts respect it. */
  state: string;
  onChange: (id: string | null) => void;
  /** 'card' sits beside "Find my match"; 'chip' is the old filter-row pill. */
  variant?: 'chip' | 'card';
}

/**
 * The Discover intention filter: a chip in the same row as the location and
 * "Search better". Tapping it opens a sheet with a live count per intention;
 * picking one shows that grid, and the chip turns into the active filter with
 * an X that clears it.
 */
export const IntentionFilterChip: React.FC<IntentionFilterChipProps> = ({
  options,
  value,
  state,
  onChange,
  variant = 'chip',
}) => {
  const card = variant === 'card';
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.id === value) ?? null;

  const counts = useQuery({
    queryKey: [...intentionKeys.counts(state), value ?? 'none'],
    queryFn: () => fetchIntentionCounts(state),
    enabled: open,
    staleTime: 10 * 1000,
    refetchInterval: open ? 20 * 1000 : false,
    retry: 1,
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Nothing to filter by: the row keeps only the location and Search better.
  if (options.length === 0) return null;

  if (options.length === 0 && card) return null;

  if (selected) {
    return (
      <button
        type="button"
        data-testid="intention-chip"
        onClick={() => onChange(null)}
        aria-label={`Clear the ${selected.label} filter`}
        className={
          card
            ? 'flex h-full min-h-[52px] w-full items-center justify-center gap-1 rounded-2xl border border-brand-line bg-brand-soft px-2 text-[0.75rem] font-semibold text-brand transition-transform active:scale-[0.98] sm:gap-2 sm:px-3 sm:text-[0.75rem]'
            : 'inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-brand-line bg-brand-soft px-4 text-[0.75rem] font-semibold text-brand transition-colors hover:bg-brand-soft/70'
        }
      >
        <span aria-hidden className="text-[0.875rem] leading-none">
          {selected.emoji}
        </span>
        <span className={card ? 'min-w-0 truncate' : 'max-w-[9rem] truncate'}>
          {selected.label}
        </span>
        <X className="h-3.5 w-3.5 shrink-0" />
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid="intention-chip"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        className={
          card
            ? 'glass flex h-full min-h-[52px] w-full items-center justify-center gap-1 rounded-2xl px-2 text-[0.75rem] font-semibold text-ink transition-transform active:scale-[0.98] hover:bg-sunken sm:gap-2 sm:px-3 sm:text-[0.75rem]'
            : 'glass inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[0.75rem] font-semibold text-ink transition-colors hover:bg-sunken'
        }
      >
        <Heart className="h-3.5 w-3.5 shrink-0 text-brand sm:h-4 sm:w-4" />
        <span className="truncate">Intention</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-ink-muted sm:h-3.5 sm:w-3.5" />
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
            role="dialog"
            aria-modal="true"
            aria-label="Filter by intention"
          >
            <button
              type="button"
              aria-label="Close intention filter"
              onClick={() => setOpen(false)}
              className="absolute inset-0 cursor-default bg-scrim/55 backdrop-blur-[2px]"
            />

            <div className="relative max-h-[85dvh] w-full max-w-md animate-settle overflow-y-auto overscroll-contain rounded-t-[24px] border border-hairline bg-raised p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-lift sm:rounded-[26px] sm:pb-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="eyebrow">Discover</p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                    Filter by intention
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close intention filter"
                  className="tap-target rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                Counts follow the location you are browsing and the people you can meet.
              </p>

              {counts.error ? (
                <p className="mt-4 rounded-xl border border-hairline bg-sunken px-3 py-3 text-[0.75rem] text-ink-muted">
                  The list did not load. Please try again.
                </p>
              ) : null}

              <div className="mt-4 space-y-2">
                {options.map((option) => {
                  const row = counts.data?.counts.find((item) => item.id === option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={`intention-option-${option.id}`}
                      onClick={() => {
                        onChange(option.id);
                        setOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl border border-hairline bg-raised px-4 py-3 text-left transition-colors hover:border-brand-line hover:bg-sunken"
                    >
                      <span aria-hidden className="text-[1.05rem] leading-none">
                        {option.emoji}
                      </span>
                      <span className="min-w-0 flex-1 text-[0.875rem] font-semibold text-ink">
                        {option.label}
                      </span>
                      <span className="shrink-0 text-[0.75rem] font-medium tabular-nums text-ink-muted">
                        {counts.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          `${row?.count ?? 0}`
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                  className="btn-quiet mt-4 w-full justify-center"
                >
                  <X className="h-4 w-4" />
                  Clear filter
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
