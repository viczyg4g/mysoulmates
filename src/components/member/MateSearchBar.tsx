import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { m as motion, useReducedMotion } from 'motion/react';
import { GENOTYPE_OPTIONS, NIGERIAN_STATES } from '../../constants/profileOptions';
import { EMPTY_MATE_SEARCH, parseMateQuery, type MateSearchValues } from '../../utils/mateSearch';
import { ShimmerButton } from '../ui/shimmer-button';

interface MateSearchBarProps {
  /** A search is running right now. */
  busy: boolean;
  /** The best-match request is running right now. */
  matchBusy: boolean;
  /** A search or match is currently showing (so a Clear action is meaningful). */
  active: boolean;
  /** What the member is looking for, for the placeholder example. */
  seeking: 'woman' | 'man';
  /** Values already in the URL, so BACK/refresh restores the search. */
  initialValues?: MateSearchValues;
  onSearch: (values: MateSearchValues) => void;
  onMatch: (values: MateSearchValues) => void;
  onClear: () => void;
  /** Sits to the left of the Find my match card (the connections meter). */
  leadingCard?: React.ReactNode;
  /** The Intention button beside "Find my match" (same row). */
  intentionButton?: React.ReactNode;
  /** Extra chips drawn before "Search better" (state + country pickers). */
  chips?: React.ReactNode;
  /** A one-time caption under the chip row (the location hint). */
  chipsCaption?: React.ReactNode;
}

const FIELD =
  'w-full rounded-md border border-hairline bg-ivory px-3 py-3 text-[0.875rem] text-ink focus:border-brand-line focus:outline-none focus:ring-2 focus:ring-brand/15';

const FIELD_LABEL = 'mb-1 block text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-ink-faint';

/**
 * Discovery controls: the connections card, the "Find my match" + "Intention"
 * row, the subtitle under it, the state/country selector row and the filter
 * sheet. The filters live in a bottom sheet so the photo grid stays the first
 * thing a member sees.
 */
