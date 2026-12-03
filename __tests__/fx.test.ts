import { convertMinor, parseRates, Rates } from '../src/domain/fx';

// 1 PKR = 0.0036 USD, 0.0032 EUR, 0.54 JPY (illustrative).
const pkr: Rates = { base: 'PKR', rates: { PKR: 1, USD: 0.0036, EUR: 0.0032, JPY: 0.54, BHD: 0.00135 }, updatedAt: 0 };

describe('convertMinor', () => {
  it('converts into the base currency in its minor units', () => {
    // $5,000.00 -> Rs 1,388,888.89
    expect(convertMinor(500000n, 'USD', pkr)).toBe(138888889n);
    // ¥540 (exponent 0) -> Rs 1,000.00
    expect(convertMinor(540n, 'JPY', pkr)).toBe(100000n);
    // 1.350 BHD (exponent 3) -> Rs 1,000.00
    expect(convertMinor(1350n, 'BHD', pkr)).toBe(100000n);
  });

  it('is the identity for the base currency and null without a rate', () => {
    expect(convertMinor(12345n, 'PKR', pkr)).toBe(12345n);
    expect(convertMinor(100n, 'GBP', pkr)).toBeNull();
  });
});

describe('parseRates', () => {
  it('accepts a success response for the requested base', () => {
    const r = parseRates({ result: 'success', base_code: 'PKR', time_last_update_unix: 1764720000, rates: { USD: 0.0036, BAD: 'x', NEG: -1 } }, 'PKR');
    expect(r).toEqual({ base: 'PKR', rates: { USD: 0.0036 }, updatedAt: 1764720000000 });
  });

  it('rejects errors and responses for another base', () => {
    expect(parseRates({ result: 'error' }, 'PKR')).toBeNull();
    expect(parseRates({ result: 'success', base_code: 'USD', time_last_update_unix: 1, rates: {} }, 'PKR')).toBeNull();
    expect(parseRates(null, 'PKR')).toBeNull();
  });
});
