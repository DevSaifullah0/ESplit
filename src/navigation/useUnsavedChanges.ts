// Asks before leaving a form with unsaved edits, whichever way the user leaves:
// back button, iOS swipe-back, Android hardware back, or swiping a modal down.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { showDialog } from '../ui/Dialog';
import { t } from '../i18n/t';

/**
 * Returns `leave(fn)`: run a navigation after a successful save without the
 * prompt (the edits are no longer unsaved).
 */
export function useUnsavedChanges(dirty: boolean, message = t("Your changes haven't been saved.")) {
  const navigation = useNavigation();
  const [released, setReleased] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  usePreventRemove(dirty && !released, ({ data }) => {
    showDialog(t('Discard changes?'), message, [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  // Navigate only after the release has committed, so the guard can't catch it.
  useEffect(() => {
    if (released && pending.current) {
      const fn = pending.current;
      pending.current = null;
      fn();
    }
  }, [released]);

  return useCallback((fn: () => void) => {
    pending.current = fn;
    setReleased(true);
  }, []);
}
