import type { Instellingen } from './types';

const SLEUTEL = 'autotelling-instellingen';
const ALFABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // zonder 0/O, 1/I

export function nieuwToestelId(): string {
  const r = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(r, (b) => ALFABET[b % ALFABET.length]).join('');
}

export function laadInstellingen(): Instellingen | null {
  try {
    const s = JSON.parse(localStorage.getItem(SLEUTEL) || 'null');
    return s && s.teller && s.vestiging && s.toestelId ? { fotoBibliotheek: false, ...s } : null;
  } catch {
    return null;
  }
}

export function bewaarInstellingen(i: Instellingen): void {
  localStorage.setItem(SLEUTEL, JSON.stringify(i));
}

/** Toestel-ID blijft hetzelfde, ook als instellingen opnieuw worden ingevuld. */
export function bestaandToestelId(): string {
  try {
    const s = JSON.parse(localStorage.getItem(SLEUTEL) || 'null');
    if (s?.toestelId) return s.toestelId;
  } catch { /* nieuw */ }
  return nieuwToestelId();
}
