import { t, tk } from '../i18n/t';

// Stable error codes returned by the RPCs plus client-side conditions.
export const ERROR_MESSAGES = {
  NOT_AUTHENTICATED: tk('Your session has ended. Please sign in again.'),
  NOT_GROUP_MEMBER: tk("You're not a member of this group anymore."),
  INSUFFICIENT_PERMISSION: tk('Only a group admin can do that.'),
  INVALID_INPUT: tk('Some details are missing or invalid.'),
  INVALID_CURRENCY: tk('That currency is not supported.'),
  INVALID_SPLITS: tk('The split is not valid.'),
  INVALID_SPLIT_TOTAL: tk("The split doesn't add up to the expense amount."),
  INVALID_PAYER: tk('The payer is not an active member of this group.'),
  INVALID_PARTICIPANT: tk('Someone in this split is no longer an active member of the group.'),
  CURRENCY_MISMATCH: tk("The amount's currency doesn't match the group currency."),
  CURRENCY_LOCKED: tk("Some amounts don't fit this currency's decimal places, so the group can't switch to it."),
  IDEMPOTENCY_CONFLICT: tk('This request conflicts with an earlier one. Please review and save again.'),
  STALE_VERSION: tk('Someone else changed this expense. Reload it and try again.'),
  EXPENSE_VOIDED: tk('This expense has been deleted.'),
  SAME_USER: tk("Payer and recipient can't be the same person."),
  ALREADY_REVERSED: tk('This settlement has already been reversed.'),
  CANNOT_REVERSE_REVERSAL: tk("A reversal can't be reversed. Record a new settlement instead."),
  GROUP_ARCHIVED: tk('This group is archived and read-only.'),
  INVITE_INVALID: tk('This invite link is invalid or has expired.'),
  LAST_ADMIN: tk('Make someone else an admin first.'),
  BALANCE_NOT_SETTLED: tk('This balance must be settled to zero first.'),
  NOT_FOUND: tk("That item couldn't be found."),
  NETWORK: tk("You're offline or the server can't be reached."),
  SERVER_UNAVAILABLE: tk("We couldn't connect to ESplit. Please try again shortly."),
  RATE_LIMITED: tk('Too many attempts. Wait a minute and try again.'),
  PREMIUM_REQUIRED: tk('This is part of ESplit Premium.'),
  GROUP_ALREADY_PREMIUM: tk('This group already has Group Premium from another member.'),
  RECEIPT_LIMIT: tk("You've used this month's receipt uploads."),
  PURCHASES_UNAVAILABLE: tk("Purchases aren't available on this device right now."),
  PURCHASE_CANCELLED: tk('Purchase cancelled. You have not been charged.'),
  PURCHASE_PENDING: tk("Your purchase is pending. Premium starts once the store confirms the payment."),
  PURCHASE_FAILED: tk("The purchase didn't go through. You have not been charged."),
  UNKNOWN: tk('Something went wrong. Please try again.'),
} as const;

export type ErrorCode = keyof typeof ERROR_MESSAGES;

/** Errors that will fail again if retried unchanged. */
const PERMANENT: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'NOT_GROUP_MEMBER', 'INSUFFICIENT_PERMISSION', 'INVALID_INPUT', 'INVALID_CURRENCY',
  'INVALID_SPLITS', 'INVALID_SPLIT_TOTAL', 'INVALID_PAYER', 'INVALID_PARTICIPANT',
  'CURRENCY_MISMATCH', 'CURRENCY_LOCKED', 'IDEMPOTENCY_CONFLICT', 'STALE_VERSION',
  'EXPENSE_VOIDED', 'SAME_USER', 'ALREADY_REVERSED', 'CANNOT_REVERSE_REVERSAL',
  'GROUP_ARCHIVED', 'INVITE_INVALID', 'LAST_ADMIN', 'BALANCE_NOT_SETTLED', 'NOT_FOUND',
  'PREMIUM_REQUIRED', 'GROUP_ALREADY_PREMIUM', 'RECEIPT_LIMIT', 'PURCHASES_UNAVAILABLE', 'PURCHASE_CANCELLED',
]);

