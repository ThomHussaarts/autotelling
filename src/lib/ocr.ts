import type { Worker } from 'tesseract.js';
import { parseOcrTekst, zoekKenteken, zoekVin, type OcrResultaat } from './ocrParse';
import { zoekGeleplaten, otsuDrempel } from './plaatDetectie';

let workerPromise: Promise<Worker> | null = null;
let rij: Promise<unknown> = Promise.resolve();

function pad(p: string): string {
  return new URL(`${import.meta.env.BASE_URL}tesseract/${p}`, location.href).href;
}

/** Start de OCR-worker (eenmalig). Alle bestanden komen van onze eigen host, dus werkt offline. */
export function startOcr(): Promise<Worker> {
  workerPromise ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js');
    const w = await createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: pad('worker.min.js'),
      corePath: pad(''),
      langPath: pad('').replace(/\/$/, ''),
      gzip: true,
      cacheMethod: 'none', // de service worker cachet de taaldata al
      workerBlobURL: false,
    });
    await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-' });
    return w;
  })();
  workerPromise.catch(() => (workerPromise = null));
  return workerPromise;
}

interface Regel { tekst: string; x0: number; y0: number; x1: number; y1: number }

/** Eén herkenning tegelijk, zodat parameters van twee foto's niet door elkaar lopen. */
function herkenVol(beeld: HTMLCanvasElement, psm: string, regels = false): Promise<{ tekst: string; regels: Regel[] }> {
  const taak = rij.then(async () => {
    const w = await startOcr();
    await w.setParameters({ tessedit_pageseg_mode: psm as never });
    const { data } = await w.recognize(beeld, {}, { text: true, blocks: regels });
    const r: Regel[] = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      r.push({ tekst: l.text, x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1 });
    }
    return { tekst: data.text, regels: r };
  });
  rij = taak.catch(() => {});
  return taak;
}

async function herken(beeld: HTMLCanvasElement, psm: string): Promise<string> {
  return (await herkenVol(beeld, psm)).tekst;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Grijswaarden en contraststrekking voor het hele beeld (VIN-stickers, deurstijl). */
function voorbewerk(bron: HTMLCanvasElement, max = 1400): HTMLCanvasElement {
  const schaal = Math.min(1, max / Math.max(bron.width, bron.height));
  const c = canvas(Math.round(bron.width * schaal), Math.round(bron.height * schaal));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bron, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let min = 255, maxV = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < min) min = g;
    if (g > maxV) maxV = g;
  }
  const bereik = Math.max(1, maxV - min);
  for (let i = 0; i < d.length; i += 4) {
    const v = ((d[i] - min) * 255) / bereik;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function grijsWaarde(d: Uint8ClampedArray, i: number) {
  return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
}

/** Witte rand rondom: Tesseract leest tekst die tegen de rand aan ligt slecht. */
function metRand(c: HTMLCanvasElement, rand = 20): HTMLCanvasElement {
  const uit = canvas(c.width + 2 * rand, c.height + 2 * rand);
  const ctx = uit.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, uit.width, uit.height);
  ctx.drawImage(c, rand, rand);
  return uit;
}

/**
 * Maakt zwarte vlakken wit die geen letter kunnen zijn: vlakken die de rand raken (achtergrond,
 * bumper) en vlakken die te breed of te hoog zijn (de rand van de plaat, een schroefgat-schaduw).
 */
function wisRandVlakken(zw: Uint8Array, W: number, H: number) {
  const label = new Int32Array(W * H).fill(-1);
  const stapel: number[] = [];
  const pixels: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!zw[start] || label[start] !== -1) continue;
    pixels.length = 0;
    let minX = W, maxX = 0, minY = H, maxY = 0;
    label[start] = start;
    stapel.push(start);
    while (stapel.length) {
      const i = stapel.pop()!;
      pixels.push(i);
      const x = i % W, y = (i / W) | 0;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const buren = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of buren) {
        if (j < 0 || !zw[j] || label[j] !== -1) continue;
        label[j] = start;
        stapel.push(j);
      }
    }
    const raaktRand = minX === 0 || minY === 0 || maxX === W - 1 || maxY === H - 1;
    const teGroot = maxX - minX + 1 > W * 0.4 || maxY - minY + 1 > H * 0.85;
    const teKlein = pixels.length < 8;
    if (raaktRand || teGroot || teKlein) for (const i of pixels) zw[i] = 0;
  }
}

