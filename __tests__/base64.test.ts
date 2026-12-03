/// <reference types="node" />
import { base64ToBytes } from '../src/data/api';

jest.mock('../src/data/supabase', () => ({ supabase: () => ({}) }));
jest.mock('../src/state/ids', () => ({ uuid: () => 'x' }));

describe('base64ToBytes', () => {
  it('matches Node for every padding length and binary data', () => {
    const samples = [Buffer.from(''), Buffer.from('a'), Buffer.from('ab'), Buffer.from('abc'), Buffer.from([0, 255, 128, 7, 63, 64, 200])];
    const big = Buffer.alloc(5000);
    for (let i = 0; i < big.length; i++) {
      big[i] = (i * 7919) % 256;
    }
    for (const b of [...samples, big]) {
      expect(Buffer.from(base64ToBytes(b.toString('base64')))).toEqual(b);
    }
    // Line breaks (some encoders wrap) are ignored.
    expect(Buffer.from(base64ToBytes('YWJj\nZGVm'))).toEqual(Buffer.from('abcdef'));
  });
});
