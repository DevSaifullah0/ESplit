# 07 — API and RPC Contracts

Use Supabase-generated REST access for safe reads and narrowly scoped RPCs for financial mutations.

## Suggested operations
- `create_group(name, description, base_currency)`
- `add_group_member(group_id, user_id or invitation_token)` — final invite model to be decided.
- `create_expense(group_id, title, amount_minor, currency, paid_by, expense_date, splits, idempotency_key)`
- `update_expense(expense_id, expected_version, fields, splits, idempotency_key)`
- `void_expense(expense_id, reason, idempotency_key)`
- `record_settlement(group_id, from_user_id, to_user_id, amount_minor, currency, settled_at, idempotency_key)`
- `reverse_settlement(settlement_id, reason, idempotency_key)`
- `get_group_balances(group_id)` or a secure view/query.

## Contract rules
- Actor identity comes from `auth.uid()`, never from a trusted client field.
- Amounts are integer minor units.
- Every mutation has an idempotency key.
- Validate all group membership and role conditions server-side.
- Expense + splits must be one transaction.
- Return structured errors with stable codes, for example:
  - `NOT_GROUP_MEMBER`
  - `INSUFFICIENT_PERMISSION`
  - `INVALID_SPLIT_TOTAL`
  - `CURRENCY_MISMATCH`
  - `IDEMPOTENCY_CONFLICT`
  - `STALE_VERSION`
- Do not expose stack traces or database internals to the mobile client.

## Note
These are logical contracts, not final SQL signatures. Confirm invitation flow, edit permissions and settlement behavior before generating migrations.
