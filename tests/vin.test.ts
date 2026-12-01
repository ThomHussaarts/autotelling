import { describe, it, expect } from 'vitest';
import { berekenControlecijfer, controlecijferKlopt, vinCorrigeer, vinStatus, vinUitBarcode, isGeldigVinFormaat } from '../src/lib/vin';

describe('VIN', () => {
  it('berekent het controlecijfer (bekend voorbeeld met X)', () => {
    expect(berekenControlecijfer('1M8GDM9AXKP042788')).toBe('X');
    expect(controlecijferKlopt('1M8GDM9AXKP042788')).toBe(true);
  });
  it('controlecijfer met cijfer', () => {
    expect(controlecijferKlopt('11111111111111111')).toBe(true);
    expect(controlecijferKlopt('1HGCM82633A004352')).toBe(true);
    expect(controlecijferKlopt('1HGCM82623A004352')).toBe(false);
  });
  it('formaat: 17 tekens zonder I, O, Q', () => {
    expect(isGeldigVinFormaat('LGXCE4CB8N0012345')).toBe(true);
    expect(isGeldigVinFormaat('LGXCE4CB8N001234')).toBe(false);
    expect(isGeldigVinFormaat('LGXCE4CB8NO012345')).toBe(false);
  });
  it('corrigeert O→0, Q→0, I→1', () => {
    expect(vinCorrigeer('lgxce4cb8nO0I2Q45')).toBe('LGXCE4CB8N0012045');
  });
  it('status meldt verboden tekens en lengte', () => {
    const s = vinStatus('LGXCE4CB8NO01234I');
    expect(s.lengte).toBe(17);
    expect(s.verbodenTekens.sort()).toEqual(['I', 'O']);
    expect(s.formaatGeldig).toBe(false);
    expect(s.controlecijferOk).toBeNull();
  });
  it('Europese VIN zonder geldig controlecijfer is wel een geldig formaat', () => {
    const s = vinStatus('WVWZZZ1KZAW000001');
    expect(s.formaatGeldig).toBe(true);
    expect(typeof s.controlecijferOk).toBe('boolean');
  });
  it('barcode: haalt de import-I aan het begin weg', () => {
    expect(vinUitBarcode('I1M8GDM9AXKP042788')).toBe('1M8GDM9AXKP042788');
    expect(vinUitBarcode('1M8GDM9AXKP042788')).toBe('1M8GDM9AXKP042788');
    expect(vinUitBarcode('HELLO')).toBeNull();
  });
});
