import { buildMessage, buildSettlementMessage, formatAmount, settlementBody, SettlementTargets } from '../supabase/functions/notify-expense/message';
import { formatMoney } from '../src/domain/money';

describe('push message', () => {
  it('formats amounts like the app does', () => {
    for (const [minor, cur, exp] of [[120000, 'PKR', 2], [1250, 'USD', 2], [5000, 'JPY', 0], [1234567, 'BHD', 3]] as const) {
      expect(formatAmount(minor, cur, exp)).toBe(formatMoney(BigInt(minor), cur));
    }
  });

  it('names who added how much, and where', () => {
    const m = buildMessage(
      {
        expense_id: 'e1',
        group_id: 'g1',
        group_name: 'Hunza trip',
        title: 'Dinner',
        amount_minor: '120000',
        currency: 'PKR',
        exponent: 2,
        added_by: 'Ali',
        tokens: ['t'],
      },
      'device-token',
    );
    expect(m.token).toBe('device-token');
    expect(m.notification).toEqual({ title: 'Hunza trip', body: `Ali added ${formatMoney(120000n, 'PKR')} for Dinner` });
    expect(m.data).toEqual({ type: 'expense_added', groupId: 'g1', expenseId: 'e1' });
    expect(m.android.notification.channel_id).toBe('expenses');
  });
});

describe('payment push', () => {
  const base: SettlementTargets = {
    settlement_id: 's1',
    group_id: 'g1',
    group_name: 'House',
    amount_minor: 300000,
    currency: 'PKR',
    exponent: 2,
    reversal: false,
    from_name: 'Max',
    to_name: 'Lia',
    recorded_by: 'Max',
    recorder_is_from: true,
    recorder_is_to: false,
    targets: [],
  };
  it('tells the receiver who paid them', () => {
    expect(settlementBody(base, 'to')).toBe('Max paid you Rs 3,000.00');
  });
  it('names a third person who recorded it', () => {
    expect(settlementBody({ ...base, recorded_by: 'Noa', recorder_is_from: false }, 'to')).toBe('Noa recorded that Max paid you Rs 3,000.00');
    expect(settlementBody({ ...base, recorded_by: 'Noa', recorder_is_from: false }, 'from')).toBe('Noa recorded that you paid Lia Rs 3,000.00');
    expect(settlementBody({ ...base, recorded_by: 'Lia', recorder_is_from: false, recorder_is_to: true }, 'from')).toBe('Lia recorded your payment of Rs 3,000.00');
  });
  it('says when a payment was reversed', () => {
    expect(settlementBody({ ...base, reversal: true }, 'to')).toBe('Max reversed a payment of Rs 3,000.00');
  });
  it('opens the group when tapped', () => {
    const m = buildSettlementMessage(base, 'tok', 'to');
    expect(m.data).toEqual({ type: 'settlement_recorded', groupId: 'g1' });
    expect(m.android.notification.channel_id).toBe('expenses');
  });
});
