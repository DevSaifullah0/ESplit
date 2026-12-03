# 05 — Security and Row Level Security

## Security principles
- Supabase Auth identifies the caller.
- RLS is mandatory on every user-accessible table.
- Authorization is based on active group membership and role.
- The app must never ship the `service_role` key.
- Client-supplied `created_by`, actor IDs or role values are not trusted.
- Validate membership and permissions inside server-side functions as well as relying on RLS.

## Policy requirements
- Profiles: users can read permitted profile fields for themselves and members they share a group with; users can update only their own profile.
- Groups: only active members can read; only authorized members/admins can update; creator/admin rules must be explicit.
- Group members: active members can read membership list; only admins can invite/remove/change roles, with safeguards preventing removal of the final admin.
- Expenses and splits: only active group members can read; writes go through secure RPCs that validate group membership, payer and split participants.
- Settlements: only active group members can read; writes go through secure RPCs.
- Audit events: read access restricted; clients cannot forge audit events.

## RPC security
- Use `auth.uid()` as the actor identity.
- Validate all IDs belong to the same group.
- Use `SECURITY DEFINER` only when necessary.
- If using `SECURITY DEFINER`, set a safe `search_path`, fully qualify objects, and perform explicit authorization checks.
- Revoke execute permissions from `public` where appropriate; grant only to intended roles.
- Never trust a client-provided role or user ID to grant access.

## Before production
- Test RLS using at least two unrelated users and one group member/non-member scenario.
- Test direct REST access, not only app UI behavior.
- Check storage bucket policies if receipt uploads are enabled.
- Review logs for accidental sensitive data.
- Keep development and production credentials separate.
