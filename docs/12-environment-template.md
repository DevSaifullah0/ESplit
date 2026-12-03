# 12 — Environment Template

Create `.env.example` in the app repository. Never commit real credentials.

```env
# Supabase project URL
SUPABASE_URL=

# Supabase publishable/anon key only; safe for client use when RLS is correctly configured
SUPABASE_ANON_KEY=

# Optional app environment label
APP_ENV=development

# Sentry DSN (optional until monitoring is configured)
SENTRY_DSN=
```

## Rules
- Mobile app may use the Supabase publishable/anon key only.
- Never add `SUPABASE_SERVICE_ROLE_KEY` to React Native environment variables.
- Keep development and production projects separate.
- Rotate any key that was accidentally committed.
- Configure redirect URLs and OAuth client IDs in the provider dashboard and native platform configuration.