/**
 * Schatting van de helling van de letters (schuin gefotografeerde plaat): de verschuiving k
 * (x' = x + k·(y − midden)) waarbij de kolommen het scherpst zijn, d.w.z. de letters rechtop staan.
 */
export function schatHelling(zw: Uint8Array, W: number, H: number): number {
  let besteK = 0, besteScore = -1;
  const kol = new Float64Array(W + H * 2);
  for (let k = -0.5; k <= 0.5001; k += 0.05) {
    kol.fill(0);
    for (let y = 0; y < H; y++) {
      const shift = Math.round(k * (y - H / 2)) + H;
      for (let x = 0, i = y * W; x < W; x++, i++) if (zw[i]) kol[x + shift]++;
    }
    let score = 0;
    for (let i = 0; i < kol.length; i++) score += kol[i] * kol[i];
    if (score > besteScore * 1.0001) { besteScore = score; besteK = k; }
  }
  return Math.abs(besteK) < 0.04 ? 0 : besteK;
}

/** Zwart-wit masker recht zetten met helling k; geeft een nieuw masker met breedte W2. */
function rechtZetten(zw: Uint8Array, W: number, H: number, k: number) {
  const extra = Math.ceil(Math.abs(k) * H / 2) + 1;
  const W2 = W + 2 * extra;
  const uit = new Uint8Array(W2 * H);
  for (let y = 0; y < H; y++) {
    const shift = Math.round(k * (y - H / 2)) + extra;
    for (let x = 0; x < W; x++) if (zw[y * W + x]) uit[y * W2 + x + shift] = 1;
  }
  return { zw: uit, W: W2 };
}

/**
 * Maakt varianten van een uitsnede om te lezen: zwart-wit met een Otsu-drempel (past zich aan
 * het licht aan), grijs met contraststrekking, en optioneel omgekeerd (lichte tekst op donker,
 * zoals een ingeslagen VIN-plaatje). Blauw (de NL-strook) wordt wit.
 */
function varianten(c: HTMLCanvasElement, omgekeerd = false, randWeg = false): HTMLCanvasElement[] {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const n = d.length / 4;
  const grijs = new Float32Array(n);
  const blauw = new Uint8Array(n);
  const voorOtsu: number[] = [];
  let min = 255, max = 0;
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const g = grijsWaarde(d, i);
    grijs[j] = g;
    // Alleen echt verzadigd blauw (de NL-strook, ±0,51,153). Letters die de lucht weerspiegelen
    // zijn ook blauwig (±55,85,140), maar veel minder verzadigd, en mogen niet wegvallen.
    blauw[j] = d[i + 2] > 90 && (d[i + 2] - d[i]) / d[i + 2] > 0.7 && d[i + 2] > d[i + 1] + 50 ? 1 : 0;
    if (!blauw[j]) { voorOtsu.push(g); if (g < min) min = g; if (g > max) max = g; }
  }
  const drempel = voorOtsu.length ? otsuDrempel(voorOtsu) : 128;
  const bereik = Math.max(1, max - min);
  const maak = (waarde: (j: number) => number) => {
    const uit = canvas(c.width, c.height);
    const uctx = uit.getContext('2d')!;
    const ui = uctx.createImageData(c.width, c.height);
    for (let j = 0, i = 0; j < n; j++, i += 4) {
      const v = blauw[j] ? 255 : waarde(j);
      ui.data[i] = ui.data[i + 1] = ui.data[i + 2] = v;
      ui.data[i + 3] = 255;
    }
    uctx.putImageData(ui, 0, 0);
    return metRand(uit);
  };
  const zw = new Uint8Array(n);
  for (let j = 0; j < n; j++) zw[j] = !blauw[j] && grijs[j] <= drempel ? 1 : 0;
  const lijst: HTMLCanvasElement[] = [];
  if (randWeg) {
    // Plaat: eerst splitsen op "geelheid" in plaats van helderheid. Alles wat niet geel is
    // (letters, ook waar ze glimmen) wordt zwart. Op helderheid worden reliëfletters
    // met lichtval anders holle omtrekken, zeker voor een donkere auto.
    const geel = new Float32Array(n);
    for (let i = 0, j = 0; j < n; i += 4, j++) geel[j] = Math.min(d[i], d[i + 1]) - d[i + 2];
    const geelDrempel = otsuDrempel(Array.from(geel, (g) => Math.max(0, Math.min(255, g))));
    const zwGeel = new Uint8Array(n);
    for (let j = 0; j < n; j++) zwGeel[j] = !blauw[j] && geel[j] <= Math.max(25, geelDrempel * 0.6) ? 1 : 0;
    // Alleen binnen het gele vlak kijken: letters zitten soms tegen de donkere plaatrand aan
    // en zouden daarmee één groot vlak vormen dat als "geen letter" wordt weggegooid.
    const isGeelPx = (j: number) => geel[j] > Math.max(25, geelDrempel * 0.6);
    const W = c.width, H = c.height;
    let boven = -1, onder = -1;
    for (let y = 0; y < H; y++) {
      let t = 0;
      for (let x = 0; x < W; x++) if (isGeelPx(y * W + x)) t++;
      if (t > W * 0.3) { if (boven < 0) boven = y; onder = y; }
    }
    if (boven >= 0 && onder - boven > H * 0.3) {
      let links = -1, rechts = -1;
      for (let x = 0; x < W; x++) {
        let t = 0;
        for (let y = boven; y <= onder; y++) if (isGeelPx(y * W + x)) t++;
        if (t > (onder - boven + 1) * 0.2) { if (links < 0) links = x; rechts = x; }
      }
      for (const m of [zwGeel, zw]) {
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          if (y < boven || y > onder || x < links || x > rechts) m[y * W + x] = 0;
        }
      }
    }
    lijst.push(...plaatMasker(zwGeel, c.width, c.height));
    lijst.push(...plaatMasker(zw, c.width, c.height));
  } else {
    lijst.push(maak((j) => (zw[j] ? 0 : 255)));
  }
  lijst.push(maak((j) => ((grijs[j] - min) * 255) / bereik));
  if (omgekeerd) lijst.push(maak((j) => (grijs[j] <= drempel ? 255 : 0)));
  return lijst;
}

