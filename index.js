/**
 * @format
 */

import { AppRegistry, TurboModuleRegistry } from 'react-native';
import App from './App';

// Expense pushes carry a notification the OS shows by itself; nothing to do
// in the background, but Firebase expects a handler to be registered early.
// Skipped in a build without Firebase's native module: pushes are off there.
if (TurboModuleRegistry.get('NativeRNFBTurboApp')) {
  const fcm = require('@react-native-firebase/messaging');
  fcm.setBackgroundMessageHandler(fcm.getMessaging(), async () => {});
}
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
