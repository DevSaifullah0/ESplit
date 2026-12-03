# ESplit

ESplit is a smart expense-splitting app that makes managing shared expenses effortless. Create groups, track spending, split bills fairly, manage multiple currencies, monitor who owes whom, and record settlements. Stay organized with real-time balance updates and offline access, making shared finances simple, transparent, and stress-free.

Split shared expenses with friends, roommates and trip groups. React Native (CLI, TypeScript) app on a Supabase backend. Product spec: [`docs/`](docs/).

## What's in the box

| Area | Where |
|---|---|
| Database schema, RLS, RPCs (all money writes) | `supabase/migrations/` |
| Database tests (RLS, idempotency, splits, balances, reversals) | `supabase/tests/database.test.sql` |
| Money, splits, settlement suggestions, error codes | `src/domain/` |
| Offline outbox (durable queue, retries, backoff) | `src/sync/outbox.ts` |
| Supabase access, SQLite cache | `src/data/` |
| Auth / sync state, cached resources | `src/state/` |
| Screens and UI kit | `src/screens/`, `src/ui/` |

Money is always integer minor units (`bigint` in TypeScript and Postgres). Balances are computed by the database:
`net = paid − owed + payments_sent − payments_received` (positive = the group owes you).

## Setup

1. **Supabase project.** Create a *development* project at supabase.com (keep production separate), then apply the migration:
   ```sh
   supabase link --project-ref <your-dev-project-ref>
   supabase db push
   ```
2. **Email codes.** The app verifies email and resets passwords with a 6-digit code. In the dashboard, under *Authentication → Emails*, set the **Confirm signup** and **Reset password** templates to include `{{ .Token }}` (copies are in `supabase/templates/`). Turn on *Confirm email* if you want verification.
3. **Environment.** `cp .env.example .env` and fill in `SUPABASE_URL` and the **anon/publishable** key only. Never add the service-role key; `scripts/gen-env.js` refuses to bundle it.
4. **Install and run.**
   ```sh
   npm install
   cd ios && bundle install && bundle exec pod install && cd ..
   npm run ios        # or: npm run android
   ```

## Checks

```sh
npm test            # domain + outbox + render tests (Jest)
npm run typecheck   # TypeScript strict
npm run test:db     # needs a reachable PostgreSQL (PGHOST/PGPORT/PGUSER); applies migrations to a scratch DB
```

`test:db` runs against plain PostgreSQL with a small stand-in for Supabase's `auth` schema (`supabase/tests/shim.sql`). Before release, also run the RLS checks against a real Supabase project with two unrelated users, including direct REST calls.

## Notes

- If this folder lives in an iCloud-synced Desktop, keep `node_modules` out of sync: `xattr -w 'com.apple.fileprovider.ignore#P' 1 node_modules`. Otherwise macOS can evict package files when the disk is low and Jest/Metro will hang.
- Out of scope for this MVP: payments, receipts/OCR, currency conversion, Google sign-in, in-app account deletion.
