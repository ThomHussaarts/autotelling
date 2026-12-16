import { describe, it, expect } from 'vitest';
import { parseOcrTekst, zoekKenteken, zoekVin } from '../src/lib/ocrParse';

describe('OCR-parsing', () => {
  it('kenteken met NL-strook en ruis', () => {
    expect(zoekKenteken('NL | GZ-123-B |')).toBe('GZ123B');
    expect(zoekKenteken('  ~ nl\nxt-12-rz  ,,')).toBe('XT12RZ');
  });
  it('kenteken met andere scheidingstekens', () => {
    expect(zoekKenteken('GZ—123—B')).toBe('GZ123B');
    expect(zoekKenteken('GZ.123.B')).toBe('GZ123B');
  });
  it('corrigeert cijfer/letter-verwarring op de juiste plek', () => {
    expect(zoekKenteken('G2-I23-8')).toBe('GZ123B'); // 2→Z, I→1, 8→B
    expect(zoekKenteken('5-TBG-O8')).toBe('5TBG08');
  });
  it('kenteken zonder streepjes, met NL ervoor', () => {
    expect(zoekKenteken('NLGZ123B')).toBe('GZ123B');
  });
  it('vindt geen kenteken in willekeurige tekst', () => {
    expect(zoekKenteken('BYD ATTO 3 COMFORT')).toBeNull();
  });
  it('VIN met O/I-fouten en spaties', () => {
    expect(zoekVin('VIN: 1M8GDM9AXKP O42788')?.vin).toBe('1M8GDM9AXKP042788');
    // 2 gelezen als Z: hersteld met het controlecijfer (Amerikaanse VIN, controlecijfer verplicht).
    expect(zoekVin('1HGCM8Z633AOO4352')).toEqual({ vin: '1HGCM82633A004352', controlecijferOk: true });
    // Europese VIN zonder verplicht controlecijfer: wel gevonden, niet aangepast, met waarschuwing.
    expect(zoekVin('WVWZZZ1KZBW123456')).toEqual({ vin: 'WVWZZZ1KZBW123456', controlecijferOk: false });
  });
  it('VIN in een regel met andere tekst', () => {
    const r = zoekVin('MADE IN CHINA\nLGXCE4CB8N0012345\nBYD AUTO');
    expect(r?.vin).toBe('LGXCE4CB8N0012345');
  });
  it('combinatie: VIN wordt niet als kenteken gelezen', () => {
    const r = parseOcrTekst('LGXCE4CB8N0012345');
    expect(r.vin).toBe('LGXCE4CB8N0012345');
    expect(r.kenteken).toBeNull();
  });
  it('combinatie: kenteken en VIN', () => {
    const r = parseOcrTekst('GZ-123-B\nVIN 1HGCM82633A004352');
    expect(r.kenteken).toBe('GZ123B');
    expect(r.vin).toBe('1HGCM82633A004352');
    expect(r.vinControlecijferOk).toBe(true);
  });
});
