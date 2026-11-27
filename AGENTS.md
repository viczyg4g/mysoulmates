# MySoulmates — project rules

## Always deploy

After any change to this project, deploy to production before reporting back. Do not ask first —
"deploy" is a standing instruction here, not a per-task decision.

```bash
cd "C:\Users\hp\Downloads\mysoulmates (1)"
set -a && . ./.env.local && set +a
npx tsc --noEmit          # must exit 0
npm run build             # must exit 0
npx vercel deploy --prod --yes --token="$VERCEL_TOKEN" --scope viczyg4gs-projects
```

Then confirm the alias actually serves the new build:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://mysoulmates.com.ng/
```

`VERCEL_TOKEN` and `SUPABASE_ACCESS_TOKEN` live in `.env.local` (git-ignored). Never print them,
never paste them into chat, never commit them.

If a change is backend-only (Supabase schema, auth settings), still verify the live site and say
explicitly that the deploy carried no new frontend code.

## Never paste secrets in chat

API keys (Resend, Supabase service role, Vercel) stay in `.env.local` / Supabase secrets. Ask the
user to rotate anything that has already appeared in chat.

## Production database safety

The Supabase project is `apaibfzvbfkvguddbgcn` and is live. Migrations must be additive; never
drop or rewrite columns, policies or rows that real members depend on. Test member-flow changes
with a throwaway account (`*@mysoulmates-test.invalid`) and delete it afterwards.

## Funnel that must keep working

quiz → signup → free profile → dashboard (4 free profiles in full; every other profile shows its
photo but stays locked behind "subscribe to open other profiles") → `/plans` checkout. A
subscription opens `plans.match_limit` profiles (null = all), enforced in the `member_mate_detail`
RPC, which is also the only path that returns a member's WhatsApp contact. Signs of breakage to check after schema work: signups enabled in Auth settings,
`authenticated` role has table grants on `public.profiles` (policies alone are not enough),
`status` allows what the app writes, and `mate_cards` / `member_membership` are readable only by
authenticated members.

## Password recovery

`/reset-password` accepts a Supabase recovery link in any shape it arrives — implicit
(`#access_token=…&type=recovery`), PKCE (`?code=…`) or OTP (`?token_hash=…`) — sets the new
password via `updateUser`, then sends the member to `/dashboard`. Without a token it doubles as
the "email me a link" form, which is where the login screen's "Reset it by email" points.
`supabaseMember` runs with `detectSessionInUrl: false`, so the page must parse the URL itself.

## Known gaps

- Recovery email delivery depends on the project's SMTP; the Resend key still needs rotating.
