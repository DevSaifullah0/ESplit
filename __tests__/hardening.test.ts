import { amountProblem, MAX_MINOR, parseAmount } from '../src/domain/money';
import { AppError, AUTH_MESSAGES, toAppError, toAuthFailure } from '../src/domain/errors';
import { emailProblem, signUpProblems } from '../src/domain/validation';
import { fetchWithTimeout, REQUEST_TIMEOUT_MS } from '../src/data/supabase';

describe('amountProblem', () => {
  it('accepts valid amounts and leaves empty input to the form', () => {
    expect(amountProblem('', 2)).toBeNull();
    expect(amountProblem('12.5', 2)).toBeNull();
    expect(amountProblem('1,234.56', 2)).toBeNull();
    expect(amountProblem('1200', 0)).toBeNull();
    expect(amountProblem('0.001', 3)).toBeNull();
  });

  it('rejects zero with a specific message', () => {
    expect(amountProblem('0', 2)).toBe('Enter an amount greater than 0.');
    expect(amountProblem('0.00', 2)).toBe('Enter an amount greater than 0.');
  });

  it('explains too many decimals per currency precision, never rounds', () => {
    expect(amountProblem('1.234', 2)).toBe('Use at most 2 decimal places for this currency.');
    expect(amountProblem('1.5', 0)).toBe("This currency doesn't use decimals. Enter a whole number.");
    expect(amountProblem('1.2345', 3)).toBe('Use at most 3 decimal places for this currency.');
    expect(parseAmount('1.234', 2)).toBeNull();
  });

  it('rejects non-numbers and negatives', () => {
    expect(amountProblem('abc', 2)).toBe('Enter a number, like 12.50.');
    expect(amountProblem('-5', 2)).toBe('Enter a number, like 12.50.');
    expect(amountProblem('1e5', 0)).toBe('Enter a whole number, like 1200.');
    expect(amountProblem('.', 2)).toBe('Enter a number, like 12.50.');
  });

  it('flags amounts beyond the server maximum as too large', () => {
    const max = MAX_MINOR.toString();
    expect(amountProblem(max, 0)).toBeNull();
    expect(amountProblem(max + '0', 0)).toBe('That amount is too large.');
    expect(amountProblem('99999999999999999.99', 2)).toBe('That amount is too large.');
  });
});

describe('toAppError HTTP mapping', () => {
  it('maps PostgREST no-rows to NOT_FOUND (deleted or no longer visible)', () => {
    expect(toAppError({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }).code).toBe('NOT_FOUND');
  });
  it('maps 429 and 5xx to transient codes the outbox keeps retrying', () => {
    const limited = toAppError({ status: 429, message: 'Too Many Requests' });
    const down = toAppError({ status: 503, message: 'upstream connect error' });
    expect(limited.code).toBe('RATE_LIMITED');
    expect(down.code).toBe('SERVER_UNAVAILABLE');
    expect(limited.permanent).toBe(false);
    expect(down.permanent).toBe(false);
  });
  it('never leaks raw server text', () => {
    const e = toAppError({ message: 'duplicate key value violates unique constraint "x"', code: '23505' });
    expect(e.code).toBe('UNKNOWN');
    expect(e.userMessage).not.toMatch(/constraint/);
  });
  it('treats a timeout as a network failure', () => {
    expect(toAppError(new TypeError('Network request timed out')).code).toBe('NETWORK');
  });
});

describe('toAuthFailure', () => {
  it('maps Supabase auth codes to safe, specific messages', () => {
    expect(toAuthFailure({ code: 'invalid_credentials', message: 'Invalid login credentials' }).message).toBe(
      'Email or password is incorrect.',
    );
    expect(toAuthFailure({ code: 'weak_password' }).message).toMatch(/stronger password/);
    expect(toAuthFailure({ code: 'user_already_exists' }).message).toMatch(/already exists/);
    expect(toAuthFailure({ code: 'over_email_send_rate_limit', status: 429 }).message).toMatch(/Wait a minute/);
  });
  it('flags unverified accounts so sign-in can route to verification', () => {
    expect(toAuthFailure({ code: 'email_not_confirmed' })).toEqual({
      message: 'Verify your email address to finish signing in.',
      unverified: true,
      code: 'email_not_confirmed',
    });
    expect(toAuthFailure({ message: 'Email not confirmed' }).unverified).toBe(true);
  });
  it('reports a failed verification/reset email as an email problem, not a connection problem', () => {
    // Observed from Supabase when its mailer refuses to send (HTTP 500, no code).
    const err = { name: 'AuthRetryableFetchError', status: 500, message: 'Error sending confirmation email' };
    expect(toAuthFailure(err).message).toBe(AUTH_MESSAGES.email_send_failed);
    expect(toAuthFailure({ status: 500, message: 'Error sending recovery email' }).message).toBe(
      AUTH_MESSAGES.email_send_failed,
    );
  });
  it('falls back to app error mapping instead of raw messages', () => {
    expect(toAuthFailure({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }).message).toBe(
      new AppError('NETWORK').userMessage,
    );
    expect(toAuthFailure({ message: 'pq: internal stuff' }).message).toBe(new AppError('UNKNOWN').userMessage);
  });
});

describe('auth form validation', () => {
  it('validates email', () => {
    expect(emailProblem('')).toBe('Enter your email address.');
    expect(emailProblem('a@b')).toMatch(/valid email/);
    expect(emailProblem('  a@b.co ')).toBeNull();
  });
  it('validates sign-up fields', () => {
    const ok = { name: 'Riya', email: 'r@x.io', password: 'longenough', confirm: 'longenough' };
    expect(Object.values(signUpProblems(ok)).every(v => v === null)).toBe(true);
    expect(signUpProblems({ ...ok, name: '   ' }).name).toBe('Enter your name.');
    expect(signUpProblems({ ...ok, name: 'x'.repeat(81) }).name).toMatch(/80 characters/);
    expect(signUpProblems({ ...ok, password: 'short', confirm: 'short' }).password).toMatch(/at least 8/);
    expect(signUpProblems({ ...ok, password: '        ', confirm: '        ' }).password).toMatch(/only spaces/);
    expect(signUpProblems({ ...ok, confirm: 'different!' }).confirm).toBe('Passwords do not match.');
  });
});

describe('fetchWithTimeout', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it('aborts a hung request and fails as a network TypeError', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_input: unknown, init?: { signal?: { addEventListener: (t: string, f: () => void) => void } }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    ) as unknown as typeof fetch;
    const p = fetchWithTimeout('https://example.test');
    jest.advanceTimersByTime(REQUEST_TIMEOUT_MS + 1);
    await expect(p).rejects.toThrow(TypeError);
    await expect(p).rejects.toThrow('Network request timed out');
  });

  it('passes through responses that arrive in time', async () => {
    const res = { ok: true } as Response;
    global.fetch = jest.fn(async () => res) as unknown as typeof fetch;
    await expect(fetchWithTimeout('https://example.test')).resolves.toBe(res);
  });
});
