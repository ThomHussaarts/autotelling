import { describe, it, expect } from 'vitest';
import { maakFotonamenUniek, maakZip, leesZip, exportBestandsnaam } from '../src/lib/zip';
import type { Telling } from '../src/lib/types';

const t = (id: string, fotoNaam: string | null, p: Partial<Telling> = {}): Telling => ({ id, vestiging: 'Breda', kenteken: 'GZ123B', vin: '', opmerking: '', teller: 'A', toestelId: 'X', tijd: 1, fotoNaam, ...p });

describe('ZIP', () => {
  it('maakt botsende fotonamen van verschillende toestellen uniek', () => {
    const r = maakFotonamenUniek([t('1', 'GZ123B.jpg'), t('2', 'GZ123B.jpg'), t('3', 'GZ123B_2.jpg'), t('4', null)]);
    expect(r.map((x) => x.fotoNaam)).toEqual(['GZ123B.jpg', 'GZ123B_2.jpg', 'GZ123B_3.jpg', null]);
  });
  it('houdt rekening met namen die al op het toestel staan', () => {
    expect(maakFotonamenUniek([t('1', 'GZ123B.jpg')], ['gz123b.jpg'])[0].fotoNaam).toBe('GZ123B_2.jpg');
  });
  it('bestandsnaam volgens afspraak', () => {
    expect(exportBestandsnaam('Den Haag', 'K7QM', 'zip', new Date(2026, 11, 31))).toBe('autotelling-den-haag-K7QM-2026-12-31.zip');
    expect(exportBestandsnaam('alle', 'K7QM', 'xlsx', new Date(2026, 0, 5))).toBe('autotelling-alle-K7QM-2026-01-05.xlsx');
  });
  it('export en import zijn elkaars omgekeerde', async () => {
    const foto = new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 3])], { type: 'image/jpeg' });
    const zipBlob = await maakZip([t('1', 'GZ123B.jpg', { geexporteerd: true, bron: 'eigen' }), t('2', null, { kenteken: '', vin: 'LGXCE4CB8N0012345' })], async (id) => (id === '1' ? foto : undefined));
    const { tellingen, fotos } = await leesZip(zipBlob);
    expect(tellingen).toHaveLength(2);
    expect(tellingen[0]).not.toHaveProperty('geexporteerd');
    expect(tellingen[1].vin).toBe('LGXCE4CB8N0012345');
    expect(fotos.get('GZ123B.jpg')?.size).toBe(5);
  });
});