function maskerNaarCanvas(zw: Uint8Array, W: number, H: number): HTMLCanvasElement {
  const c = canvas(W, H);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let j = 0; j < zw.length; j++) {
    const v = zw[j] ? 0 : 255;
    img.data[j * 4] = img.data[j * 4 + 1] = img.data[j * 4 + 2] = v;
    img.data[j * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return metRand(c);
}

/**
 * Masker van een plaat opschonen: vlakken die geen letter kunnen zijn weg (achtergrond,
 * plaatrand), en bij schuin gefotografeerde letters eerst een rechtgezette versie.
 */
function plaatMasker(zw: Uint8Array, W: number, H: number): HTMLCanvasElement[] {
  wisRandVlakken(zw, W, H);
  const uit: HTMLCanvasElement[] = [];
  const k = schatHelling(zw, W, H);
  if (k) {
    const r = rechtZetten(zw, W, H, k);
    uit.push(maskerNaarCanvas(r.zw, r.W, H));
  }
  uit.push(maskerNaarCanvas(zw, W, H));
  return uit;
}

/**
 * Zoekt gele platen (tot 3 kandidaten), snijdt elke plaat recht uit (ook als hij scheef staat)
 * en schaalt hem naar een vaste hoogte.
 */
function plaatUitsneden(bron: HTMLCanvasElement): HTMLCanvasElement[] {
  const schaal = Math.min(1, 400 / Math.max(bron.width, bron.height));
  const klein = canvas(Math.round(bron.width * schaal), Math.round(bron.height * schaal));
  const kctx = klein.getContext('2d', { willReadFrequently: true })!;
  kctx.drawImage(bron, 0, 0, klein.width, klein.height);
  const kandidaten = zoekGeleplaten(kctx.getImageData(0, 0, klein.width, klein.height), 3);
  return kandidaten.map((k) => {
    // Marge: links zit de blauwe strook (niet geel), en wat ruimte boven en onder.
    const lengte = (k.lengte * 1.18) / schaal, hoogte = (k.hoogte * 1.35) / schaal;
    const doelH = 130;
    const s = doelH / hoogte;
    const uit = canvas(Math.round(lengte * s), doelH);
    const ctx = uit.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, uit.width, uit.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(uit.width / 2, uit.height / 2);
    ctx.rotate(-k.hoek);
    ctx.scale(s, s);
    ctx.drawImage(bron, -k.cx / schaal, -k.cy / schaal);
    return uit;
  });
}

/**
 * Leest het kenteken van de gele plaat(en). Per kandidaat een paar zwart-witversies; zodra twee
 * versies hetzelfde kenteken geven is dat het antwoord, anders het vaakst gelezen kenteken.
 */
async function leesPlaat(bron: HTMLCanvasElement): Promise<{ kenteken: string | null; ruw: string }> {
  const ruw: string[] = [];
  for (const uitsnede of plaatUitsneden(bron)) {
    const stemmen = new Map<string, number>();
    for (const v of varianten(uitsnede, false, true)) {
      const tekst = await herken(v, '7'); // PSM 7: één tekstregel
      ruw.push(tekst.trim());
      const k = zoekKenteken(tekst);
      if (!k) continue;
      const n = (stemmen.get(k) ?? 0) + 1;
      stemmen.set(k, n);
      if (n >= 2) return { kenteken: k, ruw: ruw.join(' | ') };
    }
    if (stemmen.size) {
      const [k] = [...stemmen.entries()].sort((a, b) => b[1] - a[1])[0];
      return { kenteken: k, ruw: ruw.join(' | ') };
    }
  }
  return { kenteken: null, ruw: ruw.join(' | ') };
}

export interface LeesResultaat extends OcrResultaat {
  ruw: string;
  /** De foto lijkt een formulier (veel lange woorden, geen gele plaat): niets automatisch invullen. */
  formulier?: boolean;
}

/** Een formulier of contract heeft veel lange woorden; een plaat- of VIN-foto hooguit een paar. */
export function lijktFormulier(tekst: string): boolean {
  // Hele woorden van alleen letters (een VIN of rommel met cijfers erin telt niet).
  const woorden = tekst.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 6 && /^[A-Z]+$/.test(w));
  return woorden.length >= 5;
}

