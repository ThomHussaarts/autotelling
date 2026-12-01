/**
 * Haalt een Nederlands kenteken en/of een VIN uit ruizige OCR-tekst.
 * Pure functies, zodat ze zonder browser te testen zijn.
 */
import { SIDECODES, groepLengtes, formatKenteken } from './kenteken';
import { VIN_REGEX, controlecijferKlopt, vinCorrigeer } from './vin';

export interface OcrResultaat {
  kenteken: string | null; // compact, zonder streepjes
  vin: string | null;
  vinControlecijferOk: boolean | null;
}

// Verwarring tussen letters en cijfers die OCR vaak maakt.
const NAAR_CIJFER: Record<string, string> = { O: '0', D: '0', Q: '0', I: '1', L: '1', J: '1', Z: '2', S: '5', B: '8', G: '6', T: '7', A: '4' };
const NAAR_LETTER: Record<string, string> = { '0': 'D', '1': 'L', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '7': 'T', '4': 'A' };

interface Kandidaat { compact: string; score: number }

/** Past een reeks van 6 tekens op patroon `pat` (L/D), met correcties. Geeft [tekst, aantalCorrecties]. */
function pasOpPatroon(s: string, pat: string): [string, number] | null {
  let uit = '';
  let fouten = 0;
  for (let i = 0; i < pat.length; i++) {
    const ch = s[i];
    const wilCijfer = pat[i] === 'D';
    const isCijfer = ch >= '0' && ch <= '9';
    if (wilCijfer === isCijfer) { uit += ch; continue; }
    const vervang = wilCijfer ? NAAR_CIJFER[ch] : NAAR_LETTER[ch];
    if (!vervang) return null;
    uit += vervang;
    fouten++;
  }
  return [uit, fouten];
}

const SIDECODE_LIJST = Object.keys(SIDECODES).map(Number);

/** Kentekenkandidaten uit groepen gescheiden door streepjes (sterk signaal). */
function kandidatenMetStreepjes(tekst: string): Kandidaat[] {
  const uit: Kandidaat[] = [];
  const re = /([A-Z0-9]{1,3})\s?[-–—~·.:=]\s?([A-Z0-9]{2,3})\s?[-–—~·.:=]\s?([A-Z0-9]{1,3})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tekst))) {
    const groepen = [m[1], m[2], m[3]];
    const s = groepen.join('');
    if (s.length !== 6) { re.lastIndex = m.index + 1; continue; }
    for (const sc of SIDECODE_LIJST) {
      const lens = groepLengtes(sc);
      if (lens.some((l, i) => l !== groepen[i].length)) continue;
      const pas = pasOpPatroon(s, SIDECODES[sc].replace(/-/g, ''));
      if (pas) uit.push({ compact: pas[0], score: 100 - pas[1] * 15 });
    }
    re.lastIndex = m.index + 1;
  }
  return uit;
}

/** Kandidaten uit losse reeksen van 6 tekens zonder streepjes (zwakker signaal, geen correcties). */
function kandidatenZonderStreepjes(tekst: string): Kandidaat[] {
  const uit: Kandidaat[] = [];
  const runs = tekst.match(/[A-Z0-9]{6,8}/g) ?? [];
  for (let run of runs) {
    if (run.length > 6 && run.startsWith('NL')) run = run.slice(2);
    if (run.length !== 6) continue;
    for (const sc of SIDECODE_LIJST) {
      const pas = pasOpPatroon(run, SIDECODES[sc].replace(/-/g, ''));
      if (pas && pas[1] === 0) uit.push({ compact: pas[0], score: 50 });
    }
  }
  return uit;
}

export function zoekKenteken(ruw: string): string | null {
  const tekst = (ruw || '').toUpperCase();
  const k = [...kandidatenMetStreepjes(tekst), ...kandidatenZonderStreepjes(tekst)];
  if (!k.length) return null;
  k.sort((a, b) => b.score - a.score);
  return k[0].compact;
}

export function zoekVin(ruw: string): { vin: string; controlecijferOk: boolean } | null {
  const tekst = (ruw || '').toUpperCase();
  const kandidaten: { vin: string; score: number }[] = [];
  // Per regel spaties en ruis weghalen: een VIN wordt soms in blokjes afgedrukt.
  const regels = [tekst, ...tekst.split(/\r?\n/)];
  for (const regel of regels) {
    for (const blok of [regel.replace(/[^A-Z0-9]/g, ''), ...(regel.match(/[A-Z0-9]{17,}/g) ?? [])]) {
      const c = vinCorrigeer(blok);
      for (let i = 0; i + 17 <= c.length; i++) {
        const v = c.slice(i, i + 17);
        if (!VIN_REGEX.test(v)) continue;
        if (!/[0-9]/.test(v) || !/[A-Z]/.test(v)) continue;
        let score = 10;
        if (controlecijferKlopt(v)) score += 20;
        if (c.length === 17) score += 10; // precies één VIN, geen restruis
        if (/[0-9]{5}$/.test(v)) score += 5; // serienummer eindigt meestal op cijfers
        kandidaten.push({ vin: v, score });
      }
    }
  }
  if (!kandidaten.length) return null;
  kandidaten.sort((a, b) => b.score - a.score);
  const vin = kandidaten[0].vin;
  return { vin, controlecijferOk: controlecijferKlopt(vin) };
}

export function parseOcrTekst(tekst: string): OcrResultaat {
  const vin = zoekVin(tekst);
  // Haal de VIN weg voordat we een kenteken zoeken, anders zou een stukje VIN als kenteken kunnen tellen.
  let rest = tekst.toUpperCase();
  if (vin) rest = rest.replace(/[A-Z0-9 ]{17,}/g, ' ');
  return {
    kenteken: zoekKenteken(rest),
    vin: vin?.vin ?? null,
    vinControlecijferOk: vin?.controlecijferOk ?? null,
  };
}

export { formatKenteken };
