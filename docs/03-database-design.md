# 03 — Database Design (Initial Draft)

Use UUID primary keys and `timestamptz` timestamps. Finalize names and constraints before writing migrations.

## Tables

### profiles
- `id uuid primary key references auth.users(id)`
- `display_name text`
- `avatar_path text null`
- `created_at timestamptz`
- `updated_at timestamptz`

### groups
- `id uuid primary key`
- `name text not null`
- `description text null`
- `created_by uuid references profiles(id)`
- `base_currency char(3) not null` — ISO 4217 code, e.g. PKR
- `created_at timestamptz`
- `updated_at timestamptz`
- `archived_at timestamptz null`

### group_members
- `id uuid primary key`
- `group_id uuid references groups(id)`
- `user_id uuid references profiles(id)`
- `role text check in ('admin','member')`
- `status text check in ('active','invited','left')`
- `joined_at timestamptz null`
- Unique constraint on `(group_id, user_id)`.

### expenses
- `id uuid primary key`
- `group_id uuid references groups(id)`
- `created_by uuid references profiles(id)`
- `paid_by uuid references profiles(id)`
- `title text not null`
- `notes text null`
- `amount_minor bigint not null check (amount_minor > 0)`
- `currency char(3) not null`
- `expense_date date not null`
- `idempotency_key uuid not null`
- `created_at timestamptz`
- `updated_at timestamptz`
- `deleted_at timestamptz null`
- Unique constraint on `(created_by, idempotency_key)`.

### expense_splits
- `id uuid primary key`
- `expense_id uuid references expenses(id)`
- `user_id uuid references profiles(id)`
- `share_minor bigint not null check (share_minor >= 0)`
- Unique constraint on `(expense_id, user_id)`.

### settlements
- `id uuid primary key`
- `group_id uuid references groups(id)`
- `from_user_id uuid references profiles(id)`
- `to_user_id uuid references profiles(id)`
- `amount_minor bigint not null check (amount_minor > 0)`
- `currency char(3) not null`
- `settled_at timestamptz`
- `created_by uuid references profiles(id)`
- `idempotency_key uuid not null`
- `created_at timestamptz`
- Unique constraint on `(created_by, idempotency_key)`.

### audit_events (recommended)
- `id uuid primary key`
- `group_id uuid`
- `actor_user_id uuid`
- `entity_type text`
- `entity_id uuid`
- `action text`
- `metadata jsonb`
- `created_at timestamptz`

## Relationships
- One profile can belong to many groups.
- One group has many members.
- One group has many expenses and settlements.
- One expense has one payer and multiple splits.
- Every split participant must be an active member of the expense's group at the time of the operation.

## Money and currency
- Store amounts as integer minor units (`bigint`), never `float`, `real` or JS `number` decimals.
- Currency code must be a valid supported ISO 4217 code.
- Do not assume every currency has exactly two decimal places. Maintain currency metadata (exponent/minor-unit scale).
- For MVP, require each group to use one currency and reject expenses in a different currency. Add conversion only after defining FX source, rate timestamp, rounding and historical snapshot rules.

## Database invariants
- Sum of an expense's splits equals its `amount_minor`.
- Payer and split users are active group members.
- Expense and all split rows are inserted/updated/deleted atomically.
- Settlement participants are distinct active members of the same group.
- No hard delete of financial history in normal user flows; use reversal/soft-delete with audit history.
