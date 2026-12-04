# Google Play: App content answers

Answers for Play Console → **Policy → App content**, matching the Privacy Policy (`src/legal/documents.ts`). If the app starts collecting something new, update both.

## Links

| Field | Value |
|---|---|
| Privacy policy | https://devsaifullah0.github.io/ESplit/privacy/ |
| Terms (if asked) | https://devsaifullah0.github.io/ESplit/terms/ |
| Account deletion URL | https://devsaifullah0.github.io/ESplit/delete-account/ |
| Support email | saifullahshaikh634@gmail.com |

## Data safety

**Overview**
- Does your app collect or share any of the required user data types? **Yes**
- Is all of the user data collected by your app encrypted in transit? **Yes**
- Do you provide a way for users to request that their data is deleted? **Yes** (in the app, and the account deletion URL above)

**Sharing:** answer **No** for every type. Supabase and Firebase are service providers acting for us, which Google doesn't count as sharing, and showing entries to the user's own group members is something the user chose to do.

**Collected data types** (everything else: not collected)

| Category → type | Collected | Processed ephemerally | Required or optional | Purposes |
|---|---|---|---|---|
| Personal info → Name | Yes | No | Required | App functionality, Account management |
| Personal info → Email address | Yes | No | Required | App functionality, Account management |
| Personal info → User IDs | Yes | No | Required | App functionality, Account management |
| Personal info → Phone number | Yes | No | Optional | App functionality |
| Financial info → Other financial info (shared expenses and payments the user records) | Yes | No | Required | App functionality |
| Photos and videos → Photos (profile and group photos) | Yes | No | Optional | App functionality |
| Contacts → Contacts (hashed phone numbers to find friends; not stored) | Yes | **Yes** | Optional | App functionality |
| App activity → Other user-generated content (expense titles and notes) | Yes | No | Required | App functionality |
| Device or other IDs (notification token) | Yes | No | Optional | App functionality |

Not collected: location, web browsing, messages, audio, files, calendar, health and fitness, app performance (no crash logs or diagnostics), installed apps, search history.

## Other App content forms

- **Ads:** No, the app does not contain ads.
- **App access:** "All or some functionality is restricted". Give the reviewer a test account (email and password) that is already in a group with a couple of expenses. Create it on the production project, not your own account.
- **Target audience:** 13 and over (tick 13–15, 16–17, 18 and over). Not designed for children.
- **Content rating:** fill the questionnaire honestly: no violence, sexual content, gambling or user-to-user chat. Users do share content with their groups (names, photos, expense notes).
- **Data deletion:** the account deletion URL above.
- **Financial features:** ESplit records shared expenses but moves no money, holds no funds and gives no loans or advice. Pick the option that matches that (no financial services), and if asked, say it is a bill-splitting record keeper.
- **Government app / News app / Health:** No.

## Before you upload

- **Release signing:** the app is still signed with the debug key. Create an upload keystore, keep it and its passwords safe and outside the repo, set it in `android/app/build.gradle`, and enrol in Play App Signing.
- **Build an AAB** (`./gradlew bundleRelease`) with all architectures. Play needs an AAB, not an APK.
- **Production Supabase project:** if it is not in Mumbai (ap-south-1), change the region line in the Privacy Policy, then run `npm run legal`.
- **Version:** raise `versionCode` and `versionName` in `android/app/build.gradle` for every upload.
