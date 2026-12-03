/// <reference types="node" />
import { createHash } from 'crypto';
import { contactEntries, normalizePhone, sha256Hex, validCountryCode } from '../src/domain/phone';
import { COUNTRIES, countryForDial, flag } from '../src/domain/countries';

describe('phone numbers', () => {
  it('normalizes local and international numbers to E.164', () => {
    expect(normalizePhone('0300 1234567', '+92')).toBe('+923001234567');
    expect(normalizePhone('300-123-4567', '+92')).toBe('+923001234567');
    expect(normalizePhone('+92 300 1234567', '+1')).toBe('+923001234567');
    expect(normalizePhone('0044 20 7946 0958', '+92')).toBe('+442079460958');
    expect(normalizePhone('(415) 555-0132', '+1')).toBe('+14155550132');
  });
  it('rejects things that are not phone numbers', () => {
    expect(normalizePhone('', '+92')).toBeNull();
    expect(normalizePhone('12', '+92')).toBeNull();
    expect(normalizePhone('0300 1234567', '')).toBeNull();
    expect(normalizePhone('+0123456789', '+92')).toBeNull();
    expect(normalizePhone('+1234567890123456', '+92')).toBeNull();
  });
  it('checks calling codes', () => {
    expect(validCountryCode('+92')).toBe(true);
    expect(validCountryCode('+1')).toBe(true);
    expect(validCountryCode('92')).toBe(false);
    expect(validCountryCode('+012')).toBe(false);
  });
  it('hashes exactly like Postgres sha256()', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    for (const s of ['+923001234567', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'ünïcødé ₹']) {
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
  it('builds one entry per number, skipping own and invalid numbers', () => {
    const list = contactEntries(
      [
        { name: 'Zain', numbers: ['0300 1111111', '+92 300 1111111'] },
        { name: 'Ali', numbers: ['0321 2222222', '12'] },
        { name: 'Me', numbers: ['0300 9999999'] },
        { name: '  ', numbers: ['+44 20 7946 0958'] },
      ],
      '+92',
      '+923009999999',
    );
    expect(list.map(e => [e.name, e.e164])).toEqual([
      ['+44 20 7946 0958', '+442079460958'],
      ['Ali', '+923212222222'],
      ['Zain', '+923001111111'],
    ]);
    expect(list[1].hash).toBe(sha256Hex('+923212222222'));
  });
});


describe('countries', () => {
  it('has unique ISO codes and valid calling codes', () => {
    expect(new Set(COUNTRIES.map(c => c.iso)).size).toBe(COUNTRIES.length);
    for (const c of COUNTRIES) {
      expect(c.iso).toMatch(/^[A-Z]{2}$/);
      expect(c.name.length).toBeGreaterThan(1);
      expect(validCountryCode(c.dial)).toBe(true);
    }
  });

  it('resolves saved codes and flags', () => {
    expect(countryForDial('+92')?.name).toBe('Pakistan');
    expect(countryForDial('+91')?.name).toBe('India');
    expect(countryForDial('+1')?.iso).toBe('US');
    expect(countryForDial('+44')?.iso).toBe('GB');
    expect(flag('PK')).toBe('🇵🇰');
  });
});
