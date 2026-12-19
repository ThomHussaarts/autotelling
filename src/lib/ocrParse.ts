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
const NAAR_LETTER: Record<string, string> = { '0': 'D', '1': 'L', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '7': 'T' };
// Nederlandse kentekens bevatten nooit klinkers, C of Q. Wordt zo'n letter gelezen, dan is het
// een leesfout: vervang door de letter die erop lijkt (A: geen goede vervanger, dan afwijzen).
const ONGELDIGE_LETTER: Record<string, string | null> = { I: 'J', O: 'D', U: 'V', E: 'F', C: 'G', Q: 'D', A: null };

interface Kandidaat { compact: string; score: number }

/** Past een reeks van 6 tekens op patroon `pat` (L/D), met correcties. Geeft [tekst, aantalCorrecties]. */
function pasOpPatroon(s: string, pat: string): [string, number] | null {
  let uit = '';
  let fouten = 0;
  for (let i = 0; i < pat.length; i++) {
    const ch = s[i];
    const wilCijfer = pat[i] === 'D';
    const isCijfer = ch >= '0' && ch <= '9';
    if (wilCijfer === isCijfer) {
      if (!isCijfer && ch in ONGELDIGE_LETTER) {
        const v = ONGELDIGE_LETTER[ch];
        if (!v) return null;
        uit += v;
        fouten++;
        continue;
      }
      uit += ch;
      continue;
    }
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
      // Meer dan 3 correcties is gokken.
      if (pas && pas[1] <= 3) uit.push({ compact: pas[0], score: 100 - pas[1] * 15 });
    }
    re.lastIndex = m.index + 1;
  }
  return uit;
}

/**
 * Eén streepje gemist ("JVV-71K"): twee groepen die samen 6 tekens zijn. Het streepje dat er wél
 * staat moet op de juiste plek zitten voor de sidecode. Iets zwakker dan met twee streepjes.
 */
