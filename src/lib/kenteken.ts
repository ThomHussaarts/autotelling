/**
 * Nederlandse kentekens: herkennen, normaliseren en opmaken volgens de sidecodes.
 * L = letter, D = cijfer. Elk patroon is uniek, dus de sidecode volgt uit de volgorde.
 */
export const SIDECODES: Record<number, string> = {
  1: 'LL-DD-DD',
  2: 'DD-DD-LL',
  3: 'DD-LL-DD',
  4: 'LL-DD-LL',
  5: 'LL-LL-DD',
  6: 'DD-LL-LL',
  7: 'DD-LLL-D',
  8: 'D-LLL-DD',
  9: 'LL-DDD-L',
  10: 'L-DDD-LL',
  11: 'LLL-DD-L',
  12: 'L-DD-LLL',
  13: 'D-LL-DDD',
  14: 'DDD-LL-D',
};

const PATROON_NAAR_SIDECODE = new Map<string, number>(
  Object.entries(SIDECODES).map(([k, v]) => [v.replace(/-/g, ''), Number(k)]),
);

/** Alleen hoofdletters en cijfers, zonder streepjes of spaties. */
export function kentekenCompact(invoer: string): string {
  return (invoer || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function patroon(compact: string): string {
  return compact.replace(/[A-Z]/g, 'L').replace(/[0-9]/g, 'D');
}

/** Sidecode (1–14) van een kenteken, of null als het niet past. */
export function sidecode(invoer: string): number | null {
  const c = kentekenCompact(invoer);
  if (c.length !== 6) return null;
  return PATROON_NAAR_SIDECODE.get(patroon(c)) ?? null;
}

export function isGeldigKenteken(invoer: string): boolean {
  return sidecode(invoer) !== null;
}

/**
 * Zet streepjes volgens de sidecode: "gz123b" -> "GZ-123-B".
 * Past het niet in een sidecode, dan komt de compacte vorm terug (in hoofdletters).
 */
export function formatKenteken(invoer: string): string {
  const c = kentekenCompact(invoer);
  const sc = sidecode(c);
  if (sc === null) return c;
  const groepen = SIDECODES[sc].split('-').map((g) => g.length);
  const delen: string[] = [];
  let i = 0;
  for (const len of groepen) {
    delen.push(c.slice(i, i + len));
    i += len;
  }
  return delen.join('-');
}

/** Lengte van de groepen voor een sidecode, bijv. 7 -> [2,3,1]. */
export function groepLengtes(sc: number): number[] {
  return SIDECODES[sc].split('-').map((g) => g.length);
}
