import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { fetchMyProfile, Profile } from '../data/api';
import { clearCache, readCache, writeCache } from '../data/cache';
import { getLocalDb } from '../data/localDb';
import { supabase } from '../data/supabase';
import { DEFAULT_CURRENCY } from '../domain/currencies';
import { AppError, toAppError, toAuthFailure } from '../domain/errors';

type AuthState = {
  ready: boolean;
  session: Session | null;
  userId: string | null;
  profile: Profile | null;
  /** True when the last session ended without the user signing out (e.g. refresh token rejected). */
  sessionExpired: boolean;
  refreshProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<{ needsVerification: boolean }>;
  verifySignup: (email: string, code: string) => Promise<void>;
  resendSignup: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  resetPassword: (email: string, code: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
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
        setProfile({ id: userId, display_name: 'You', default_currency: DEFAULT_CURRENCY });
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
      async resetPassword(email, code, password) {
        const auth = supabase().auth;
        await call(auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'recovery' }));
        await call(auth.updateUser({ password }));
      },
      async signOut() {
        signingOut.current = true;
        try {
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
    [ready, session, userId, profile, sessionExpired, refreshProfile],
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
