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

const isAlnum = (c: string | undefined) => !!c && /[A-Z0-9]/.test(c);

/**
 * Staat de vondst [start, eind) los, als eigen woord? Een stuk uit een langer woord
 * ("WARNINGAIRBAG12V4500KG", "2026-12-13") is geen kenteken. "NL" ervoor mag wel
 * (de blauwe strook wordt soms meegelezen). Geen lookbehind: iOS 16.0–16.3 kent die niet.
 */
function losWoord(tekst: string, start: number, eind: number): boolean {
  if (isAlnum(tekst[eind])) return false;
  if (!isAlnum(tekst[start - 1])) return true;
  return tekst.slice(start - 2, start) === 'NL' && !isAlnum(tekst[start - 3]);
}

/** Kentekenkandidaten uit groepen gescheiden door streepjes (sterk signaal). */
function kandidatenMetStreepjes(tekst: string): Kandidaat[] {
  const uit: Kandidaat[] = [];
  const re = /([A-Z0-9]{1,3})\s?[-–—~·.:=]\s?([A-Z0-9]{2,3})\s?[-–—~·.:=]\s?([A-Z0-9]{1,3})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tekst))) {
    const groepen = [m[1], m[2], m[3]];
    const s = groepen.join('');
    if (s.length !== 6 || !losWoord(tekst, m.index, m.index + m[0].length)) { re.lastIndex = m.index + 1; continue; }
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
  // Hele woorden, geen stukken uit langere woorden.
  const runs = tekst.match(/[A-Z0-9]+/g) ?? [];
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

/**
 * Is dit een geloofwaardige VIN? Formaat (17 tekens, geen I/O/Q), letters én cijfers, en
 * óf een kloppend controlecijfer óf een serienummer dat op cijfers eindigt (posities 14–17).
 * Zonder die eis zou willekeurige tekst op een auto (merk, model, kenteken) als VIN tellen.
 */
function geloofwaardigeVin(v: string): boolean {
  if (!VIN_REGEX.test(v)) return false;
  if ((v.match(/[0-9]/g) ?? []).length < 3 || (v.match(/[A-Z]/g) ?? []).length < 2) return false;
  return controlecijferKlopt(v) || /[0-9]{4}$/.test(v);
}

/** Tekens die OCR vaak met elkaar verwart. */
const VERWARRING: Record<string, string> = { '8': 'B', B: '8', '5': 'S', S: '5', '2': 'Z', Z: '2', '6': 'G', G: '6', '0': 'D', D: '0', '4': 'A', A: '4', '7': 'T', T: '7' };

/**
 * Herstelt één verkeerd gelezen teken met behulp van het controlecijfer. Alleen voor VIN's
 * waarbij het controlecijfer verplicht is (China, o.a. BYD: begint met L; Noord-Amerika: 1–5),
 * en alleen als precies één verwisseling klopt. Anders null.
 */
export function herstelMetControlecijfer(vin: string): string | null {
  if (!/^[L1-5]/.test(vin) || controlecijferKlopt(vin)) return null;
  const goed: string[] = [];
  for (let i = 0; i < 17; i++) {
    const alt = VERWARRING[vin[i]];
    if (!alt) continue;
    const v = vin.slice(0, i) + alt + vin.slice(i + 1);
    if (VIN_REGEX.test(v) && controlecijferKlopt(v)) goed.push(v);
  }
  return goed.length === 1 ? goed[0] : null;
}

export function zoekVin(ruw: string): { vin: string; controlecijferOk: boolean } | null {
  const kandidaten: { vin: string; score: number }[] = [];
  const voegToe = (ruweVin: string, score: number) => {
    let v = vinCorrigeer(ruweVin);
    if (!geloofwaardigeVin(v)) return;
    v = herstelMetControlecijfer(v) ?? v;
    if (controlecijferKlopt(v)) score += 20;
    if (/[0-9]{5}$/.test(v)) score += 5;
    kandidaten.push({ vin: v, score });
  };
  // Per regel: nooit tekst van verschillende regels aan elkaar plakken.
  for (const regel of (ruw || '').toUpperCase().split(/\r?\n/)) {
    const woorden = regel.split(/[^A-Z0-9]+/).filter(Boolean);
    for (let i = 0; i < woorden.length; i++) {
      const w = woorden[i];
      // 1. Eén woord van precies 17 tekens: sterkste signaal.
      if (w.length === 17) { voegToe(w, 20); continue; }
      // 2. Eén langer woord: OCR plakt "VIN" of "NO" er soms aan vast.
      if (w.length > 17) {
        const zonderVoorvoegsel = w.replace(/^(VINNO|VINNR|VIN|NO|NR)/, '');
        if (zonderVoorvoegsel.length === 17) { voegToe(zonderVoorvoegsel, 15); continue; }
        // Anders alleen een stuk eruit als het controlecijfer klopt.
        const c = vinCorrigeer(w);
        for (let k = 0; k + 17 <= c.length; k++) {
          const v = c.slice(k, k + 17);
          if (controlecijferKlopt(v)) voegToe(v, 0);
        }
        continue;
      }
      // 3. Een VIN in blokjes (bijv. "LGXCE4 CB8N 0012345"): opeenvolgende woorden die samen precies 17 zijn.
      let samen = w;
      for (let j = i + 1; j < woorden.length && samen.length < 17; j++) {
        samen += woorden[j];
        if (samen.length === 17) voegToe(samen, 10);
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
  if (vin) rest = rest.replace(/[A-Z0-9][A-Z0-9 ]{15,}[A-Z0-9]/g, (m) => (m.replace(/ /g, '').length >= 17 ? ' ' : m));
  return {
    kenteken: zoekKenteken(rest),
    vin: vin?.vin ?? null,
    vinControlecijferOk: vin?.controlecijferOk ?? null,
  };
}

export { formatKenteken };
