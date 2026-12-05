import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { deleteMyAccount, fetchMyProfile, Profile, removeAvatar } from '../data/api';
import { clearCache, readCache, writeCache } from '../data/cache';
import { getLocalDb } from '../data/localDb';
import { supabase } from '../data/supabase';
import { DEFAULT_CURRENCY } from '../domain/currencies';
import { AppError, toAppError, toAuthFailure } from '../domain/errors';
import { googleIdToken, googleSignOut } from './google';
import { forgetThisDevice } from './push';
import { t } from '../i18n/t';

type AuthState = {
  ready: boolean;
  session: Session | null;
  userId: string | null;
  profile: Profile | null;
  /** True when the last session ended without the user signing out (e.g. refresh token rejected). */
  sessionExpired: boolean;
  refreshProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  /** Google's account picker; false when the person cancelled. Creates the account on first use. */
  signInWithGoogle: () => Promise<boolean>;
  signUp: (name: string, email: string, password: string) => Promise<{ needsVerification: boolean }>;
  verifySignup: (email: string, code: string) => Promise<void>;
  resendSignup: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  /**
   * Checks a password-reset code. On success Supabase signs the user in, but
   * `recovering` stays true until a new password is set, so the app keeps them
   * on the reset screens instead of opening the app.
   */
  verifyRecovery: (email: string, code: string) => Promise<void>;
  setNewPassword: (password: string) => Promise<void>;
  /** Abandons a reset after the code was accepted; ends that session on this device. */
  cancelRecovery: () => Promise<void>;
  /** A reset code was accepted and the new password isn't set yet. */
  recovering: boolean;
  signOut: () => Promise<void>;
  /** Checks the current password, then sets a new one. */
  changePassword: (current: string, next: string) => Promise<void>;
  /** Checks the current password, then emails a code to the new address. */
  requestEmailChange: (password: string, newEmail: string) => Promise<void>;
  verifyEmailChange: (newEmail: string, code: string) => Promise<void>;
  /** Deletes the account for good (balances must be zero) and signs out on this device. */
  deleteAccount: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

/** An auth failure with a safe user-facing message. */
export class AuthFailureError extends Error {
  constructor(message: string, public readonly unverified = false) {
    super(message);
    this.name = 'AuthFailureError';
  }
}

function authError(e: unknown): AuthFailureError {
  const f = toAuthFailure(e);
  return new AuthFailureError(f.message, f.unverified);
}

/** Auth calls throw instead of hanging if the network or storage fails mid-way. */
async function call<T extends { error: unknown }>(p: Promise<T>): Promise<T> {
  let res: T;
  try {
    res = await p;
  } catch (e) {
    throw authError(e);
  }
  if (res.error) {
    throw authError(res.error);
  }
  return res;
}

/** Re-checks the signed-in user's password before a sensitive change. */
async function confirmPassword(email: string | undefined, password: string): Promise<void> {
  if (!email) {
    throw new AuthFailureError(t('Sign in again, then try once more.'));
  }
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  if (error) {
    const f = toAuthFailure(error);
    throw new AuthFailureError(f.code === 'invalid_credentials' ? t('Your current password is incorrect.') : f.message);
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const signingOut = useRef(false);
  const userId = session?.user.id ?? null;

  useEffect(() => {
    const auth = supabase().auth;
    auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null)) // unreadable stored session: start signed out, never hang on the splash
      .finally(() => setReady(true));
    const { data } = auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT' && !signingOut.current) {
        setSessionExpired(true);
      }
      if (s) {
        setSessionExpired(false);
      }
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!userId) {
      setProfile(null);
      return;
    }
    const db = await getLocalDb();
    const cached = await readCache<Profile>(db, userId, 'profile');
    if (cached) {
      setProfile(cached);
    }
    try {
      const p = await fetchMyProfile(userId);
      setProfile(p);
      await writeCache(db, userId, 'profile', p);
    } catch (e) {
      if (!cached) {
        // Offline on first launch: fall back to a minimal profile so the app stays usable.
        setProfile({ id: userId, display_name: t('You'), default_currency: DEFAULT_CURRENCY });
      }
      if (!(e instanceof AppError) || e.code !== 'NETWORK') {
        console.warn('profile refresh failed', toAppError(e).code);
      }
    }
  }, [userId]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      userId,
      profile,
      sessionExpired,
      refreshProfile,
      async signIn(email, password) {
        await call(supabase().auth.signInWithPassword({ email: email.trim(), password }));
      },
      async signInWithGoogle() {
        const token = await googleIdToken();
        if (!token) {
          return false;
        }
        await call(supabase().auth.signInWithIdToken({ provider: 'google', token }));
        return true;
      },
      async signUp(name, email, password) {
        const { data } = await call(
          supabase().auth.signUp({
            email: email.trim(),
            password,
            options: { data: { display_name: name.trim() } },
          }),
        );
        // With email confirmation on, Supabase answers a sign-up for an already
        // registered address with a placeholder user that has no identities and
        // sends no email. Without this check the user would wait for a code that
        // never arrives.
        if (!data.session && data.user && data.user.identities?.length === 0) {
          throw authError({ code: 'user_already_exists' });
        }
        return { needsVerification: !data.session };
      },
      async verifySignup(email, code) {
        await call(supabase().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'signup' }));
      },
      async resendSignup(email) {
        await call(supabase().auth.resend({ type: 'signup', email: email.trim() }));
      },
      async requestPasswordReset(email) {
        await call(supabase().auth.resetPasswordForEmail(email.trim()));
      },
      recovering,
      async verifyRecovery(email, code) {
        // Set first: verifying signs the user in, and the navigator must not switch to the app yet.
        setRecovering(true);
        try {
          await call(supabase().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'recovery' }));
        } catch (e) {
          setRecovering(false);
          throw e;
        }
      },
      async setNewPassword(password) {
        await call(supabase().auth.updateUser({ password }));
        setRecovering(false);
      },
      async cancelRecovery() {
        signingOut.current = true;
        try {
          await supabase().auth.signOut({ scope: 'local' });
        } finally {
          signingOut.current = false;
          setRecovering(false);
        }
      },
      async changePassword(current, next) {
        await confirmPassword(session?.user.email, current);
        await call(supabase().auth.updateUser({ password: next }));
      },
      async requestEmailChange(password, newEmail) {
        await confirmPassword(session?.user.email, password);
        await call(supabase().auth.updateUser({ email: newEmail.trim() }));
      },
      async verifyEmailChange(newEmail, code) {
        await call(supabase().auth.verifyOtp({ email: newEmail.trim(), token: code.trim(), type: 'email_change' }));
      },
      async deleteAccount() {
        if (profile?.avatar_path) {
          await removeAvatar(profile.avatar_path);
        }
        await deleteMyAccount();
        // The server already dropped this account's tokens with the login.
        await forgetThisDevice();
        await googleSignOut();
        signingOut.current = true;
        try {
          if (userId) {
            await clearCache(await getLocalDb(), userId).catch(() => {});
          }
          // The login no longer exists on the server; just end it here.
          await supabase().auth.signOut({ scope: 'local' });
          setProfile(null);
          setSessionExpired(false);
        } finally {
          signingOut.current = false;
        }
      },
      async signOut() {
        signingOut.current = true;
        try {
          // Before the session ends: only the signed-in user may remove their token.
          await forgetThisDevice();
          await googleSignOut();
          if (userId) {
            await clearCache(await getLocalDb(), userId).catch(() => {});
          }
          const auth = supabase().auth;
          const { error } = await auth.signOut();
          if (error) {
            // Offline or server error: the global sign-out kept the session. Always end it on this device.
            await auth.signOut({ scope: 'local' });
          }
          setProfile(null);
          setSessionExpired(false);
        } finally {
          signingOut.current = false;
        }
      },
    }),
    [ready, session, userId, profile, sessionExpired, recovering, refreshProfile],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) {
    throw new Error('useAuth outside AuthProvider');
  }
  return v;
}
