/**
 * Local memory for the two Discover onboarding cues.
 *
 * The hints are teaching nudges, not member data, so they live in the browser:
 * a device that has already learned the gesture stops being taught. The
 * session counter is kept per browser session (sessionStorage) while the
 * "learned" flags are kept across sessions (localStorage), so closing the tab
 * does not restart the lessons.
 */

export interface OnboardingHintState {
  /** How many Discover sessions have started on this device. */
  sessions: number;
  /** The member has slid the suggestions pager themselves. */
  slid: boolean;
  /** The member has opened the location selector at least once. */
  locationOpened: boolean;
  /** Local date (YYYY-MM-DD) the slide peek was last played. */
  peekDay: string | null;
}

const STATE_KEY = 'mysoulmates:onboarding-hints-v1';
const SESSION_KEY = 'mysoulmates:onboarding-session-v1';

/** Teach the peek and the location caption for the first few visits only. */
export const HINT_SESSIONS = 3;

const EMPTY: OnboardingHintState = {
  sessions: 0,
  slid: false,
  locationOpened: false,
  peekDay: null,
};

export function todayKey(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readHintState(): OnboardingHintState {
  const store = storage();
  if (!store) return { ...EMPTY };
  try {
    const raw = store.getItem(STATE_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<OnboardingHintState>;
    return {
      sessions: Number(parsed.sessions ?? 0),
      slid: Boolean(parsed.slid),
      locationOpened: Boolean(parsed.locationOpened),
      peekDay: typeof parsed.peekDay === 'string' ? parsed.peekDay : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

function writeHintState(state: OnboardingHintState): OnboardingHintState {
  const store = storage();
  if (store) {
    try {
      store.setItem(STATE_KEY, JSON.stringify(state));
    } catch {
      /* private mode: the hints simply show again next visit */
    }
  }
  return state;
}

/**
 * Counts at most one session per browser session, so a refresh does not use
 * up one of the three teaching visits. Safe to call more than once.
 */
export function beginHintSession(): OnboardingHintState {
  const state = readHintState();
  let counted = false;
  try {
    counted = window.sessionStorage.getItem(SESSION_KEY) === '1';
    if (!counted) window.sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    counted = true;
  }
  if (counted) return state;
  return writeHintState({ ...state, sessions: state.sessions + 1 });
}

/** The member slid the pager: the peek must never play again. */
export function markSuggestionsSlid(): void {
  const state = readHintState();
  if (state.slid) return;
  writeHintState({ ...state, slid: true });
}

/** The location selector was opened: the shine and caption stop for good. */
export function markLocationOpened(): void {
  const state = readHintState();
  if (state.locationOpened) return;
  writeHintState({ ...state, locationOpened: true });
}

export function markPeekShown(): void {
  const state = readHintState();
  const day = todayKey();
  if (state.peekDay === day) return;
  writeHintState({ ...state, peekDay: day });
}

/** Once a day, for the first three visits, and never after a real slide. */
export function peekAllowed(state: OnboardingHintState): boolean {
  return !state.slid && state.sessions <= HINT_SESSIONS && state.peekDay !== todayKey();
}

/** Shown until the member taps the location (or the three visits run out). */
export function locationHintAllowed(state: OnboardingHintState): boolean {
  return !state.locationOpened && state.sessions <= HINT_SESSIONS;
}
