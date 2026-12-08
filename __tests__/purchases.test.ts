import Purchases from 'react-native-purchases';
import { Platform } from 'react-native';

jest.mock('../src/config/env', () => ({ revenueCatKeys: jest.fn(() => ({ android: 'goog_test', ios: 'appl_test' })) }));

const env = require('../src/config/env') as { revenueCatKeys: jest.Mock };

const P = Purchases as unknown as Record<string, jest.Mock>;

function fresh() {
  let mod: typeof import('../src/data/purchases');
  jest.isolateModules(() => {
    mod = require('../src/data/purchases');
  });
  return mod!;
}

const pkg = (identifier: string, packageType: string, price: number, currencyCode = 'PKR') => ({
  packageType,
  product: {
    identifier,
    price,
    priceString: `Rs ${price}`,
    currencyCode,
    subscriptionPeriod: packageType === 'ANNUAL' ? 'P1Y' : packageType === 'MONTHLY' ? 'P1M' : null,
    pricePerMonthString: packageType === 'ANNUAL' ? `Rs ${Math.round(price / 12)}` : null,
    introPrice: null,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  env.revenueCatKeys.mockReturnValue({ android: 'goog_test', ios: 'appl_test' });
});

describe('purchases', () => {
  it('is unavailable without a key for this platform and never configures', async () => {
    env.revenueCatKeys.mockReturnValue({ android: '', ios: '' });
    const m = fresh();
    expect(m.purchasesAvailable()).toBe(false);
    await m.identify('user-1');
    expect(P.configure).not.toHaveBeenCalled();
    await expect(m.getPlans()).rejects.toMatchObject({ code: 'PURCHASES_UNAVAILABLE' });
  });

  it('configures with the Supabase user id, switches accounts and logs out', async () => {
    const m = fresh();
    await m.identify('user-1');
    const key = Platform.OS === 'ios' ? 'appl_test' : 'goog_test';
    expect(P.configure).toHaveBeenCalledWith({ apiKey: key, appUserID: 'user-1' });
    await m.identify('user-1');
    expect(P.logIn).not.toHaveBeenCalled();
    await m.identify('user-2');
    expect(P.logIn).toHaveBeenCalledWith('user-2');
    await m.identify(null);
    expect(P.logOut).toHaveBeenCalled();
  });

  it('reads plans from the store offering with store prices', async () => {
    const m = fresh();
    await m.identify('user-1');
    P.getOfferings.mockResolvedValueOnce({
      current: {
        availablePackages: [
          pkg('esplit_individual:monthly', 'MONTHLY', 850),
          pkg('esplit_individual:yearly', 'ANNUAL', 5600),
          pkg('esplit_group:monthly', 'MONTHLY', 1400),
          pkg('lifetime', 'LIFETIME', 9999),
        ],
      },
    });
    const plans = await m.getPlans();
    expect(plans.map(p => [p.id, p.entitlement, p.period, p.price])).toEqual([
      ['esplit_individual:monthly', 'individual', 'monthly', 'Rs 850'],
      ['esplit_individual:yearly', 'individual', 'yearly', 'Rs 5600'],
      ['esplit_group:monthly', 'group', 'monthly', 'Rs 1400'],
    ]);
    expect(plans[1].pricePerMonth).toBe('Rs 467');
    expect(m.yearlySaving(plans[0], plans[1])).toBe(45);
  });

  it('only shows a yearly saving for comparable, real prices', () => {
    const m = fresh();
    const plan = (amount: number, currencyCode = 'USD') => ({ amount, currencyCode } as never);
    expect(m.yearlySaving(plan(2.99), plan(19.99))).toBe(44);
    expect(m.yearlySaving(plan(2.99), plan(19.99, 'EUR'))).toBeNull();
    expect(m.yearlySaving(plan(1), plan(12))).toBeNull();
    expect(m.yearlySaving(undefined, plan(19.99))).toBeNull();
  });

  it('maps store errors to app errors', async () => {
    const m = fresh();
    await m.identify('user-1');
    const plan = { pkg: {} } as never;
    const cases: [unknown, string][] = [
      [{ userCancelled: true }, 'PURCHASE_CANCELLED'],
      [{ code: '20' }, 'PURCHASE_PENDING'],
      [{ code: '10' }, 'NETWORK'],
      [{ code: '2' }, 'PURCHASES_UNAVAILABLE'],
      [{ code: '99' }, 'PURCHASE_FAILED'],
    ];
    for (const [thrown, code] of cases) {
      P.purchasePackage.mockRejectedValueOnce(thrown);
      await expect(m.buy(plan)).rejects.toMatchObject({ code });
    }
  });
});
