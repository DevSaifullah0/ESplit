# 04 — Financial Business Rules

## 1. Currency policy for MVP
Use one currency per group. Store currency as an ISO 4217 code and amounts as integer minor units. Do not silently convert currencies. Multi-currency is a later feature requiring explicit FX rules and stored rate snapshots.

## 2. Equal split
Given total `T` minor units and `N` participants:
- `base = floor(T / N)`
- `remainder = T % N`
- Allocate `base + 1` to the first `remainder` participants in a stable deterministic order; allocate `base` to the rest.
- Stable order must be explicit (e.g. sorted by user UUID), not dependent on UI ordering.
- Sum must equal `T` exactly.

## 3. Custom amount split
- Each participant has a non-negative integer share.
- Sum of shares must equal total exactly.
- Reject save if totals differ.
- Do not silently adjust a user's entered share.

## 4. Balance definition
For each member:
- `net_balance = total_paid - total_owed - net_settlement_outflow`
- A positive balance means the group owes that member.
- A negative balance means that member owes the group.
- Define settlement direction consistently and test it with examples before implementation.
- Calculate per currency; never combine different currencies into one numeric balance.

## 5. Settlements
- Settlement is a separate record, not an edit to an expense.
- A settlement from A to B reduces A's debt to B.
- Use an atomic operation and idempotency key.
- Corrections should create a reversal/adjustment event rather than silently changing historical records.
- Do not claim that money was transferred; the app records a user-reported settlement only.

## 6. Idempotency
- Client generates a UUID per logical create operation.
- Retries reuse the same key.
- Database enforces uniqueness.
- Same key + same payload returns the original result where feasible.
- Same key + different payload returns a conflict error.

## 7. Edit and delete rules
- Define who can edit an expense (creator, payer, group admin) before implementation.
- Editing must replace expense and splits atomically.
- Deletion should be soft-delete or reversal with audit trail.
- Never delete settlements as if a payment never happened; use reversal.

## 8. Required edge-case tests
- 100 minor units split among 3 people.
- 1 minor unit split among 4 people.
- Custom split totals one unit short/over.
- Payer not included in participants.
- Duplicate create request.
- Two simultaneous edits.
- Member leaves group while an offline expense is pending.
- Settlement amount greater than the recorded debt.
- Different currencies in one group (must reject in MVP).
