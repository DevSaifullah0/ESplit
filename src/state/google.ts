// Google sign-in on the device: returns a Google ID token that Supabase
// exchanges for a session (signInWithIdToken). Off (and the button hidden)
// until the client IDs are in .env and the build has the native module.
import { Platform, TurboModuleRegistry } from 'react-native';
import type * as GoogleSignInModule from '@react-native-google-signin/google-signin';
import { googleClientIds } from '../config/env';

let lib: typeof GoogleSignInModule | null | undefined;
function google(): typeof GoogleSignInModule | null {
  if (lib === undefined) {
    const ids = googleClientIds();
    const configured = !!ids.web && (Platform.OS !== 'ios' || !!ids.ios);
    lib = configured && TurboModuleRegistry.get('RNGoogleSignin') ? (require('@react-native-google-signin/google-signin') as typeof GoogleSignInModule) : null;
    lib?.GoogleSignin.configure({ webClientId: ids.web, iosClientId: ids.ios || undefined });
  }
  return lib;
}

/** True when this build can offer "Continue with Google". */
export const googleAvailable = () => google() !== null;

/** Shows Google's account picker; the ID token, or null if the person cancelled. */
export async function googleIdToken(): Promise<string | null> {
  const g = google();
  if (!g) {
    throw new Error('Google sign-in is not set up in this build.');
  }
  if (Platform.OS === 'android') {
    await g.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }
  try {
    const res = await g.GoogleSignin.signIn();
    if (!g.isSuccessResponse(res)) {
      return null;
    }
    if (!res.data.idToken) {
      throw new Error('Google did not return a sign-in token.');
    }
    return res.data.idToken;
  } catch (e) {
    if (g.isErrorWithCode(e) && (e.code === g.statusCodes.SIGN_IN_CANCELLED || e.code === g.statusCodes.IN_PROGRESS)) {
      return null;
    }
    throw e;
  }
}

/** Forgets the Google account on this phone so the next sign-in shows the picker. */
export async function googleSignOut(): Promise<void> {
  await google()?.GoogleSignin.signOut().catch(() => {});
}
