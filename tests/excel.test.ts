import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { maakExcel, excelSerie } from '../src/lib/excel';
import type { Telling } from '../src/lib/types';

const basis: Omit<Telling, 'id'> = { vestiging: 'Breda', kenteken: '', vin: '', opmerking: '', teller: 'Thom', toestelId: 'AB12', tijd: new Date(2026, 11, 31, 14, 30).getTime(), fotoNaam: null };

describe('Excel-export', () => {
  it('maakt de juiste tabbladen, tekstcellen, datums en hyperlinks', async () => {
    const rijen: Telling[] = [
      { ...basis, id: '1', kenteken: 'GZ123B', vin: '00012345678901234', fotoNaam: 'GZ123B.jpg' },
      { ...basis, id: '2', vestiging: 'Amsterdam', vin: 'LGXCE4CB8N0012345', fotoNaam: 'LGXCE4CB8N0012345.jpg' },
      { ...basis, id: '3', vestiging: 'Arnhem', kenteken: 'GZ123B' },
    ];
    const { data, uniek, dubbel } = await maakExcel(rijen);
    expect(uniek).toBe(2);
    expect(dubbel).toBe(2);
    const wb = XLSX.read(data, { type: 'array', cellFormula: true });
    expect(wb.SheetNames).toEqual(['Telling', 'Per vestiging', 'Dubbel geteld']);
    const ws = wb.Sheets.Telling;
    expect(ws.A1.v).toBe('Nr');
    expect(ws.J1.v).toBe('Foto');
    expect(ws.B2.v).toBe('Amsterdam'); // gesorteerd op vestiging
    expect(ws.C3.v).toBe('GZ-123-B');
    expect(ws.D3.t).toBe('s');
    expect(ws.D3.v).toBe('00012345678901234'); // voorloopnullen blijven
    expect(ws.H3.t).toBe('n');
    expect(ws.H3.v).toBe(Math.floor(excelSerie(basis.tijd)));
    expect(ws.J3.l.Target).toBe('fotos/GZ123B.jpg');
    expect(ws['!autofilter']).toBeTruthy();
    const pv = wb.Sheets['Per vestiging'];
    expect(pv.B9.f).toBe('SUM(B2:B8)');
    expect(pv.B9.v).toBe(2);
    // vastgezette bovenste rij
    const zip = await JSZip.loadAsync(data);
    expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('state="frozen"');
  });
  it('geen tabblad Dubbel geteld zonder dubbelen', async () => {
    const { data } = await maakExcel([{ ...basis, id: '1', kenteken: 'AB12CD' }]);
    expect(XLSX.read(data, { type: 'array' }).SheetNames).toEqual(['Telling', 'Per vestiging']);
  });
  it('excelSerie: 31-12-2026 14:30 lokaal', () => {
    const s = excelSerie(new Date(2026, 11, 31, 14, 30).getTime());
    expect(Math.floor(s)).toBe(46387);
    expect(Math.round((s % 1) * 1440)).toBe(14 * 60 + 30);
  });
});
