/** Chassisnummer (VIN) volgens ISO 3779: 17 tekens, zonder I, O en Q. */
export const VIN_REGEX = /^[A-HJ-NPR-Z0-9]{17}$/;

const TRANSLITERATIE: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const GEWICHTEN = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** Hoofdletters, alleen letters en cijfers. Verandert geen tekens. */
export function vinSchoon(invoer: string): string {
  return (invoer || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Corrigeert typische OCR- en typfouten: O→0, Q→0, I→1. */
export function vinCorrigeer(invoer: string): string {
  return vinSchoon(invoer).replace(/[OQ]/g, '0').replace(/I/g, '1');
}

export function isGeldigVinFormaat(vin: string): boolean {
  return VIN_REGEX.test(vin);
}

/** Berekend controlecijfer ('0'–'9' of 'X'), of null bij een ongeldig formaat. */
export function berekenControlecijfer(vin: string): string | null {
  if (!isGeldigVinFormaat(vin)) return null;
  let som = 0;
  for (let i = 0; i < 17; i++) {
    const ch = vin[i];
    const waarde = /[0-9]/.test(ch) ? Number(ch) : TRANSLITERATIE[ch];
    som += waarde * GEWICHTEN[i];
  }
  const rest = som % 11;
  return rest === 10 ? 'X' : String(rest);
}

/** True als positie 9 klopt met het berekende controlecijfer. */
export function controlecijferKlopt(vin: string): boolean {
  const c = berekenControlecijfer(vin);
  return c !== null && vin[8] === c;
}

export interface VinStatus {
  lengte: number;
  verbodenTekens: string[]; // I, O, Q die erin staan
  formaatGeldig: boolean;
  controlecijferOk: boolean | null; // null als het formaat niet geldig is
}

export function vinStatus(invoer: string): VinStatus {
  const s = vinSchoon(invoer);
  const verboden = Array.from(new Set(s.match(/[IOQ]/g) ?? []));
  const formaatGeldig = isGeldigVinFormaat(s);
  return {
    lengte: s.length,
    verbodenTekens: verboden,
    formaatGeldig,
    controlecijferOk: formaatGeldig ? controlecijferKlopt(s) : null,
  };
}

/**
 * Normaliseert de tekst van een barcode naar een VIN. Code 39 op Amerikaanse
 * stickers begint soms met een 'I' (import), waardoor er 18 tekens zijn.
 */
export function vinUitBarcode(tekst: string): string | null {
  let s = vinSchoon(tekst);
  if (s.length === 18 && s.startsWith('I')) s = s.slice(1);
  if (s.length !== 17) {
    // Een langere barcode-inhoud (bijv. DataMatrix met extra velden): zoek een VIN erin.
    const m = s.match(/[A-HJ-NPR-Z0-9]{17}/g);
    if (!m) return null;
    return m.find(controlecijferKlopt) ?? m[0];
  }
  const c = vinCorrigeer(s);
  return isGeldigVinFormaat(c) ? c : null;
}