export class AppError extends Error {
  constructor(public readonly code: ErrorCode, detail?: string) {
    super(detail ?? ERROR_MESSAGES[code]);
    this.name = 'AppError';
  }
  get userMessage(): string {
    return t(ERROR_MESSAGES[this.code]);
  }
  get permanent(): boolean {
    return PERMANENT.has(this.code);
  }
}

type ErrorLike = { message?: unknown; code?: unknown; status?: unknown; name?: unknown };

/** Maps Supabase/PostgREST/network errors to an AppError without leaking internals. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }
  const e = (err ?? {}) as ErrorLike;
  const message = typeof e.message === 'string' ? e.message : '';
  if (message in ERROR_MESSAGES) {
    return new AppError(message as ErrorCode);
  }
  if (e.code === 'PGRST116') {
    // .single() matched no rows: deleted, or no longer visible to you.
    return new AppError('NOT_FOUND');
  }
  if (e.code === '42501') {
    return new AppError('INSUFFICIENT_PERMISSION');
  }
  if (e.code === 'PGRST301' || e.status === 401 || /jwt/i.test(message)) {
    return new AppError('NOT_AUTHENTICATED');
  }
  if (e.status === 429) {
    return new AppError('RATE_LIMITED');
  }
  if (typeof e.status === 'number' && e.status >= 500) {
    return new AppError('SERVER_UNAVAILABLE');
  }
  if (
    e.name === 'TypeError' ||
    e.name === 'AuthRetryableFetchError' ||
    /network|fetch|timed? ?out|offline/i.test(message)
  ) {
    return new AppError('NETWORK');
  }
  return new AppError('UNKNOWN');
}

// ---------------------------------------------------------------- auth

export type AuthFailure = {
  message: string;
  /** Sign-in was refused because the email address isn't verified yet. */
  unverified?: boolean;
  /** The auth error code, when it was one we know. */
  code?: string;
};

export const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: tk('Email or password is incorrect.'),
  email_not_confirmed: tk('Verify your email address to finish signing in.'),
  user_already_exists: tk('An account with this email already exists. Sign in instead.'),
  email_exists: tk('An account with this email already exists. Sign in instead.'),
  weak_password: tk('Choose a stronger password: at least 8 characters, not a common one.'),
  same_password: tk('Your new password must be different from the old one.'),
  otp_expired: tk('That code is wrong or has expired. Request a new one.'),
  user_banned: tk('This account has been disabled. Contact support for help.'),
  signup_disabled: tk('New sign-ups are turned off right now.'),
  email_address_invalid: tk('Enter a valid email address.'),
  over_email_send_rate_limit: tk('Too many emails sent. Wait a minute before asking for another code.'),
  over_request_rate_limit: tk('Too many attempts. Wait a minute and try again.'),
  email_send_failed: tk("We couldn't send the email right now. Try again in a few minutes."),
};

/**
 * Turns a Supabase Auth error into a safe, specific message. Never returns the
 * server's raw text, which can leak internals or confirm whether an account exists.
 */
export function toAuthFailure(err: unknown): AuthFailure {
  const e = (err ?? {}) as ErrorLike;
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  if (code in AUTH_MESSAGES) {
    return { message: t(AUTH_MESSAGES[code]), unverified: code === 'email_not_confirmed', code };
  }
  // Older servers send no code; fall back to the documented messages.
  if (/invalid login credentials/i.test(message)) {
    return { message: t(AUTH_MESSAGES.invalid_credentials), code: 'invalid_credentials' };
  }
  if (/email not confirmed/i.test(message)) {
    return { message: t(AUTH_MESSAGES.email_not_confirmed), unverified: true };
  }
  if (/already registered/i.test(message)) {
    return { message: t(AUTH_MESSAGES.user_already_exists) };
  }
  // The server could not send a confirmation, reset or sign-in email (mailer
  // misconfigured or over its quota). It arrives as a 500, which would
  // otherwise read as a connection problem.
  if (/error sending .*email/i.test(message)) {
    return { message: t(AUTH_MESSAGES.email_send_failed) };
  }
  if (/token has expired|invalid.*otp|otp.*invalid/i.test(message)) {
    return { message: t(AUTH_MESSAGES.otp_expired) };
  }
  return { message: toAppError(err).userMessage };
}
