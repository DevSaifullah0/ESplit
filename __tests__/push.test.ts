import { buildMessage, formatAmount } from '../supabase/functions/notify-expense/message';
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
