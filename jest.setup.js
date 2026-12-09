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
// RevenueCat has no Jest runtime. Tests that need purchases mock it themselves.
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    configure: jest.fn(),
    logIn: jest.fn(async () => ({})),
    logOut: jest.fn(async () => ({})),
    getOfferings: jest.fn(async () => ({ current: null })),
    purchasePackage: jest.fn(),
    restorePurchases: jest.fn(async () => ({})),
    getCustomerInfo: jest.fn(async () => ({ managementURL: null })),
  },
  PURCHASES_ERROR_CODE: {
    PURCHASE_CANCELLED_ERROR: '1', STORE_PROBLEM_ERROR: '2', PURCHASE_NOT_ALLOWED_ERROR: '3',
    NETWORK_ERROR: '10', PAYMENT_PENDING_ERROR: '20',
  },
}));
