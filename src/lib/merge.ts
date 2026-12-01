import type { Telling } from './types';
import { VESTIGINGEN } from './types';

/**
 * Voegt geïmporteerde tellingen toe aan bestaande. Een record met hetzelfde id
 * (dezelfde export twee keer ingelezen) wordt overgeslagen; echte dubbele tellingen
 * van dezelfde auto blijven staan en komen later in "Dubbel geteld".
 */
export function voegSamen(bestaand: Telling[], nieuw: Telling[]): { toegevoegd: Telling[]; overgeslagen: number } {
  const ids = new Set(bestaand.map((t) => t.id));
  const toegevoegd: Telling[] = [];
  let overgeslagen = 0;
  for (const t of nieuw) {
    if (ids.has(t.id)) { overgeslagen++; continue; }
    ids.add(t.id);
    toegevoegd.push(t);
  }
  return { toegevoegd, overgeslagen };
}

/**
 * Groepeert tellingen die over dezelfde auto gaan: dezelfde VIN, of anders hetzelfde kenteken.
 * Twee regels horen bij elkaar als ze een (niet-lege) VIN of een kenteken delen (transitief).
 */
export function groepeerPerAuto(tellingen: Telling[]): Telling[][] {
  const ouder = tellingen.map((_, i) => i);
  const vind = (i: number): number => (ouder[i] === i ? i : (ouder[i] = vind(ouder[i])));
  const verbind = (a: number, b: number) => { ouder[vind(a)] = vind(b); };
  const perVin = new Map<string, number>();
  const perKenteken = new Map<string, number>();
  tellingen.forEach((t, i) => {
    if (t.vin) {
      const j = perVin.get(t.vin);
      if (j === undefined) perVin.set(t.vin, i); else verbind(i, j);
    }
    if (t.kenteken) {
      const j = perKenteken.get(t.kenteken);
      if (j === undefined) perKenteken.set(t.kenteken, i); else verbind(i, j);
    }
  });
  const groepen = new Map<number, Telling[]>();
  tellingen.forEach((t, i) => {
    const r = vind(i);
    if (!groepen.has(r)) groepen.set(r, []);
    groepen.get(r)!.push(t);
  });
  return [...groepen.values()];
}

export interface Ontdubbeld {
  /** Eén regel per auto: de eerste telling (op tijd). */
  uniek: Telling[];
  /** Alle regels van auto's die vaker dan één keer geteld zijn. */
  dubbel: Telling[];
}

export function ontdubbel(tellingen: Telling[]): Ontdubbeld {
  const uniek: Telling[] = [];
  const dubbel: Telling[] = [];
  for (const g of groepeerPerAuto(tellingen)) {
    const opTijd = [...g].sort((a, b) => a.tijd - b.tijd);
    uniek.push(opTijd[0]);
    if (g.length > 1) dubbel.push(...opTijd);
  }
  return { uniek, dubbel };
}

/** Sorteert op vestiging (volgorde van de vestigingenlijst) en daarna op tijd. */
export function sorteerVestigingTijd(t: Telling[]): Telling[] {
  const volgorde = (v: string) => {
    const i = (VESTIGINGEN as readonly string[]).indexOf(v);
    return i === -1 ? 999 : i;
  };
  return [...t].sort((a, b) => volgorde(a.vestiging) - volgorde(b.vestiging) || a.vestiging.localeCompare(b.vestiging) || a.tijd - b.tijd);
}

/** Zoekt een eerdere telling met hetzelfde kenteken of dezelfde VIN (voor de dubbelcheck). */
export function zoekDubbel(tellingen: Telling[], kenteken: string, vin: string, negeerId?: string): Telling | undefined {
  return tellingen.find((t) => t.id !== negeerId && ((kenteken && t.kenteken === kenteken) || (vin && t.vin === vin)));
}
