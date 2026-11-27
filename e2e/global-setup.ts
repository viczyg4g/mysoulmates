/**
 * Puts the QA member back to a known state before the suite runs: no opened
 * profiles, so "open a new profile" is genuinely new on every run.
 *
 * Only rows belonging to the reserved `@mysoulmates-test.invalid` account are
 * touched.
 */
const PROJECT = 'apaibfzvbfkvguddbgcn';
const EMAIL = process.env.E2E_EMAIL || 'qa.paid.woman@mysoulmates-test.invalid';

async function sql(query: string) {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN is missing from .env.local');

  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (res.status >= 300) {
    throw new Error(`reset failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

export default async function globalSetup() {
  if (!process.env.VITE_SUPABASE_URL) {
    throw new Error('VITE_SUPABASE_URL is missing from .env.local');
  }

  await sql(`
    delete from public.member_unlocks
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
    delete from public.member_unlocks
     where user_id in (select id from auth.users where email = '${EMAIL}');
  `);
}
