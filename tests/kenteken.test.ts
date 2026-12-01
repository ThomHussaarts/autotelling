import { describe, it, expect } from 'vitest';
import { formatKenteken, kentekenCompact, sidecode, isGeldigKenteken } from '../src/lib/kenteken';

describe('kenteken', () => {
  const voorbeelden: [string, number, string][] = [
    ['ab1234', 1, 'AB-12-34'],
    ['1234ab', 2, '12-34-AB'],
    ['12ab34', 3, '12-AB-34'],
    ['ab12cd', 4, 'AB-12-CD'],
    ['abcd12', 5, 'AB-CD-12'],
    ['12abcd', 6, '12-AB-CD'],
    ['12abc3', 7, '12-ABC-3'],
    ['1abc23', 8, '1-ABC-23'],
    ['ab123c', 9, 'AB-123-C'],
    ['a123bc', 10, 'A-123-BC'],
    ['abc12d', 11, 'ABC-12-D'],
    ['a12bcd', 12, 'A-12-BCD'],
    ['1ab234', 13, '1-AB-234'],
    ['123ab4', 14, '123-AB-4'],
  ];
  it.each(voorbeelden)('%s is sidecode %i en wordt %s', (invoer, sc, verwacht) => {
    expect(sidecode(invoer)).toBe(sc);
    expect(formatKenteken(invoer)).toBe(verwacht);
  });

  it('negeert bestaande (verkeerde) streepjes en spaties', () => {
    expect(formatKenteken('G-Z1 23B')).toBe('GZ-123-B');
    expect(formatKenteken(' xt-123-r ')).toBe('XT-123-R');
  });

  it('compacte vorm zonder streepjes', () => {
    expect(kentekenCompact('gz-123-b')).toBe('GZ123B');
  });

  it('herkent ongeldige kentekens', () => {
    expect(isGeldigKenteken('ABCDEF')).toBe(false);
    expect(isGeldigKenteken('123456')).toBe(false);
    expect(isGeldigKenteken('AB12C')).toBe(false);
    expect(formatKenteken('abc')).toBe('ABC');
  });
});
