# 01 — Product Requirements Document (PRD)

## 1. Product summary
A mobile app that lets people create groups, record shared expenses, calculate who owes whom, and record settlements. The first release should prioritize correctness, clarity and reliable synchronization over feature count.

## 2. Target users
- Friends sharing trip, household or outing expenses.
- Roommates splitting recurring household costs.
- Small groups that need a transparent record of shared spending.

## 3. MVP goals
- Users can sign up and sign in.
- Users can create a group and invite/add members.
- Members can add expenses and choose who paid.
- Expenses can be split equally or by explicit custom amounts.
- The app displays each member's net balance.
- Users can record a settlement between two members.
- Group members see authorized updates.
- Core expense entry works offline and syncs later.

## 4. Out of scope for MVP unless explicitly approved
- Bank account integrations or automatic payments.
- Payment processing or holding user funds.
- Receipt OCR / AI extraction.
- Public social feed.
- Complex recurring bills.
- Multi-currency conversion in the first release.
- Web dashboard or admin portal.

## 5. Core user journeys
### Authentication
1. User creates an account using email/password.
2. User verifies email if required by the chosen Supabase Auth configuration.
3. User signs in and reaches the group list.
4. Google sign-in can be added after the email flow is stable.

### Create group
1. User enters group name and optional description.
2. Creator becomes an active group member and group admin.
3. Group appears in the creator's group list.

### Add expense
1. User opens a group and selects Add Expense.
2. User enters title, amount, currency, payer and date.
3. User selects participants and split method.
4. App previews each participant's share and validates totals.
5. User saves; expense and splits are committed atomically.
6. Group balances update.

### Settle up
1. User opens balances.
2. App shows suggested amounts owed, based on net balances.
3. User records a payment between payer and recipient.
4. Settlement is recorded; balances update without deleting historical expenses.

## 6. Functional requirements
- FR-01: Authentication and session persistence.
- FR-02: Create, read, update and archive groups.
- FR-03: Add and manage group members with authorization.
- FR-04: Create, edit and delete expenses subject to permissions and audit rules.
- FR-05: Support equal and custom-amount splits in MVP.
- FR-06: Validate that split allocations exactly equal the expense amount.
- FR-07: Calculate per-member balances deterministically.
- FR-08: Record settlements as separate immutable financial events; corrections use reversal/adjustment records.
- FR-09: Display expense history and balance summaries.
- FR-10: Queue eligible offline writes and synchronize safely.
- FR-11: Prevent duplicate expense/settlement creation on retries.
- FR-12: Restrict all group data to authorized members.

## 7. Non-functional requirements
- Financial calculations must be deterministic and covered by unit tests.
- Money must not use JavaScript floating-point arithmetic for authoritative calculations.
- Every write must be authenticated and authorized on the server.
- Mobile app must not contain privileged Supabase secrets.
- Loading, empty, error and offline states must be designed.
- Sync must be observable: pending, synced and failed states.
- Database migrations must be version-controlled.

## 8. MVP acceptance criteria
- A user cannot read a group they do not belong to.
- A user cannot add an expense to a group they are not authorized to access.
- Split allocations always sum exactly to the expense amount.
- Repeating the same create request with the same idempotency key does not create duplicates.
- A settlement changes balances exactly once.
- Offline queued writes survive app restart.
- A failed sync does not silently discard user-entered data.
- Automated tests cover split math, balance math, permissions and retry behavior.
