# 08 — UI/UX Screen Map

## Navigation proposal
Use a simple bottom tab layout:
- Groups
- Activity
- Friends (optional; can be omitted from MVP)
- Profile

## Screens
### Authentication
- Welcome
- Sign up
- Sign in
- Forgot password
- Email verification / auth callback state

### Main app
- Groups list
- Create group
- Group overview
- Group members
- Invite/add member
- Expense list
- Add expense
- Expense details
- Edit expense
- Group balances
- Settle up
- Settlement history

### Shared states
- Loading
- Empty state
- Offline banner
- Pending sync indicator
- Sync failed / retry
- Permission denied
- Form validation errors

### Profile/settings
- Profile details
- Currency/locale preferences
- Notification preferences (later)
- Sign out
- Delete account request (define compliant process before release)

## UX requirements
- Show currency code next to every amount.
- Clearly distinguish "you owe" and "you are owed".
- Show who paid and how the expense was split.
- Preview split amounts before save.
- Never hide pending/offline status.
- Confirm destructive actions.
- Provide accessible labels, touch targets and readable contrast.
- Avoid implying that a settlement was processed by the app; label it as recorded/reported.
