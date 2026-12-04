# ESplit Privacy Policy

> **Draft for review.** Fill in every `[bracketed]` item, have it checked against the laws of the countries you launch in, and publish it at a public URL before submitting to the App Store or Google Play. It describes the app as built on 2026-12-04; update it whenever the app starts collecting something new.

**Effective date:** [date]
**Who we are:** ESplit is operated by [your name or company], [country]. Contact: saifullahshaikh634@gmail.com

ESplit helps friends record shared expenses and see who owes whom. It does not move money, connect to bank accounts, or show ads.

## What we collect

| Data | Why | Where it's kept |
|---|---|---|
| **Email address and password** | To create your account and sign you in. Passwords are stored only as a secure hash by our authentication provider. | Our backend (Supabase) |
| **Display name** | Shown to people in your groups. | Our backend |
| **Profile photo** (optional) | Shown to people in your groups. Stored in a private bucket; only people who share a group with you can see it. | Our backend |
| **Phone number** (optional) | Lets friends who already have your number find you on ESplit. It is never shown to other users. | Our backend, in a table no other user can read |
| **Groups, expenses, splits, payments and notes you enter** | This is the service: working out balances for your group. Everyone in a group can see that group's entries. | Our backend, and a copy on your phone for offline use |
| **Group photos** (optional) | Shown to members of that group. | Our backend |

### Your contacts

If you choose **Add from contacts**, ESplit reads the phone numbers in your address book **on your device**, turns each one into a one-way SHA-256 fingerprint, and sends only those fingerprints to check which of your contacts already use ESplit. Contact names and raw numbers never leave your phone, and the fingerprints are not stored. You can decline contacts permission and invite people with a code instead.

### What we don't collect

No location, no advertising identifiers, no analytics or tracking SDKs, no payment or bank details, and no crash reports at this time.

## Services we use

- **Supabase** ([hosting region]) stores your account and group data and sends sign-in and verification emails.
- **open.er-api.com** provides currency exchange rates for the approximate conversions shown in the app. The app only asks it for rates; it sends no personal data, though like any web request it sees your IP address.
- **Your email app**, if you tap Contact support.

We do not sell your personal data or share it with advertisers.

## On your phone

ESplit keeps a cache of your groups and any entries waiting to sync, so the app works offline. Signing out removes the cached data for your account from that phone (entries still waiting to sync are kept so they aren't lost, and sync the next time you sign in to the same account).

## How long we keep data

We keep your data while your account exists. Expenses and payments are a shared record: when someone edits or deletes an entry, the history is kept so the group can see what changed.

## Deleting your account

In the app, go to **Profile → Delete account**. You need a zero balance in every group first. Deleting your account:

- permanently removes your login, email address, phone number and profile photo;
- removes you from all your groups;
- keeps the expenses and payments you were part of, shown under **"Deleted user"**, so the other members' balances stay correct.

You can also email saifullahshaikh634@gmail.com to ask for deletion or for a copy of your data.

## Your rights

Depending on where you live, you may have the right to access, correct, export or delete your personal data, and to complain to a data protection authority. You can change your name, phone number, photo, email and password in **Profile** at any time. For anything else, email us.

## Children

ESplit is not directed at children under [13/16, depending on your launch countries], and we don't knowingly collect their data.

## Security

Data is sent over encrypted connections (HTTPS). Database access rules ensure people can only see groups they belong to. No system is perfectly secure, so please use a strong, unique password.

## Changes

If we change this policy we'll update the effective date above, and tell you in the app if the change is significant.
