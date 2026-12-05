// Plain-text messages people send from ESplit through WhatsApp, SMS or any
// app: a payment reminder, and a group's summary. Pure, so they're tested.
import { formatMoney } from './money';
import { suggestTransfers } from './settle';
import { t } from '../i18n/t';

/** A friendly nudge to someone who owes you, for one group and currency. */
export function reminderText(name: string, amount: bigint, currency: string, groupName: string): string {
  const first = name.trim().split(/\s+/)[0] || name;
  return t('Hi {name}, a quick reminder from ESplit: you owe me {amount} for "{group}". Thanks!', { name: first, amount: formatMoney(amount, currency), group: groupName });
}

/**
 * A group's position in a few lines: total spent, where each member stands,
 * and the payments that would settle everyone.
 */
export function groupSummaryText(
  groupName: string,
  currency: string,
  spent: bigint,
  nets: readonly { user_id: string; net_minor: bigint }[],
  nameOf: (id: string) => string,
): string {
  const lines = [t('{group} on ESplit', { group: groupName }), t('Total spent: {amount}', { amount: formatMoney(spent, currency) }), ''];
  const open = nets.filter(n => n.net_minor !== 0n);
  if (!open.length) {
    lines.push(t('Everyone is settled up.'));
    return lines.join('\n');
  }
  for (const n of [...open].sort((a, b) => (a.net_minor > b.net_minor ? -1 : 1))) {
    const amount = formatMoney(n.net_minor < 0n ? -n.net_minor : n.net_minor, currency);
    lines.push(`${nameOf(n.user_id)}: ${n.net_minor > 0n ? t('gets back {amount}', { amount }) : t('owes {amount}', { amount })}`);
  }
  lines.push('', t('To settle up:'));
  for (const x of suggestTransfers(nets)) {
    lines.push(t('{from} pays {to} {amount}', { from: nameOf(x.from_user_id), to: nameOf(x.to_user_id), amount: formatMoney(x.amount_minor, currency) }));
  }
  return lines.join('\n');
}
