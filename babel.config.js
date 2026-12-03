module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // Compiles Reanimated worklets; must stay the last plugin.
  plugins: ['react-native-worklets/plugin'],
};