export const MateSearchBar: React.FC<MateSearchBarProps> = ({
  busy,
  matchBusy,
  active,
  seeking,
  initialValues,
  onSearch,
  onMatch,
  onClear,
  leadingCard,
  intentionButton,
  chips,
  chipsCaption,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialValues?.keywords ?? '');
  const [filters, setFilters] = useState<MateSearchValues>(initialValues ?? EMPTY_MATE_SEARCH);
  const [summary, setSummary] = useState<string[]>([]);
  const reduce = useReducedMotion();

  const update = (patch: Partial<MateSearchValues>) =>
    setFilters((current) => ({ ...current, ...patch }));

  /** Typed words win where they say something; controls fill the gaps. */
  const collectValues = (): MateSearchValues => {
    const parsed = parseMateQuery(query);
    return {
      minAge: parsed.values.minAge || filters.minAge,
      maxAge: parsed.values.maxAge || filters.maxAge,
      state: parsed.values.state || filters.state,
      genotype: parsed.values.genotype || filters.genotype,
      keywords: parsed.values.keywords,
      verified: filters.verified,
    };
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const values = collectValues();

    setFilters(values);
    setSummary(parseMateQuery(query).summary);
    setOpen(false);
    onSearch(values);
  };

  const handleMatch = () => {
    const values = collectValues();
    setFilters(values);
    setSummary(parseMateQuery(query).summary);
    setOpen(false);
    onMatch(values);
  };

  const handleClear = () => {
    setQuery('');
    setFilters(EMPTY_MATE_SEARCH);
    setSummary([]);
    onClear();
  };

  // Escape closes the sheet. Nothing is pushed onto history, so BACK keeps
  // meaning "go back" exactly as it does today.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      {/* The connections card, then the Find my match + Intention row. */}
      <div className="space-y-2">
        {leadingCard}

        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-stretch gap-2">
          <motion.div
            className="min-w-0"
            whileTap={reduce ? undefined : { scale: 0.985 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          >
            <ShimmerButton
              type="button"
              onClick={handleMatch}
              disabled={matchBusy}
              background="var(--color-brand)"
              shimmerColor="rgba(255,255,255,0.55)"
              shimmerSize="0.045em"
              shimmerDuration="4.2s"
              borderRadius="16px"
              className="flex h-full min-h-[52px] w-full items-center justify-start gap-2 rounded-2xl border-0 px-3 py-2 text-left text-white shadow-lift disabled:opacity-70 sm:gap-3 sm:px-4"
            >
              <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 sm:h-8 sm:w-8">
                {matchBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4 text-gold-cream" />
                )}
              </span>
              <span className="relative min-w-0 flex-1 truncate font-display text-[0.875rem] font-semibold leading-tight sm:text-[0.875rem]">
                Find my match
              </span>
            </ShimmerButton>
          </motion.div>

          <div className="min-w-0">{intentionButton}</div>
        </div>

      </div>

      {/* Chip row: state + country selectors, what you are filtering by. */}
      <div className="no-scrollbar -mx-1 mt-4 flex items-center gap-2 overflow-x-auto px-1 pb-1">
        {chips}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          className="glass inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[0.75rem] font-semibold text-ink transition-colors hover:bg-sunken"
        >
          <SlidersHorizontal className="h-4 w-4 text-brand" />
          Search better
          {(() => {
            const c = [filters.minAge, filters.maxAge, filters.state, filters.genotype, filters.keywords, filters.verified].filter(Boolean).length;
            return c > 0 ? <span className="rounded-full bg-brand px-2 text-[0.75rem] text-white">{c}</span> : null;
          })()}
        </button>
        {active && (
          <button
            type="button"
            onClick={handleClear}
            className="glass inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[0.75rem] font-medium text-ink-muted transition-colors hover:text-ink"
          >
            <X className="h-4 w-4" />
            Clear
          </button>
        )}
      </div>

      {chipsCaption && <div className="mt-2">{chipsCaption}</div>}

      {/* The sheet is portalled: the cards sit in their own stacking
          context above the hero, which would otherwise trap it under the dock. */}
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
            role="dialog"
            aria-modal="true"
            aria-label="Search filters"
          >
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setOpen(false)}
            className="absolute inset-0 cursor-default bg-scrim/55 backdrop-blur-[2px]"
          />

          <form
            onSubmit={handleSubmit}
            role="search"
            className="relative max-h-[88dvh] w-full max-w-lg animate-settle overflow-y-auto overscroll-contain rounded-t-[24px] border border-hairline bg-raised p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-lift sm:rounded-[26px] sm:pb-6"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eyebrow">Filters</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">Search better</h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close filters"
                className="tap-target rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={`e.g. a ${seeking} in Abuja, 27`}
                  aria-label="Describe the mate you are looking for"
                  className="w-full rounded-md border border-hairline bg-ivory py-3 pl-8 pr-8 text-[0.875rem] text-ink placeholder:text-ink-faint focus:border-brand-line focus:outline-none focus:ring-2 focus:ring-brand/15 [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear the search text"
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-faint hover:bg-sunken hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="block">
                <span className={FIELD_LABEL}>Min age</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={18}
                  max={70}
                  value={filters.minAge}
                  onChange={(event) => update({ minAge: event.target.value.slice(0, 2) })}
                  placeholder="18"
                  className={FIELD}
                />
              </label>
              <label className="block">
                <span className={FIELD_LABEL}>Max age</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={18}
                  max={70}
                  value={filters.maxAge}
                  onChange={(event) => update({ maxAge: event.target.value.slice(0, 2) })}
                  placeholder="70"
                  className={FIELD}
                />
              </label>
              <label className="block">
                <span className={FIELD_LABEL}>Location</span>
                <select
                  value={filters.state}
                  onChange={(event) => update({ state: event.target.value })}
                  className={FIELD}
                >
                  <option value="">Any location</option>
                  {NIGERIAN_STATES.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                  <option value="Outside Nigeria">Outside Nigeria</option>
                </select>
              </label>
              <label className="block">
                <span className={FIELD_LABEL}>Genotype</span>
                <select
                  value={filters.genotype}
                  onChange={(event) => update({ genotype: event.target.value })}
                  className={FIELD}
                >
                  <option value="">Any genotype</option>
                  {GENOTYPE_OPTIONS.filter((option) => option !== 'Not sure yet').map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {summary.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[0.75rem] text-ink-faint">Searching for</span>
                {summary.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-hairline bg-sunken px-2 py-1 text-[0.75rem] font-medium text-ink-soft"
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}

            <label className="mt-3 flex items-center justify-between gap-3 rounded-md border border-hairline bg-sunken px-4 py-3">
              <span className="text-[0.75rem] font-medium text-ink">Verified members only</span>
              <input
                type="checkbox"
                checked={filters.verified}
                onChange={(event) => update({ verified: event.target.checked })}
                className="h-4 w-4 accent-[color:var(--color-brand)]"
              />
            </label>

            <button type="submit" disabled={busy} className="btn-primary mt-6 w-full">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Search profiles
            </button>

            <p className="mt-3 text-center text-[0.75rem] leading-relaxed text-ink-faint">
              Ranked by where you live, genotype safety, faith and age.
            </p>
          </form>
          </div>,
          document.body
        )}
    </>
  );
};
