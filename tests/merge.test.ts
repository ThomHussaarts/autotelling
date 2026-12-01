import { describe, it, expect } from 'vitest';
import { ontdubbel, voegSamen, sorteerVestigingTijd, zoekDubbel } from '../src/lib/merge';
import type { Telling } from '../src/lib/types';

let n = 0;
function t(p: Partial<Telling>): Telling {
  n++;
  return { id: `id${n}`, vestiging: 'Breda', kenteken: '', vin: '', opmerking: '', teller: 'A', toestelId: 'X1', tijd: n * 1000, fotoNaam: null, ...p };
}

describe('samenvoegen en ontdubbelen', () => {
  it('slaat records met hetzelfde id over (zelfde export twee keer)', () => {
    const a = t({ kenteken: 'GZ123B' });
    const r = voegSamen([a], [a, t({ kenteken: 'XT12RZ' })]);
    expect(r.overgeslagen).toBe(1);
    expect(r.toegevoegd).toHaveLength(1);
  });
  it('ontdubbelt op VIN, ook met een ander kenteken', () => {
    const a = t({ vin: 'LGXCE4CB8N0012345', kenteken: 'GZ123B' });
    const b = t({ vin: 'LGXCE4CB8N0012345', toestelId: 'Y2' });
    const c = t({ kenteken: 'XT12RZ' });
    const r = ontdubbel([b, a, c]);
    expect(r.uniek).toHaveLength(2);
    expect(r.uniek).toContain(a); // de eerste op tijd blijft
    expect(r.dubbel).toEqual([a, b]);
  });
  it('ontdubbelt op kenteken als er geen VIN is', () => {
    const a = t({ kenteken: 'GZ123B' });
    const b = t({ kenteken: 'GZ123B', vestiging: 'Arnhem' });
    const r = ontdubbel([a, b]);
    expect(r.uniek).toEqual([a]);
    expect(r.dubbel).toHaveLength(2);
  });
  it('koppelt transitief: kenteken-only + VIN-only via een derde regel', () => {
    const a = t({ kenteken: 'GZ123B' });
    const b = t({ vin: 'LGXCE4CB8N0012345' });
    const c = t({ kenteken: 'GZ123B', vin: 'LGXCE4CB8N0012345' });
    expect(ontdubbel([a, b, c]).uniek).toHaveLength(1);
  });
  it('geen dubbelen = leeg tabblad', () => {
    expect(ontdubbel([t({ kenteken: 'AB12CD' }), t({ kenteken: 'AB12CE' })]).dubbel).toHaveLength(0);
  });
  it('sorteert op vestiging en daarna op tijd', () => {
    const r = sorteerVestigingTijd([t({ vestiging: 'HQ' }), t({ vestiging: 'Amsterdam', tijd: 5 }), t({ vestiging: 'Amsterdam', tijd: 1 })]);
    expect(r.map((x) => [x.vestiging, x.tijd])).toEqual([['Amsterdam', 1], ['Amsterdam', 5], ['HQ', expect.any(Number)]]);
  });
  it('dubbelcheck vindt kenteken of VIN, maar niet zichzelf', () => {
    const a = t({ kenteken: 'GZ123B' });
    expect(zoekDubbel([a], 'GZ123B', '')).toBe(a);
    expect(zoekDubbel([a], '', 'X')).toBeUndefined();
    expect(zoekDubbel([a], 'GZ123B', '', a.id)).toBeUndefined();
  });
});
