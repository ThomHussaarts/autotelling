import { describe, it, expect } from 'vitest';
import { fotoBasis, uniekeFotonaam } from '../src/lib/fotonaam';

describe('fotonaam', () => {
  it('kenteken zonder streepjes heeft voorrang op VIN', () => {
    expect(fotoBasis('GZ-123-B', 'LGXCE4CB8N0012345')).toBe('GZ123B');
    expect(fotoBasis('', 'lgxce4cb8n0012345')).toBe('LGXCE4CB8N0012345');
    expect(fotoBasis('', '')).toBe('ONBEKEND');
  });
  it('nummert dubbele namen _2, _3', () => {
    expect(uniekeFotonaam('GZ123B', [])).toBe('GZ123B.jpg');
    expect(uniekeFotonaam('GZ123B', ['GZ123B.jpg'])).toBe('GZ123B_2.jpg');
    expect(uniekeFotonaam('GZ123B', ['GZ123B.jpg', 'gz123b_2.jpg'])).toBe('GZ123B_3.jpg');
    expect(uniekeFotonaam('GZ123B', ['GZ123B_2.jpg'])).toBe('GZ123B.jpg');
  });
});
