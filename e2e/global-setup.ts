/**
 * Puts the QA member back to a known state before the suite runs: no opened
 * profiles, so "open a new profile" is genuinely new on every run.
 *
 * Only rows belonging to the reserved `@mysoulmates-test.invalid` account are
 * touched.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const PROJECT = 'apaibfzvbfkvguddbgcn';
const EMAIL = process.env.E2E_EMAIL || 'qa.paid.woman@mysoulmates-test.invalid';

/**
 * Vercel protects preview deployments behind a login. A protection-bypass
 * secret turns into a `_vercel_jwt` cookie, which every browser context here
 * loads from `.auth/vercel-bypass.json`.
 */
async function writeBypassState() {
  const secret = process.env.E2E_BYPASS_SECRET;
  const baseURL = process.env.E2E_BASE_URL?.replace(/\/+$/, '');
  if (!secret || !baseURL) return;

  const host = new URL(baseURL).hostname;
  const res = await fetch(
    `${baseURL}/?x-vercel-protection-bypass=${secret}&x-vercel-set-bypass-cookie=true`,
    { redirect: 'manual' },
  );
  const raw = res.headers.getSetCookie?.() ?? [];
  const jwt = raw
    .map((line) => /^_vercel_jwt=([^;]+)/.exec(line)?.[1])
    .find(Boolean);
  if (!jwt) throw new Error('Vercel protection bypass cookie was not issued');

  const file = path.resolve('.auth/vercel-bypass.json');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(
    file,
    JSON.stringify({
      cookies: [
        {
          name: '_vercel_jwt',
          value: jwt,
          domain: host,
          path: '/',
          expires: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
          httpOnly: true,
          secure: true,
          sameSite: 'Lax',
        },
      ],
      origins: [],
    }),
  );
}

async function sql(query: string) {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN is missing from .env.local');

  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (res.status >= 300) {
    const body = (await res.text()).slice(0, 300);
    // A revoked or expired personal access token must not take the whole
    // suite down: the reset simply does not happen, and the connection-count
    // tests that depend on it are reported instead of silently "passing".
    if (res.status === 401 || res.status === 403) {
      console.warn(
        `\n!! Supabase reset skipped — the management token was rejected (${res.status}).` +
          `\n!! Regenerate SUPABASE_ACCESS_TOKEN in .env.local; the connection-count tests` +
          `\n!! need it to start from a clean allowance.\n`
      );
      return;
    }
    throw new Error(`reset failed ${res.status}: ${body}`);
  }
}

export default async function globalSetup() {
  if (!process.env.VITE_SUPABASE_URL) {
    throw new Error('VITE_SUPABASE_URL is missing from .env.local');
  }

  await writeBypassState();

  await sql(`
    delete from public.member_connections
     where user_id in (select id from auth.users where email = '${EMAIL}');
    delete from public.member_unlocks
     where user_id in (select id from auth.users where email = '${EMAIL}');
    delete from public.boosts
     where user_id in (select id from auth.users where email = '${EMAIL}');
    -- Give the QA member a home state that actually has members in it, so the
    -- Discover feed is never legitimately empty during the run.
    update public.profiles set state_of_residence = 'Lagos'
     where user_id in (select id from auth.users where email = '${EMAIL}');
  `);
}

/** Clears opened profiles again — used before the connection-count tests. */
export async function resetUnlocks() {
  await sql(`
    delete from public.member_connections
     where user_id in (select id from auth.users where email = '${EMAIL}');
    delete from public.member_unlocks
     where user_id in (select id from auth.users where email = '${EMAIL}');
  `);
}
