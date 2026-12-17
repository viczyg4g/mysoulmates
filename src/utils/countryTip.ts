/**
 * The "all of Nigeria" tip shows on the first 1–2 taps of the country selector,
 * then stops. Narrowing to a state also retires it: the member has used it.
 */
const TIP_KEY = 'mysoulmates:country-tip-count';
const MAX_SHOWS = 2;

function readCount(): number {
  try {
    const raw = Number(window.localStorage.getItem(TIP_KEY) ?? '0');
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return MAX_SHOWS;
  }
}

export function shouldShowCountryTip(): boolean {
  return readCount() < MAX_SHOWS;
}

export function noteCountryTipShown(): void {
  try {
    window.localStorage.setItem(TIP_KEY, String(Math.min(readCount() + 1, MAX_SHOWS)));
  } catch {
    /* private mode — the tip simply does not repeat */
  }
}

/** Call when the member narrows to one state: no more tips. */
export function retireCountryTip(): void {
  try {
    window.localStorage.setItem(TIP_KEY, String(MAX_SHOWS));
  } catch {
    /* ignore */
  }
}
