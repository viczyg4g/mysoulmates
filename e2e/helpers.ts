import type { Page } from '@playwright/test';

export const QA_EMAIL = process.env.E2E_EMAIL || 'qa.paid.woman@mysoulmates-test.invalid';
export const QA_PASSWORD = process.env.E2E_PASSWORD || 'QaLaunch2026!';

interface Session {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  user?: { id?: string };
}

/**
 * Signs the QA member in through the Supabase API and seeds the same
 * localStorage entry the app writes on a real sign-in. Faster and steadier
 * than typing the form in every test, and it exercises the app's own
 * "read the persisted session" path.
 */
export async function signIn(page: Page): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Supabase env is missing from .env.local');

  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: QA_EMAIL, password: QA_PASSWORD }),
  });
  const session = (await res.json()) as Session;
  if (!session.access_token) {
    throw new Error(`Sign-in failed: ${JSON.stringify(session).slice(0, 200)}`);
  }

  await page.goto('/');
  await page.evaluate(
    ([key, value]) => window.localStorage.setItem(key, value),
    ['mysoulmates-member-auth', JSON.stringify(session)] as const
  );
}

/** Sign in and land on Discover with the feed painted. */
export async function openDashboard(page: Page): Promise<void> {
  await signIn(page);
  await page.goto('/dashboard');
  await page.getByTestId('discover-grid').first().waitFor({ state: 'visible', timeout: 20_000 });
}

/** "3 of 15 connections used" → 3 */
export async function connectionUsed(page: Page): Promise<number> {
  const text = (await page.getByTestId('connections-used').first().textContent()) || '';
  const match = text.match(/(\d+)\s+of\s+\d+/);
  if (!match) throw new Error(`Could not read the connection count from "${text}"`);
  return Number(match[1]);
}

/** Names of the cards currently drawn, in order. */
export async function cardNames(page: Page): Promise<string[]> {
  return page
    .getByTestId('discover-grid')
    .first()
    .locator('button img[alt]')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLImageElement).alt));
}

/**
 * Card names once the grid has stopped changing (photos are signed a moment
 * after the cards render), so a comparison is not made against a half-painted
 * grid.
 */
export async function stableCardNames(page: Page): Promise<string[]> {
  let previous = await cardNames(page);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(150);
    const current = await cardNames(page);
    const same =
      current.length === previous.length &&
      current.every((name, index) => name === previous[index]);
    if (same && current.length > 0) return current;
    previous = current;
  }
  return previous;
}

/** True when any loading spinner is on screen. */
export async function hasSpinner(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.animate-spin')).some((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    })
  );
}

export const CHECKING_TEXT = /Checking your plan|Checking what your plan|Checking your connections|Checking plan/;
