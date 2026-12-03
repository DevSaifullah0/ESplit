// Haptics for moments that matter, never for every tap: choosing an option,
// pressing a primary action, and the outcome of saving money records. Follows
// the device's own haptics/vibration setting.
import { trigger } from 'react-native-haptic-feedback';

const options = { enableVibrateFallback: false, ignoreAndroidSystemSettings: false };

export const haptic = {
  /** Moving between options: tabs, segments, chips, checkboxes. */
  selection: () => trigger('selection', options),
  /** Pressing a primary action or the Add button. */
  tap: () => trigger('impactLight', options),
  /** A record was saved or recorded. */
  success: () => trigger('notificationSuccess', options),
  /** Something needs attention before continuing. */
  warning: () => trigger('notificationWarning', options),
  /** An action failed. */
  error: () => trigger('notificationError', options),
};
