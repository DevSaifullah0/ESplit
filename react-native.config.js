// Firebase (push) is Android-only until iOS push is set up (APNs key and
// GoogleService-Info.plist). Remove these entries then, and run pod install.
module.exports = {
  dependencies: {
    '@react-native-firebase/app': { platforms: { ios: null } },
    '@react-native-firebase/messaging': { platforms: { ios: null } },
  },
};