/** Lijkt deze regel op (een stuk van) een VIN? Een lang woord met letters én cijfers. */
function lijktVinRegel(t: string): boolean {
  const w = t.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/);
  return w.some((x) => x.length >= 7 && /[0-9]/.test(x) && /[A-Z]/.test(x)) || t.replace(/[^A-Z0-9]/gi, '').length >= 14;
}

/**
 * Snijdt regels die op een VIN lijken uit de scherpe foto (ruim, de VIN staat soms in twee stukken
 * op de regel) en leest ze opnieuw als één regel, in een paar varianten (ook licht op donker).
 */
async function zoomOpVinRegels(bron: HTMLCanvasElement, schaal: number, regels: Regel[]): Promise<{ vin: string | null; vinControlecijferOk: boolean | null; ruw: string }> {
  const ruw: string[] = [];
  let reserve: { vin: string; ok: boolean } | null = null;
  const stemmen = new Map<string, number>();
  const lengte = (t: string) => t.replace(/[^A-Z0-9]/gi, '').length;
  // Langste regels eerst (meeste kans op de hele VIN); hooguit 4, om het snel te houden.
  const kandidaten = regels.filter((l) => lijktVinRegel(l.tekst)).sort((a, b) => lengte(b.tekst) - lengte(a.tekst)).slice(0, 4);
  for (const l of kandidaten) {
    const h = (l.y1 - l.y0) / schaal;
    const cy = (l.y0 + l.y1) / 2 / schaal;
    // Horizontaal ruim: links en rechts 1,5× de regelhoogte erbij, en wat meer als de regel kort is.
    // De regel kan een stuk van de VIN zijn (andere stuk op een eigen regel): ruim nemen.
    const breedte = Math.max((l.x1 - l.x0) / schaal + h * 6, h * 22);
    const cx = (l.x0 + l.x1) / 2 / schaal;
    const x = Math.max(0, cx - breedte / 2), y = Math.max(0, cy - h * 0.9);
    const w = Math.min(bron.width - x, breedte), hh = Math.min(bron.height - y, h * 1.8);
    if (w < 10 || hh < 5) continue;
    const s = Math.min(4, 70 / hh);
    const uit = canvas(Math.round(w * s), Math.round(hh * s));
    const ctx = uit.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bron, x, y, w, hh, 0, 0, uit.width, uit.height);
    for (const v of varianten(uit, true)) {
      const tekst = await herken(v, '7');
      ruw.push(tekst.trim());
      const r = zoekVin(tekst);
      if (r?.controlecijferOk) {
        // Stemmen: sommige verwarringen (TACA ↔ 74C4) houden het controlecijfer kloppend, dus
        // niet de eerste kloppende lezing nemen maar de vaakst gelezen.
        const n = (stemmen.get(r.vin) ?? 0) + 1;
        stemmen.set(r.vin, n);
        if (n >= 3) return { vin: r.vin, vinControlecijferOk: true, ruw: ruw.join(' | ') };
      } else if (r && !reserve) reserve = { vin: r.vin, ok: false };
    }
  }
  if (stemmen.size) {
    const [vin] = [...stemmen.entries()].sort((a, b) => b[1] - a[1])[0];
    return { vin, vinControlecijferOk: true, ruw: ruw.join(' | ') };
  }
  return { vin: reserve?.vin ?? null, vinControlecijferOk: reserve ? false : null, ruw: ruw.join(' | ') };
}

