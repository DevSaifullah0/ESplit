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
