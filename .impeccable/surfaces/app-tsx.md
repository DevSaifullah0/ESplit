---
version: 1
slug: "app-tsx"
primary_target: "App.tsx"
related_targets: ["src"]
---

## Scope
Whole ESplit native app (adaptive iOS + Android): auth, groups list, group detail, add/edit expense, balances & settle up, members/invite, activity, profile. Mode: Operate.

## Task
Record a shared expense in seconds, see who owes whom without ambiguity, record a settlement, and always see sync state.

## Direction contract
THESIS: Premium, calm money: a Midnight Emerald world where the one figure that matters (where you stand) sits on a deep-emerald hero card, and everything else is quiet, exact and legible. Replaces the earlier fridge-board look (user brief, 2026-12-03).
OWN-WORLD: Soft-white ground (light) / midnight-emerald ground (dark); deep emerald for primary actions, emerald/mint for success and "you're owed", warm red for "you owe", champagne only as a small accent on dark surfaces (never text on light). Inter 400-700, tabular figures for every amount, currency code after the number. Selective glass (floating tab bar only), solid surfaces elsewhere. Avatars from brand-derived colours by stable id.
STORY: Open the app and see your overall position per currency on Home, jump into a group to see its hero (your position, members, total spent) and member balance rails, add an expense with a large amount field, settle with one suggested transfer, and review your share over time on Insights.
FIRST VIEWPORT: Home: greeting + name + avatar, gradient balance hero (overall, you owe, you're owed), four quick actions, group cards, recent activity, floating bottom nav (Home, Groups, centre Add, Insights, Settings).
FORM: Split coin. Raises: departed members print grey; voided entries are struck through, never removed; amounts in tabular columns; pending rows dashed, failed rows red with Retry; charts one hue with every value also written as text.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
