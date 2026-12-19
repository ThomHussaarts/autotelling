import { describe, it, expect } from 'vitest';
import { parseOcrTekst, zoekVin, zoekKenteken, herstelMetControlecijfer } from '../src/lib/ocrParse';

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


describe('herstel met controlecijfer', () => {
  it('herstelt één verwisseld teken in een Chinese of Amerikaanse VIN', () => {
    expect(herstelMetControlecijfer('LGXCE4CBBN0012345')).toBe('LGXCE4CB8N0012345');
    expect(herstelMetControlecijfer('1HGCM8Z633A004352')).toBe('1HGCM82633A004352');
  });
  it('laat een kloppende VIN en Europese VIN met rust', () => {
    expect(herstelMetControlecijfer('LGXCE4CB8N0012345')).toBeNull();
    expect(herstelMetControlecijfer('WVWZZZ1KZBW123456')).toBeNull();
  });
  it('zoekVin gebruikt het herstel', () => {
    expect(parseOcrTekst('VIN LGXCE4CBBN0012345').vin).toBe('LGXCE4CB8N0012345');
  });
});

describe('geen spook-kenteken uit stukken van langere woorden', () => {
  it('niet uit tekst op stickers', () => {
    expect(zoekKenteken('WARNINGAIRBAG12V4500KG')).toBeNull();
    expect(zoekKenteken('H 12V4500KG')).toBeNull();
    expect(zoekKenteken('PROD 2026-12-13 MAX')).toBeNull();
    expect(zoekKenteken('TYPE AB1234567')).toBeNull();
  });
  it('wel als los woord, ook met NL of leestekens ervoor', () => {
    expect(zoekKenteken('NLGZ-123-B')).toBe('GZ123B');
    expect(zoekKenteken('|GZ-123-B|')).toBe('GZ123B');
    expect(zoekKenteken('NL GZ123B')).toBe('GZ123B');
    expect(zoekKenteken('NLGZ123B')).toBe('GZ123B');
    expect(zoekKenteken('kenteken: 56-HNT-8.')).toBe('56HNT8');
  });
});

describe('Nederlandse kentekenletters (echte foto\'s Amsterdam)', () => {
  it('I wordt J: een kenteken heeft nooit een I', () => {
    expect(zoekKenteken('IXT-60-G')).toBe('JXT60G');
    expect(zoekKenteken('IFZ-37-J')).toBe('JFZ37J');
  });
  it('andere klinkers, C en Q', () => {
    expect(zoekKenteken('NBK-36-R')).toBe('NBK36R');
    expect(zoekKenteken('KZJ-9O-D')).toBe('KZJ90D');
    expect(zoekKenteken('NGG-4O-N')).toBe('NGG40N');
    expect(zoekKenteken('AAA-12-B')).toBeNull();
  });
});

describe('één streepje gemist', () => {
  it('JVV-71K en NBK36-R', () => {
    expect(zoekKenteken('JVV-71K')).toBe('JVV71K');
    expect(zoekKenteken('NBK36-R')).toBe('NBK36R');
    expect(zoekKenteken('N-944KD')).toBe('N944KD');
  });
  it('streepje op een onmogelijke plek telt niet', () => {
    expect(zoekKenteken('JV-V71K')).toBeNull();
  });
});

describe('VIN-herstel op echte leesfouten (telling Amsterdam)', () => {
  it('bekende beperking: 74C4 gelezen als TACA heeft óók een kloppend controlecijfer', () => {
    // T↔7 en A↔4 heffen elkaar precies op in de controlecijferberekening, dus dit is niet te zien.
    expect(parseOcrTekst('LCOCTACAXT4272167 BB')).toMatchObject({ vin: 'LC0CTACAXT4272167', vinControlecijferOk: true });
  });
  it('echte VIN met TACA blijft staan', () => {
    expect(parseOcrTekst('LC0CTACA7T4265659').vin).toBe('LC0CTACA7T4265659');
  });
  it('serienummer altijd cijfers, controlecijfer een cijfer', () => {
    expect(parseOcrTekst('LGXCEACBAV00G5124').vin).toBe('LGXCE4CB4V0065124');
  });
  it('modeljaar T gelezen als 1', () => {
    expect(parseOcrTekst('LGXC74C4810271829').vin).toBe('LGXC74C48T0271829');
  });
});

import { lijktFormulier } from '../src/lib/ocr';
describe('formulier herkennen (echte foto\'s Amsterdam)', () => {
  it('contract vervangend vervoer is een formulier', () => {
    expect(lijktFormulier('OVEREENKOMSTVERVA\nGEGEVENSHUURDER\nE\n100004061\n2132MSHOOFDDORP\nGXS-43-H\nENDVERV\nBYDATTO3C\nGEGEVENSVERVANGENDVERVOER\nK IVV-T2K\nTARIEVENVERVANGENDVERVOER')).toBe(true);
  });
  it('VIN-foto met rommel is geen formulier', () => {
    expect(lijktFormulier('O\nLV\nCB7V2042859\n75\nLL\nLGXCAACBTV2042859EY | LOYCRICBIV2042859BEE | LGXCEACB7V2042859B')).toBe(false);
    expect(lijktFormulier('NJK-57-R\nSLDLOUWMAN\nBYD')).toBe(false);
  });
});
