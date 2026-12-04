# Push notifications

When someone adds an expense, everyone else in the group gets
**"Hunza trip — Ali added Rs 1,200.00 for Dinner"**. Tapping it opens the expense.
The person who added it isn't notified. Expenses added offline notify when they sync.

## How it works

1. The app asks for notification permission after sign-in, gets an FCM token, and
   saves it with `register_push_token` (`src/state/push.tsx`). Sign-out removes it.
2. Inserting into `public.expenses` fires `expenses_notify_added`, which posts
   `{ expense_id }` to the `notify-expense` Edge Function via `pg_net`
   (`supabase/migrations/20261208000000_push_notifications.sql`). If anything about
   push fails, the expense still saves.
3. `notify-expense` (`supabase/functions/notify-expense/`) reads the message and the
   other members' tokens with `expense_push_targets`, sends through FCM HTTP v1, and
   drops tokens FCM reports as gone.

## One-time setup

### 1. Firebase

1. Create a project at <https://console.firebase.google.com>.
2. **Add an Android app** with package name `com.esplit`. Download
   `google-services.json` into `android/app/`. Don't commit it to a public repo.
3. **Project settings → Service accounts → Generate new private key.** Keep this JSON
   secret; it can send notifications as your app.

### 2. Supabase

```sh
supabase db push                                   # applies the migration
supabase secrets set PUSH_WEBHOOK_SECRET="$(openssl rand -hex 32)"
supabase secrets set FIREBASE_SERVICE_ACCOUNT="$(cat path/to/service-account.json)"
supabase functions deploy notify-expense --no-verify-jwt
```

Then in the SQL editor, using the same webhook secret as above:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-expense', 'push_webhook_url');
select vault.create_secret('<the PUSH_WEBHOOK_SECRET value>', 'push_webhook_secret');
```

Enable the `pg_net` extension (Database → Extensions) if it isn't already.

### 3. Build the app

Firebase is native code, so the app must be rebuilt once: `npm run android`.
A build without `google-services.json` fails at the Gradle step. JavaScript loaded
into an older build without Firebase keeps working, with pushes off.

### iOS (not set up yet)

Needs a real bundle identifier (still the template default), an Apple Developer
account, an APNs key uploaded to Firebase, `GoogleService-Info.plist`, the Push
Notifications capability, and `pod install`. The JavaScript and server side
already handle iOS.

## Checking it works

- Settings → Notifications shows **On** once permission is granted.
- Add an expense from one account; a second account in the group gets the push.
- Edge Function logs: Supabase dashboard → Edge Functions → notify-expense.
- Requests from the database: `select * from net._http_response order by created desc limit 5;`
