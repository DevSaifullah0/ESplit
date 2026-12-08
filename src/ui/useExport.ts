// Export a report: asks CSV or PDF, has the server build it (the plan is checked
// there), then opens the short-lived download link in the browser/viewer.
import { useState } from 'react';
import { Linking } from 'react-native';
import { createExport } from '../data/premium';
import type { Feature } from '../domain/entitlements';
import { toAppError } from '../domain/errors';
import { track, usePremium } from '../state/premium';
import { t } from '../i18n';
import { showDialog } from './Dialog';
import { useOpenPaywall } from './Premium';

export function useExport(opts: { groupId?: string; from?: string; title?: string }) {
  const premium = usePremium();
  const openPaywall = useOpenPaywall();
  const [busy, setBusy] = useState(false);
  const feature: Feature = opts.groupId ? 'export_group' : 'export_personal';
  const allowed = premium.can(feature, opts.groupId);

  const run = async (format: 'csv' | 'pdf') => {
    setBusy(true);
    try {
      const { url } = await createExport({ groupId: opts.groupId, format, from: opts.from, title: opts.title });
      track('export_created', { format, scope: opts.groupId ? 'group' : 'personal' });
      await Linking.openURL(url);
    } catch (e) {
      const err = toAppError(e);
      if (err.code === 'PREMIUM_REQUIRED') {
        // The server knows better than the cache: refresh and offer Premium.
        premium.refresh().catch(() => {});
        openPaywall(feature, opts.groupId);
      } else {
        showDialog(t("Couldn't create the report"), err.userMessage);
      }
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (!allowed) {
      openPaywall(feature, opts.groupId);
      return;
    }
    showDialog(t('Export'), t('CSV opens in spreadsheet apps. PDF is a printable report.'), [
      { text: t('CSV'), onPress: () => run('csv') },
      { text: t('PDF'), onPress: () => run('pdf') },
      { text: t('Cancel'), style: 'cancel' },
    ]);
  };

  return { start, busy, allowed };
}