/**
 * Zoekt horizontale tekstbanden zonder OCR: rijen met veel scherpe verticale randen dicht bij
 * elkaar (letters), terwijl reflecties, glas en handen glad zijn. Geeft maximaal `max` banden
 * als Regel in coördinaten van `bron`.
 */
function zoekTekstbanden(bron: HTMLCanvasElement, max = 2): Regel[] {
  const B = 800;
  const s = Math.min(1, B / bron.width);
  const W = Math.round(bron.width * s), H = Math.round(bron.height * s);
  const c = canvas(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bron, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const g = new Float32Array(W * H);
  for (let i = 0, j = 0; j < W * H; i += 4, j++) g[j] = grijsWaarde(d, i);
  // Randkaart: sterke horizontale helderheidssprong.
  const rand = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) {
    const j = y * W + x;
    if (Math.abs(g[j + 1] - g[j - 1]) > 60) rand[j] = 1;
  }
  // Per rij: langste stuk met veel randen dicht bij elkaar (randen binnen 12 px van elkaar).
  const rijScore = new Float32Array(H), rijX0 = new Int32Array(H), rijX1 = new Int32Array(H);
  for (let y = 0; y < H; y++) {
    let beste = 0, start = -1, laatste = -100, n = 0, bx0 = 0, bx1 = 0;
    for (let x = 0; x < W; x++) {
      if (!rand[y * W + x]) continue;
      if (x - laatste > 12) { start = x; n = 0; }
      n++;
      laatste = x;
      if (n > beste && x - start > 40) { beste = n; bx0 = start; bx1 = x; }
    }
    rijScore[y] = beste; rijX0[y] = bx0; rijX1[y] = bx1;
  }
  // Gladstrijken over ~8 rijen, dan pieken zoeken.
  const glad = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    let t = 0, k = 0;
    for (let dy = -4; dy <= 4; dy++) if (y + dy >= 0 && y + dy < H) { t += rijScore[y + dy]; k++; }
    glad[y] = t / k;
  }
  const uit: Regel[] = [];
  const bezet = new Uint8Array(H);
  for (let p = 0; p < max; p++) {
    let py = -1, pv = 0;
    for (let y = 0; y < H; y++) if (!bezet[y] && glad[y] > pv) { pv = glad[y]; py = y; }
    if (py < 0 || pv < 8) break;
    // Band: rijen rond de piek boven 40% van de piekwaarde.
    let y0 = py, y1 = py;
    while (y0 > 0 && glad[y0 - 1] > pv * 0.4) y0--;
    while (y1 < H - 1 && glad[y1 + 1] > pv * 0.4) y1++;
    let x0 = W, x1 = 0;
    for (let y = y0; y <= y1; y++) if (rijScore[y] > pv * 0.4) { x0 = Math.min(x0, rijX0[y]); x1 = Math.max(x1, rijX1[y]); }
    for (let y = Math.max(0, y0 - 10); y <= Math.min(H - 1, y1 + 10); y++) bezet[y] = 1;
    if (x1 <= x0) continue;
    uit.push({ tekst: '', x0: x0 / s, y0: y0 / s, x1: x1 / s, y1: y1 / s });
  }
  return uit;
}

/**
 * Leest kenteken en VIN uit een foto. `bron` is de foto op hoge resolutie (±2800 px):
 * de plaat wordt daaruit scherp uitgesneden, en voor de VIN gebruiken we 2000 px.
 */
