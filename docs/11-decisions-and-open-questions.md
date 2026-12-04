# 11 — Decisions and Open Questions

The following are not yet confirmed. Do not silently assume them in production implementation.

## Recommended MVP defaults
- Launch currency: PKR only.
- One currency per group.
- Split methods: equal and custom amount.
- Authentication: email/password first; Google sign-in after baseline auth works.
- Group invitation: invite by email or shareable invite link; choose one before implementing.
- Offline: allow expense creation while offline; edits/deletes may require connection initially.
- Payments: record settlements only; no actual payment processing.
- Roles: group admin and member.
- Expense edits: creator or group admin; payer may edit only if creator, pending confirmation.
- Financial history: soft-delete/reversal with audit trail.

## Questions to confirm
1. Is the app initially for Pakistan only, or international users from day one?
2. Should a group be restricted to PKR, or can a group choose another single currency?
3. How should users join: invite link, email invitation, phone contacts, or manual member placeholders?
4. Can users add people who do not yet have accounts?
5. Who can edit/delete an expense?
6. Can the payer be excluded from the split participants?
7. Should custom split support percentages and shares, or only exact amounts in MVP?
8. Should settlements be manually entered only, or should the app suggest who pays whom?
9. Is offline expense creation a launch requirement or a later phase?
10. Is receipt/photo upload required for MVP?
11. What is the app name and visual direction?
12. Is Google sign-in required in the first release?

## Freeze before database migration
At minimum, confirm questions 2–8. These choices affect schema, authorization and financial behavior.

## Resolved for the MVP build (2026-12-03)
- Currency: every ISO 4217 circulating currency is supported; default USD. Each group picks one currency; users set a default in Profile. A group's currency can change only while it has no expenses or settlements (no conversion).
- Joining: invite code/link only, created by group admins, valid 7 days, revocable. Every member is a real account (no placeholders).
- Edit/delete: any active member may edit or void an expense; voids are soft deletes with an audit trail. Any active member may reverse a settlement (reversal = new swapped settlement row).
- Payer may be excluded from the split. Custom split = exact amounts only.
- Settlements: suggested (fewest transfers) and manual; overpaying is allowed and flips the balance.
- Offline: creating expenses and recording settlements work offline via the outbox; edits, voids, reversals and membership changes need a connection.
- Leaving or removing a member requires their balance to be zero; the last admin cannot leave while others remain.
- Balance formula corrected from doc 04: `net = paid − owed + settlements_sent − settlements_received`.
- Platform: adaptive iOS + Android. App name: ESplit. Audience: international.

- Account deletion (2026-12-04): in-app, Profile → Delete account. Needs a zero balance in every group. Removes the login, email, phone and photo; the profile stays as a "Deleted user" tombstone so shared history and balances stay intact. A last admin's role passes to the longest-standing active member. Privacy Policy and Terms: `src/legal/documents.ts` (in the app), published from `site/` to https://devsaifullah0.github.io/ESplit/ with an account deletion page.
- Adding from contacts (2026-12-04): contacts on ESplit are added straight into the group (Add, or select several and add together), showing their ESplit name beside the contact name because phone numbers aren't verified. A number claimed by more than one account is never added directly; it falls back to the WhatsApp invite code. People not on ESplit still get the invite code.
- Push notifications (2026-12-04): when an expense is added, every other active member gets "<name> added <amount> for <title>" titled with the group name. See `docs/push-notifications.md`.

## Still open
- Receipt uploads, Google sign-in, other notification types and preferences, deep-link invites.
