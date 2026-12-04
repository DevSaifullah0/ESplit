# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users
Friends sharing trip, outing and household costs; roommates splitting recurring household costs; small groups that want a transparent record of shared spending. International audience from day one. They use the app on a phone, often right after paying for something (at a table, in a shop, travelling, sometimes offline) and later when settling up.

## Product Purpose
Create groups, record shared expenses, see exactly who owes whom, and record settlements. Success is a balance everyone trusts: correct to the last minor unit, clear about direction ("you owe" vs "you are owed"), and never silently losing an entry made offline.

## Positioning
Correctness and clarity over feature count: integer minor-unit money, deterministic splits, server-authoritative balances, an immutable settlement history with reversals, and visible offline sync state.

## Operating Context
- Groups have one currency each, chosen from all ISO 4217 currencies; default USD. Users pick a preferred default currency in their profile. No currency conversion.
- Members join through an admin's invite link/code. Any active member may add, edit or void expenses; history is kept through soft-deletes, versions and audit events.
- Settlements are user-reported records. The app never moves money and must never imply it did.
- Expenses and settlements can be created offline and sync later with pending/failed states.

## Capabilities and Constraints
- MVP: email/password auth, groups, invite links, equal and exact-amount custom splits, balances, suggested transfers, settlements and reversals, activity feed, offline outbox.
- Out of scope: payments, bank links, OCR, receipts, multi-currency conversion, recurring bills, web dashboard, Google sign-in (later).
- Account deletion: in-app, zero balances required; shared history keeps a "Deleted user" entry.
- Undecided: notification preferences, deep-link invites.

## Brand Commitments
Name: ESplit. Tagline: "Split Smart. Live Better." Mark: a coin split into two halves (src/ui/Logo.tsx; rasters from scripts/brand/make-assets.swift). Palette: Midnight Emerald (midnight #071C17, deep emerald #103D32, emerald #1E8E65, mint #35C98A, champagne #C5A46D, soft white #F5F7F4). Typeface: Inter.

## Evidence on Hand
Product specification in `docs/`. No testimonials, users, metrics or marketing assets exist; do not fabricate any.

## Product Principles
1. Money is exact: every amount shows its currency code and adds up to the unit.
2. Direction is unmistakable: owing and being owed never look alike.
3. Nothing is hidden: pending, failed and offline states are always visible.
4. History is never rewritten: corrections are new, visible events.
5. Fast entry: adding an expense takes seconds, one-handed.

## Accessibility & Inclusion
Accessible labels on all controls, 44pt+ touch targets, readable contrast in light and dark mode, Dynamic Type / font scaling respected, and meaning never conveyed by colour alone (owe/owed also uses words and signs).
