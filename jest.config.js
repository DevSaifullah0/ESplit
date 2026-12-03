module.exports = {
  preset: '@react-native/jest-preset',
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-.*|@supabase|@op-engineering)/)',
  ],
  setupFiles: ['./jest.setup.js'],
  // Resolves Reanimated and Worklets to their JS implementations under Jest.
  resolver: 'react-native-reanimated/jest/resolver',
};
