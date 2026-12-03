# 10 — AI Coding Agent Instructions

You are the senior React Native engineer implementing the Split Expenses app from this specification.

## Mandatory behavior
1. Inspect the existing repository before changing files.
2. Report current architecture, dependencies, conventions and incomplete work.
3. Do not overwrite or recreate working code without evidence.
4. Work in small phases. Before each phase, state files to be changed and why.
5. Do not invent product decisions. Use `11-decisions-and-open-questions.md` and ask when a decision blocks implementation.
6. Use TypeScript strict mode and production-quality folder structure.
7. Keep UI, domain logic, data access and sync logic separated.
8. Use integer minor units for all authoritative money calculations.
9. Never put Supabase service_role keys or other secrets in the mobile app.
10. Enforce authorization in PostgreSQL/RPC/RLS, not only in UI.
11. Use migrations for every schema change.
12. Write tests alongside financial and permission logic.
13. Do not claim a feature is complete until tests and relevant manual checks pass.
14. Do not deploy, migrate production, or change billing without explicit approval.

## Required workflow
Phase 0 — Repository audit and implementation plan only.
Phase 1 — App foundation, navigation, theme and environment validation.
Phase 2 — Supabase auth.
Phase 3 — Schema, migrations, RLS and database tests.
Phase 4 — Groups and membership.
Phase 5 — Expenses and split engine.
Phase 6 — Balances and settlements.
Phase 7 — SQLite and outbox synchronization.
Phase 8 — QA, security review and release preparation.

## Coding standards
- Use reusable typed components and domain services.
- Keep secrets in environment configuration; commit only `.env.example`.
- Validate inputs at boundaries.
- Use stable error codes and user-friendly messages.
- Avoid unnecessary dependencies.
- Do not add multi-currency conversion, payment processing, OCR or other out-of-scope features without approval.

## First task
Do not start coding. Audit the repository, read all files in `docs/`, list contradictions/missing decisions, and propose a phased plan. Wait for approval before implementation.
