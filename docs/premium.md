# ESplit Premium: setup and operations

ESplit is free to use for splitting and settling up. Premium adds features on top. This guide covers what the code needs and the manual setup in the stores, RevenueCat and Supabase.

## Plans and rules

| Plan | Default price (USD reference) | Who gets it |
|---|---|---|
| Free | — | Everyone. Splitting, balances, settling up, groups and members are never locked. |
| Trial | free, 14 days | Every account automatically. The trial starts at sign-up, or at launch for accounts created before Premium shipped. Nothing is charged. |
| Individual Premium | $2.99 / month, $19.99 / year | The buyer, in every group. |
| Group Premium | $4.99 / month per group | Every active member of the one group an admin assigns it to. |

Prices shown in the app always come from the store, in the buyer's currency and including local taxes. The USD figures are references only, kept in `public.premium_products.reference_usd_cents` for the KPI estimates.

Free limits after the trial (all editable in `public.premium_config`):
- **History:** expenses from the current month and the 2 before it are visible (`free_history_months = 3`). Older expenses are hidden, not deleted. Balances and totals still include every expense, so nobody's debt ever changes because of the plan.
- **Insights:** the 3-month view only. The 6- and 12-month views need Premium.
- **Receipt photos:** 10 uploads per month (`free_receipts_per_month`). Premium allows 300 (`premium_receipts_per_month`).
- **Exports** (CSV/PDF) need Premium: personal exports need Individual Premium, and group reports need either plan.

When a subscription ends, the user returns to these limits and no data is removed.

## How access is decided

1. The app never grants Premium itself. After a purchase or restore it calls the `sync-subscription` Edge Function. That function fetches the subscriber from RevenueCat using the **secret** key and writes the result through `premium_apply_subscriber`.
2. The RevenueCat webhook (`revenuecat-webhook`) does the same sync for renewals, cancellations, billing problems, refunds and expirations. Its Authorization header is checked in constant time. Events are logged and are safe to retry.
3. Database RLS and RPCs enforce the rules, such as the history floor, the receipt storage policy and `get_export_data`. A modified app cannot bypass them.
4. The app caches its entitlements for offline use, for up to `offline_cache_hours` (72). It ignores a cache that belongs to another account or has a date in the future.

## 1. Store products

Product IDs must match `public.premium_products`. If you change any of them, update that table as well.

**Google Play Console** → Monetize → Subscriptions:
- `esplit_individual`, with base plans `monthly` (auto-renewing, 1 month) and `yearly` (auto-renewing, 1 year).
- `esplit_group`, with base plan `monthly`.
- Set prices for each base plan. Play can convert them into other countries' local prices, which you can then adjust.
- Add license testers (Setup → License testing) so test purchases don't charge real cards.

**App Store Connect**: this is blocked until the iOS bundle id is set, see Blockers. Then:
- Create one subscription group, "ESplit Premium", with `esplit_individual_monthly`, `esplit_individual_yearly` and `esplit_group_monthly`.
- Fill in each product's prices, localizations and review screenshot.
- Complete the Paid Apps agreement and the tax and banking forms.

## 2. RevenueCat

1. Create the project and add the Android app (package `com.esplit`) and, once it exists, the iOS app.
2. Connect the stores: a Play service-account JSON for Android, and the App Store Connect API key and in-app purchase key for iOS.
3. Import the products listed above.
4. Entitlements: create `individual` (attach both individual products) and `group` (attach the group product). The server maps products using `premium_products`, so these names are only labels.
5. Offerings: make one offering **current**, with these packages:
   - `$rc_monthly` → individual monthly
   - `$rc_annual` → individual yearly
   - a custom package, e.g. `group_monthly` → group monthly
6. Integrations → Webhooks:
   - URL: `https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook`
   - Authorization header: a long random value you generate, e.g. `openssl rand -hex 32`. Supabase stores the same value (step 3).
7. API keys:
   - The **public** app keys (`goog_…` and `appl_…`) go in the app's `.env`.
   - The **secret** key (`sk_…`) goes only in Supabase secrets. It must never go in the app.

## 3. Supabase

```sh
supabase db push                                   # applies 20261215000000_premium.sql
supabase secrets set REVENUECAT_WEBHOOK_AUTH='<same value as the RevenueCat webhook header>' \
                     REVENUECAT_SECRET_API_KEY='sk_...'
supabase functions deploy revenuecat-webhook --no-verify-jwt
supabase functions deploy sync-subscription
supabase functions deploy export-report
```

The functions use `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase provides automatically. The service-role key is used only inside the functions.

To test with sandbox or license-tester purchases, run:

```sql
update public.premium_config set allow_sandbox = true;
```

Set it back to `false` before release. Otherwise test purchases would grant real access.

The trial clock starts at `premium_config.launched_at`, which the migration sets to the time it runs. To give existing users a fresh trial when the app update actually ships, set it to that date:

```sql
update public.premium_config set launched_at = '2027-01-15T00:00:00Z';
```

## 4. App

1. Add the keys to `.env`, using `.env.example` as the template:
   ```
   REVENUECAT_ANDROID_API_KEY=goog_...
   REVENUECAT_IOS_API_KEY=appl_...
   ```
   If a key is empty, the app runs normally with purchases switched off: the paywall shows "Purchases aren't available on this device right now."
2. Rebuild the native apps, because `react-native-purchases` is a native module: run `cd ios && pod install`, then build both platforms.
3. Test on a real device signed in with a license tester (Android) or a Sandbox account (iOS). Run through buy, restore, cancel in the store, a refund (from the RevenueCat dashboard), and Group Premium assign and move.

## 5. Store listings and policy

Update these before release. They are public text, so review them yourself.
- `site/privacy.md` must cover:
  - purchase and subscription status received from Google Play / the App Store through RevenueCat (a processor);
  - the product analytics events (`public.analytics_events`), which contain no amounts, names or expense titles;
  - generated export files, which are kept in a private bucket and shared by a 10-minute link.
- Play **Data safety**: declare purchase history (app functionality and analytics) and app interactions (analytics).
- App Store **privacy labels**: the same items.
- The Play and App Store subscription terms. The paywall already shows the auto-renewal disclosure and links to the Terms and Privacy pages.

## Analytics and KPIs

These events are allow-listed in `track_event`:
- `paywall_viewed`, `premium_feature_locked`, `upgrade_clicked`
- `subscription_purchase_started`, `_completed`, `_failed`, `_cancelled`
- `subscription_restored`
- `group_premium_viewed`, `group_premium_assigned`
- `premium_feature_used`, `export_created`

Clients are limited to 300 events per user per hour.

To see the numbers, run this from the SQL editor (service role):

```sql
select * from private.premium_kpis;
```

It returns active subscribers, estimated MRR/ARR (from the USD reference prices), 30-day churn and paywall-to-purchase conversion. For revenue in real currencies, use RevenueCat's charts.

## Blockers

- **iOS bundle id:** the Xcode project still uses the template id `org.reactjs.native.example.…`. Set a real bundle id and team before creating the App Store app and products.
- **Credentials:** all keys and the store accounts must be created by the account owner. None are in the repository.
