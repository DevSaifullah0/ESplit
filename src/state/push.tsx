import { useEffect, useRef } from 'react';
import { PermissionsAndroid, Platform, TurboModuleRegistry } from 'react-native';
import type * as FCM from '@react-native-firebase/messaging';
import { registerPushToken, unregisterPushToken } from '../data/api';

/** What a tapped notification opens: the expense, or for a payment the group. */
export type PushTarget = { groupId: string; expenseId?: string };

type Message = { data?: Record<string, unknown>; notification?: { title?: string; body?: string } } | null;

// The token registered for the signed-in account on this phone.
let registered: string | null = null;

// Loaded on first use. In a build without Firebase's native module, loading
// the package reports errors; pushes are simply off there instead.
let fcm: typeof FCM | null | undefined;
function firebase(): typeof FCM | null {
  if (fcm === undefined) {
    // Don't even load the package unless the native module is in this build.
    fcm = TurboModuleRegistry.get('NativeRNFBTurboApp') ? (require('@react-native-firebase/messaging') as typeof FCM) : null;
  }
  return fcm;
}

/** Firebase Messaging, or null in a build without Firebase (then pushes are simply off). */
function messaging() {
  try {
    return firebase()?.getMessaging() ?? null;
  } catch {
    return null;
  }
}

const AUTHORIZED = 1; // AuthorizationStatus.AUTHORIZED
const PROVISIONAL = 2; // AuthorizationStatus.PROVISIONAL

async function askPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    // Android 13 made notifications opt-in; older versions allow them by default.
    if (Number(Platform.Version) < 33) {
      return true;
    }
    return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) === 'granted';
  }
  const m = messaging();
  const status = m ? await fcm!.requestPermission(m) : 0;
  return status === AUTHORIZED || status === PROVISIONAL;
}

/** True when the OS will show ESplit's notifications. */
export async function notificationsEnabled(): Promise<boolean> {
  const m = messaging();
  const status = m ? await fcm!.hasPermission(m) : 0;
  return status === AUTHORIZED || status === PROVISIONAL;
}

async function register(token: string) {
  await registerPushToken(token, Platform.OS === 'ios' ? 'ios' : 'android');
  registered = token;
}

/**
 * Stops pushes for the current account on this phone. Call before signing
 * out, while the session can still prove the token is ours.
 */
export async function forgetThisDevice(): Promise<void> {
  const token = registered;
  registered = null;
  if (token) {
    await unregisterPushToken(token).catch(() => {});
  }
  // The next account to sign in here gets a fresh token.
  const m = messaging();
  if (m) {
    await fcm!.deleteToken(m).catch(() => {});
  }
}

function targetOf(message: Message): PushTarget | null {
  const d = message?.data;
  if (!d || typeof d.groupId !== 'string') {
    return null;
  }
  return typeof d.expenseId === 'string' ? { groupId: d.groupId, expenseId: d.expenseId } : { groupId: d.groupId };
}

/**
 * While someone is signed in: register this phone for pushes, open the
 * expense when a notification is tapped, and surface pushes that arrive while
 * the app is open (the OS doesn't show those).
 */
export function usePushNotifications(userId: string | null, onOpen: (t: PushTarget) => void, onForeground: (text: string) => void) {
  const handlers = useRef({ onOpen, onForeground });
  handlers.current = { onOpen, onForeground };

  useEffect(() => {
    const m = userId ? messaging() : null;
    const f = fcm;
    if (!m || !f) {
      return;
    }
    let live = true;
    const open = (msg: Message) => {
      const t = targetOf(msg);
      if (t && live) {
        handlers.current.onOpen(t);
      }
    };

    (async () => {
      try {
        if ((await askPermission()) && live) {
          await register(await f.getToken(m));
        }
      } catch (e) {
        // No network or no Play services: try again next launch.
        console.warn('push registration skipped', e instanceof Error ? e.message : e);
      }
    })();
    f.getInitialNotification(m).then(open, () => {});

    const offRefresh = f.onTokenRefresh(m, token => {
      register(token).catch(() => {});
    });
    const offOpened = f.onNotificationOpenedApp(m, open);
    const offMessage = f.onMessage(m, msg => {
      const n = msg.notification;
      if (live && n?.body) {
        handlers.current.onForeground(n.title ? `${n.title}: ${n.body}` : n.body);
      }
    });
    return () => {
      live = false;
      offRefresh();
      offOpened();
      offMessage();
    };
  }, [userId]);
}
