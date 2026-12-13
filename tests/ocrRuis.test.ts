import { describe, it, expect } from 'vitest';
import { parseOcrTekst, zoekVin } from '../src/lib/ocrParse';

// Typische OCR-uitvoer van een foto van de achterkant of voorkant van een auto:
// kenteken, merk/model, dealerbord, losse ruis. Daar mag nooit een VIN uit komen.
const kentekenFotos = [
  'GZ-123-B\n---\nBYD\nATTO 3\nGZ-123-B\nLOUWMAN\n',
  'NL\nZK-509-N\n---\nSEAL U DM-I\nZK509N\nBYD AUTO\nWWW LOUWMAN NL\n',
  'X-999-TT\n---\nNX-99977\nBYD HAN\nEV\n4WD\n',
  'ATTO3COMFORT2026\nGZ123BBYD\nDOLPHIN AUTO 2024 NL\n',
  'H8 KL 2T 9X PQ 77 RS\nLOUWMAN BYD AMSTERDAM 020 1234567\n',
  'TH-871-K\n---\nA7H-871K\nBYDSEAL5GT2025ELECTRIC\n',
];

describe('geen spook-VIN uit kentekenfoto’s', () => {
  it.each(kentekenFotos)('geen VIN in %j', (tekst) => {
    expect(parseOcrTekst(tekst).vin).toBeNull();
  });
  it('kenteken wordt in die foto’s nog wel gevonden', () => {
    expect(parseOcrTekst(kentekenFotos[0]).kenteken).toBe('GZ123B');
    expect(parseOcrTekst(kentekenFotos[1]).kenteken).toBe('ZK509N');
  });
  it('plakt geen tekst van verschillende regels aan elkaar', () => {
    expect(zoekVin('LGXCE4CB8\nN0012345')).toBeNull();
  });
});

describe('echte VIN’s worden nog steeds gevonden', () => {
  it.each([
    ['LGXCE4CB8N0012345', 'LGXCE4CB8N0012345'],
    ['VIN: LGXCE4CB8N0012345', 'LGXCE4CB8N0012345'],
    ['VINLGXCE4CB8N0012345', 'LGXCE4CB8N0012345'],
    ['LGXCE4 CB8N 0012345', 'LGXCE4CB8N0012345'],
    ['LGXCE4CB8NOO12345', 'LGXCE4CB8N0012345'], // O → 0
    ['BYD AUTO INDUSTRY CO LTD\nLGXCE4CB8N0012345\nMAX 2150 KG', 'LGXCE4CB8N0012345'],
    ['VEHICLE IDENTIFICATION NUMBER\n1HGCM82633A004352', '1HGCM82633A004352'],
  ])('%j → %s', (tekst, vin) => {
    expect(zoekVin(tekst)?.vin).toBe(vin);
  });
});
