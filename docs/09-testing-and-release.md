# 09 — Testing and Release Plan

## Test layers
### Unit tests
- Equal split and remainder distribution.
- Custom split validation.
- Balance calculation per currency.
- Settlement direction.
- Idempotency behavior.
- Currency exponent/minor-unit conversion.

### Database/integration tests
- RPC atomicity: expense and splits either all persist or none persist.
- Duplicate request does not duplicate records.
- RLS prevents cross-group reads and writes.
- Role rules are enforced.
- Stale version is rejected.
- Settlement reversal preserves history.

### Mobile tests
- Auth/session persistence.
- Create group and expense.
- Offline queue survives app restart.
- Reconnect syncs once.
- Account switch does not leak cached data.
- Pending and failed states are visible.

## Release gates
- No privileged key in app bundle.
- RLS tests pass with multiple users.
- Financial invariants pass.
- Migrations apply cleanly to a fresh Supabase project.
- Backup/restore strategy understood.
- Error reporting reviewed for PII leakage.
- Terms, privacy policy and account deletion process prepared before public launch.

## Build sequence
1. Project skeleton and navigation.
2. Supabase environment and authentication.
3. Database migrations and RLS.
4. Groups and membership.
5. Expense creation and splits.
6. Balance calculations.
7. Settlement recording.
8. SQLite cache and outbox sync.
9. Realtime refresh and error monitoring.
10. QA, security review and release.
