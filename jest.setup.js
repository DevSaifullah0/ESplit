/* global jest */
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);
// Native SQLite is unavailable under Jest; storage logic is tested with node:sqlite.
jest.mock('@op-engineering/op-sqlite', () => ({
  open: () => ({
    execute: async () => ({ rows: [], rowsAffected: 0 }),
    transaction: async fn => fn({ execute: async () => ({ rows: [], rowsAffected: 0 }) }),
  }),
}));
// Native animation, gesture and haptics modules have no Jest runtime.
require('react-native-gesture-handler/jestSetup');
jest.mock('react-native-haptic-feedback', () => ({ trigger: jest.fn() }));
// Firebase Cloud Messaging has no Jest runtime.
jest.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2, EPHEMERAL: 3 },
  getMessaging: () => ({}),
  getToken: jest.fn(async () => 'test-token'),
  deleteToken: jest.fn(async () => {}),
  hasPermission: jest.fn(async () => 1),
  requestPermission: jest.fn(async () => 1),
  getInitialNotification: jest.fn(async () => null),
  onMessage: () => () => {},
  onNotificationOpenedApp: () => () => {},
  onTokenRefresh: () => () => {},
  setBackgroundMessageHandler: jest.fn(),
}));
