import React, { useState } from 'react';
import { ChevronDown, Loader2, Search, Sparkles, X } from 'lucide-react';
import { GENOTYPE_OPTIONS, NIGERIAN_STATES } from '../../constants/profileOptions';
import {
  EMPTY_MATE_SEARCH,
  parseMateQuery,
  type MateSearchValues,
} from '../../utils/mateSearch';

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
}

const FIELD =
  'w-full rounded-sm border border-hairline bg-ivory px-2.5 py-2 text-[0.82rem] text-ink focus:border-brand-line focus:outline-none focus:ring-2 focus:ring-brand/15';

const FIELD_LABEL = 'mb-1 block text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-ink-faint';

/**
 * A slim "Search better" bar that opens into the filters only when needed, with
 * "Find my match" always one tap below. Collapsing keeps the dashboard short on
 * a phone while the natural-language box, age range, location and genotype stay
 * one tap away.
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
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialValues?.keywords ?? '');
  const [filters, setFilters] = useState<MateSearchValues>(
    initialValues ?? EMPTY_MATE_SEARCH
  );
  const [summary, setSummary] = useState<string[]>([]);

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
    };
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const values = collectValues();

    setFilters(values);
    setSummary(parseMateQuery(query).summary);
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

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      className="mt-5 overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise"
    >
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls="mate-search-panel"
          className="flex min-h-[48px] flex-1 items-center gap-2.5 px-3.5 text-left"
        >
          <Search className="h-4 w-4 shrink-0 text-brand" />
          <span className="text-[0.88rem] font-semibold text-ink">Search better</span>
          <span className="hidden truncate text-[0.72rem] text-ink-faint sm:inline">
            Age · location · genotype
          </span>
          <ChevronDown
            className={`ml-auto h-4 w-4 shrink-0 text-ink-faint transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        {active && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search and matches"
            className="flex w-11 shrink-0 items-center justify-center border-l border-hairline text-ink-faint hover:bg-sunken hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div id="mate-search-panel" className="animate-drop-in border-t border-hairline p-3 sm:p-4">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`e.g. a ${seeking} in Abuja, 27`}
                aria-label="Describe the mate you are looking for"
                className="w-full rounded-sm border border-hairline bg-ivory py-2.5 pl-9 pr-9 text-[0.88rem] text-ink placeholder:text-ink-faint focus:border-brand-line focus:outline-none focus:ring-2 focus:ring-brand/15 [&::-webkit-search-cancel-button]:hidden"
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

            <button type="submit" disabled={busy} className="btn-primary shrink-0 !px-4">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span className="hidden sm:inline">Search</span>
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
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
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[0.7rem] text-ink-faint">Searching for</span>
              {summary.map((item) => (
                <span
                  key={item}
                  className="rounded-full border border-hairline bg-sunken px-2 py-0.5 text-[0.68rem] font-medium text-ink-soft"
                >
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="border-t border-hairline p-3 sm:p-4">
        <button
          type="button"
          onClick={handleMatch}
          disabled={matchBusy}
          className="btn-primary w-full disabled:opacity-70"
        >
          {matchBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          Find my match
        </button>
        <p className="mt-1.5 text-center text-[0.7rem] leading-relaxed text-ink-faint">
          Ranked by where you live, genotype safety, faith and age.
        </p>
      </div>
    </form>
  );
};