export async function leesTekst(bron: HTMLCanvasElement): Promise<LeesResultaat> {
  const plaat = await leesPlaat(bron);
  const grijs = voorbewerk(bron, 2000);
  // PSM 3 (automatische opmaak) leest stickers en deurstijlen het best; PSM 11 (losse tekst) als tweede poging.
  const vol = await herkenVol(grijs, '3', true);
  let volTekst = vol.tekst;
  const regels = [...vol.regels];
  let r = parseOcrTekst(volTekst);
  if (!r.vin && !(plaat.kenteken ?? r.kenteken)) {
    // Bij licht-op-donker achter glas vindt PSM 3 vaak niets; PSM 11 (losse tekst) wel stukjes.
    const vol11 = await herkenVol(grijs, '11', true);
    volTekst += '\n---\n' + vol11.tekst;
    regels.push(...vol11.regels);
    r = parseOcrTekst(volTekst);
  }
  const formulier = !plaat.kenteken && lijktFormulier(volTekst);
  // Geen (zekere) VIN en geen plaat? Zoom in op regels die op een VIN lijken en lees die opnieuw,
  // plus de tekstbanden die we zelf vinden (als de OCR de regel helemaal niet zag).
  if (!plaat.kenteken && !(r.vin && r.vinControlecijferOk) && !formulier) {
    const sch = grijs.width / bron.width;
    const banden = zoekTekstbanden(bron).map((b) => ({ tekst: 'BAND0000000000000', x0: b.x0 * sch, y0: b.y0 * sch, x1: b.x1 * sch, y1: b.y1 * sch }));
    const z = await zoomOpVinRegels(bron, sch, [...regels, ...banden]);
    if (z.vin && (z.vinControlecijferOk || !r.vin)) r = { ...r, vin: z.vin, vinControlecijferOk: z.vinControlecijferOk };
    if (z.ruw) volTekst += '\n--- ingezoomd ---\n' + z.ruw;
  }
  const ruwTekst = `Plaat: ${plaat.ruw || '(geen gele plaat gevonden)'}\n---\n${volTekst.trim()}`;
  // Formulier (bijv. contract vervangend vervoer): daar staan vaak meerdere kentekens op, en
  // de app kan niet weten welke bedoeld is. Liever niets invullen dan het verkeerde.
  if (formulier) {
    return { kenteken: null, vin: null, vinControlecijferOk: null, ruw: ruwTekst, formulier: true };
  }
  return { ...r, kenteken: plaat.kenteken ?? r.kenteken, ruw: `Plaat: ${plaat.ruw || '(geen gele plaat gevonden)'}\n---\n${volTekst.trim()}` };
}

/**
 * Leest één plek in de foto die de gebruiker heeft aangetikt (rx, ry tussen 0 en 1).
 * Snijdt een smalle en een brede band rond die plek uit op volle resolutie en probeert
 * een paar varianten, tot er een kenteken of VIN uit komt.
 */
export async function leesGebied(bron: HTMLCanvasElement, rx: number, ry: number): Promise<LeesResultaat> {
  const W = bron.width, H = bron.height;
  const ruw: string[] = [];
  let reserve: LeesResultaat | null = null; // VIN met fout controlecijfer: blijven proberen
  const banden = [
    { bw: 0.55, bh: 0.11 },
    { bw: 0.95, bh: 0.13 },
    { bw: 0.4, bh: 0.2 },
  ];
  for (const { bw, bh } of banden) {
    const w = Math.round(W * bw), h = Math.round(H * bh);
    const x = Math.round(Math.min(Math.max(0, rx * W - w / 2), W - w));
    const y = Math.round(Math.min(Math.max(0, ry * H - h / 2), H - h));
    // Schaal zo dat een tekstregel ongeveer 40–60 px hoog wordt.
    const s = Math.min(3, 160 / h);
    const uit = canvas(Math.round(w * s), Math.round(h * s));
    const ctx = uit.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bron, x, y, w, h, 0, 0, uit.width, uit.height);
    for (const v of varianten(uit, true)) {
      for (const psm of ['7', '6']) {
        const tekst = await herken(v, psm);
        ruw.push(tekst.trim());
        const r = parseOcrTekst(tekst);
        if (r.kenteken || (r.vin && r.vinControlecijferOk)) return { ...r, ruw: ruw.join(' | ') };
        if (r.vin && !reserve) reserve = { ...r, ruw: '' };
      }
    }
  }
  if (reserve) return { ...reserve, ruw: ruw.join(' | ') };
  return { kenteken: null, vin: null, vinControlecijferOk: null, ruw: ruw.join(' | ') };
}

// ?debug in de adresbalk: hulpfuncties beschikbaar in de console, om herkenning te onderzoeken.
if (typeof location !== 'undefined' && location.search.includes('debug')) {
  (window as unknown as Record<string, unknown>).__ocr = { plaatUitsneden, varianten, herken, herkenVol, leesTekst, leesGebied, zoomOpVinRegels, voorbewerk, zoekTekstbanden };
}