function kandidatenEenStreepje(tekst: string): Kandidaat[] {
  const uit: Kandidaat[] = [];
  const re = /([A-Z0-9]{1,5})[-–—~·.:=]([A-Z0-9]{1,5})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tekst))) {
    const s = m[1] + m[2];
    const sep = /[-–—~·.:=]/;
    const eind = m.index + m[0].length;
    // Hele woord: geen letters/cijfers ernaast, en ook geen tweede streepje met tekst (datum e.d.).
    const losStaand = losWoord(tekst, m.index, eind)
      && !(sep.test(tekst[eind] ?? '') && isAlnum(tekst[eind + 1]))
      && !(sep.test(tekst[m.index - 1] ?? '') && isAlnum(tekst[m.index - 2]));
    if (s.length === 6 && losStaand) {
      for (const sc of SIDECODE_LIJST) {
        const [a, b] = groepLengtes(sc);
        // Het gelezen streepje moet een van de twee streepjes van deze sidecode zijn.
        if (m[1].length !== a && m[1].length !== a + b) continue;
        const pas = pasOpPatroon(s, SIDECODES[sc].replace(/-/g, ''));
        if (pas && pas[1] <= 2) uit.push({ compact: pas[0], score: 80 - pas[1] * 15 });
      }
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
  const k = [...kandidatenMetStreepjes(tekst), ...kandidatenEenStreepje(tekst), ...kandidatenZonderStreepjes(tekst)];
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
  // Een VIN eindigt in de praktijk altijd op 4 cijfers (volgnummer); zonder die eis kan een stuk
  // rommeltekst met toevallig kloppend controlecijfer (kans 1 op 11) als VIN doorgaan.
  return /[0-9]{4}$/.test(v);
}

/** Tekens die OCR vaak met elkaar verwart. */
const VERWARRING: Record<string, string[]> = {
  '8': ['B'], B: ['8'], '5': ['S'], S: ['5'], '2': ['Z'], Z: ['2'], '6': ['G'], G: ['6'], '0': ['D'], D: ['0'],
  '4': ['A'], A: ['4'], '7': ['T', '1'], T: ['7', '1'], '1': ['T', '7'],
};

const NAAR_VIN_CIJFER: Record<string, string> = { O: '0', D: '0', Q: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6', T: '7', A: '4' };

/**
 * Herstelt verkeerd gelezen tekens met vaste regels en het controlecijfer. Alleen voor VIN's
 * waarbij het controlecijfer verplicht is (China, o.a. BYD: begint met L; Noord-Amerika: 1–5).
 *
 * 1. Positie 9 (controlecijfer) is een cijfer of X; posities 14–17 zijn altijd cijfers, bij
 *    Chinese VIN's posities 12–17.
 * 2. Klopt het controlecijfer dan nog niet: zoek de kleinste set verwisselingen van tekens die op
 *    elkaar lijken (max. 3, bijv. "TACA" ↔ "74C4") waarmee het klopt. Alleen als er op dat niveau
 *    precies één oplossing is.
 * Geeft de herstelde VIN, of null als er niets (zeker) te herstellen valt.
 */
export function herstelMetControlecijfer(vin: string): string | null {
  if (!/^[L1-5]/.test(vin) || controlecijferKlopt(vin)) return null;
  const t = vin.split('');
  const vast = new Set<number>();
  const cijferPos = vin[0] === 'L' ? [11, 12, 13, 14, 15, 16] : [13, 14, 15, 16];
  for (const i of cijferPos) {
    if (!/[0-9]/.test(t[i]) && NAAR_VIN_CIJFER[t[i]]) t[i] = NAAR_VIN_CIJFER[t[i]];
    vast.add(i);
  }
  if (!/[0-9X]/.test(t[8]) && NAAR_VIN_CIJFER[t[8]]) t[8] = NAAR_VIN_CIJFER[t[8]];
  const basis = t.join('');
  if (VIN_REGEX.test(basis) && controlecijferKlopt(basis)) return basis;
  // Posities die we nog mogen verwisselen.
  const pos: number[] = [];
  // De fabrikantcode (posities 1–3) niet verwisselen: die is vast per merk.
  for (let i = 3; i < 17; i++) if (!vast.has(i) && VERWARRING[t[i]]) pos.push(i);
  // Positie 10 is het modeljaar: nooit 0, U of Z (I, O en Q komen in een VIN sowieso niet voor).
  const geldig = (x: string) => VIN_REGEX.test(x) && controlecijferKlopt(x) && (x[8] === 'X' || /[0-9]/.test(x[8])) && /[A-HJ-NPR-TV-Y1-9]/.test(x[9]);
  for (let n = 1; n <= 3; n++) {
    const oplossingen = new Set<string>();
    const kies = (start: number, over: number, huidig: string[]) => {
      if (over === 0) {
        const x = huidig.join('');
        if (geldig(x)) oplossingen.add(x);
        return;
      }
      for (let k = start; k < pos.length; k++) {
        const i = pos[k];
        const oud = huidig[i];
        for (const alt of VERWARRING[oud]) {
          huidig[i] = alt;
          kies(k + 1, over - 1, huidig);
        }
        huidig[i] = oud;
      }
    };
    kies(0, n, [...t]);
    if (oplossingen.size === 1) return [...oplossingen][0];
    if (oplossingen.size > 1) return null; // meerdere mogelijkheden: niet gokken
  }
  return null;
}

export function zoekVin(ruw: string): { vin: string; controlecijferOk: boolean } | null {
  const kandidaten: { vin: string; score: number }[] = [];
  const voegToe = (ruweVin: string, score: number) => {
    let v = vinCorrigeer(ruweVin);
    // Eerst herstellen (bijv. een G in het volgnummer wordt 6), dan pas beoordelen.
    if (VIN_REGEX.test(v)) v = herstelMetControlecijfer(v) ?? v;
    if (!geloofwaardigeVin(v)) return;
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
        // Anders alleen een stuk eruit als het controlecijfer klopt (eventueel na herstel).
        // Vaak plakt er een teken van de QR-code of de rand aan vast ("…2042859B").
        // Alleen een stuk aan het begin of eind (rommel plakt aan één kant), nooit uit het midden;
        // herstel alleen voor het stuk aan het begin.
        const c = vinCorrigeer(w);
        const begin = c.slice(0, 17), eind = c.slice(-17);
        const vBegin = controlecijferKlopt(begin) ? begin : herstelMetControlecijfer(begin);
        if (vBegin && controlecijferKlopt(vBegin)) voegToe(vBegin, 5);
        if (eind !== begin && controlecijferKlopt(eind)) voegToe(eind, 0);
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
