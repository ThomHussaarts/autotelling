import { kentekenCompact } from './kenteken';
import { vinSchoon } from './vin';

/** Basisnaam van een foto: kenteken zonder streepjes, anders de VIN. */
export function fotoBasis(kenteken: string, vin: string): string {
  const k = kentekenCompact(kenteken);
  if (k) return k;
  const v = vinSchoon(vin);
  if (v) return v;
  return 'ONBEKEND';
}

/**
 * Unieke bestandsnaam: AB123C.jpg, en bij een bestaande naam AB123C_2.jpg, AB123C_3.jpg, …
 * `bestaand` bevat de bestandsnamen die al in gebruik zijn (hoofdletterongevoelig).
 */
export function uniekeFotonaam(basis: string, bestaand: Iterable<string>): string {
  const set = new Set(Array.from(bestaand, (n) => n.toUpperCase()));
  const eerste = `${basis}.jpg`;
  if (!set.has(eerste.toUpperCase())) return eerste;
  for (let i = 2; ; i++) {
    const naam = `${basis}_${i}.jpg`;
    if (!set.has(naam.toUpperCase())) return naam;
  }
}
