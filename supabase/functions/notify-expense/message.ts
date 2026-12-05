// Pure message building for notify-expense; no Deno APIs, so Jest can test it.

export type PushTargets = {
  expense_id: string;
  group_id: string;
  group_name: string;
  title: string;
  amount_minor: number | string;
  currency: string;
  exponent: number;
  added_by: string;
  tokens: string[];
};

/** "Rs 1,200.00" / "$12.50": the local symbol, the currency's own decimals. */
export function formatAmount(minor: number | string | bigint, currency: string, exponent: number): string {
  const m = BigInt(minor);
  const neg = m < 0n;
  const abs = neg ? -m : m;
  const scale = 10n ** BigInt(exponent);
  const whole = (abs / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = exponent > 0 ? '.' + (abs % scale).toString().padStart(exponent, '0') : '';
  let symbol = currency;
  try {
    symbol =
      new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0)
        .find(p => p.type === 'currency')?.value ?? currency;
  } catch {
    // Unknown to this runtime's ICU data: fall back to the ISO code.
  }
  // Same rule as the app's formatMoney: letter symbols get a space.
  const gap = /[A-Za-z]$/.test(symbol) ? ' ' : '';
  return `${neg ? '-' : ''}${symbol}${gap}${whole}${frac}`;
}

/** The FCM v1 message for one device. */
export function buildMessage(t: PushTargets, token: string) {
  const amount = formatAmount(t.amount_minor, t.currency, t.exponent);
  return {
    token,
    notification: {
      title: t.group_name,
      body: `${t.added_by} added ${amount} for ${t.title}`,
    },
    // Opens the expense when tapped. FCM data values must be strings.
    data: { type: 'expense_added', groupId: t.group_id, expenseId: t.expense_id },
    android: {
      priority: 'high',
      notification: { channel_id: 'expenses', tag: t.expense_id },
    },
    apns: {
      payload: { aps: { sound: 'default', 'thread-id': t.group_id } },
    },
  };
}

export type SettlementTargets = {
  settlement_id: string;
  group_id: string;
  group_name: string;
  amount_minor: number | string;
  currency: string;
  exponent: number;
  reversal: boolean;
  from_name: string;
  to_name: string;
  recorded_by: string;
  recorder_is_from: boolean;
  recorder_is_to: boolean;
  targets: { token: string; side: 'from' | 'to' }[];
};

/** What a recorded payment says to one of the two people in it. */
export function settlementBody(t: SettlementTargets, side: 'from' | 'to'): string {
  const amount = formatAmount(t.amount_minor, t.currency, t.exponent);
  if (t.reversal) {
    return `${t.recorded_by} reversed a payment of ${amount}`;
  }
  if (side === 'to') {
    return t.recorder_is_from ? `${t.from_name} paid you ${amount}` : `${t.recorded_by} recorded that ${t.from_name} paid you ${amount}`;
  }
  return t.recorder_is_to ? `${t.to_name} recorded your payment of ${amount}` : `${t.recorded_by} recorded that you paid ${t.to_name} ${amount}`;
}

/** The FCM v1 message for one device about a recorded payment. Opens the group. */
export function buildSettlementMessage(t: SettlementTargets, token: string, side: 'from' | 'to') {
  return {
    token,
    notification: { title: t.group_name, body: settlementBody(t, side) },
    data: { type: 'settlement_recorded', groupId: t.group_id },
    android: {
      priority: 'high',
      notification: { channel_id: 'expenses', tag: t.settlement_id },
    },
    apns: {
      payload: { aps: { sound: 'default', 'thread-id': t.group_id } },
    },
  };
}
