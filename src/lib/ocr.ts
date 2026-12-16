import type { Worker } from 'tesseract.js';
import { parseOcrTekst, zoekKenteken, type OcrResultaat } from './ocrParse';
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

/** Eén herkenning tegelijk, zodat parameters van twee foto's niet door elkaar lopen. */
function herken(beeld: HTMLCanvasElement, psm: string): Promise<string> {
  const taak = rij.then(async () => {
    const w = await startOcr();
    await w.setParameters({ tessedit_pageseg_mode: psm as never });
    const { data } = await w.recognize(beeld);
    return data.text;
  });
  rij = taak.catch(() => {});
  return taak;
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
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = ((d[i] - min) * 255) / bereik;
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
    blauw[j] = d[i + 2] > d[i] + 40 && d[i + 2] > d[i + 1] + 20 ? 1 : 0;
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
  // Bij een plaat: donkere vlakken die de rand raken (achtergrond, bumper, plaatrand) wit maken.
  // Letters op de plaat raken de rand nooit.
  const lijst: HTMLCanvasElement[] = [];
  if (randWeg) {
    wisRandVlakken(zw, c.width, c.height);
    // Schuin gefotografeerd? Eerst een rechtgezette versie proberen.
    const k = schatHelling(zw, c.width, c.height);
    if (k) {
      const r = rechtZetten(zw, c.width, c.height, k);
      const rc = canvas(r.W, c.height);
      const rctx = rc.getContext('2d')!;
      const ri = rctx.createImageData(r.W, c.height);
      for (let j = 0; j < r.zw.length; j++) {
        const v = r.zw[j] ? 0 : 255;
        ri.data[j * 4] = ri.data[j * 4 + 1] = ri.data[j * 4 + 2] = v;
        ri.data[j * 4 + 3] = 255;
      }
      rctx.putImageData(ri, 0, 0);
      lijst.push(metRand(rc));
    }
  }
  lijst.push(
    maak((j) => (zw[j] ? 0 : 255)),
    maak((j) => ((grijs[j] - min) * 255) / bereik),
  );
  if (omgekeerd) lijst.push(maak((j) => (grijs[j] <= drempel ? 255 : 0)));
  return lijst;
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

/** Leest het kenteken van de gele plaat(en). Probeert per kandidaat een paar varianten. */
async function leesPlaat(bron: HTMLCanvasElement): Promise<{ kenteken: string | null; ruw: string }> {
  const ruw: string[] = [];
  for (const uitsnede of plaatUitsneden(bron)) {
    for (const v of varianten(uitsnede, false, true)) {
      const tekst = await herken(v, '7'); // PSM 7: één tekstregel
      ruw.push(tekst.trim());
      const k = zoekKenteken(tekst);
      if (k) return { kenteken: k, ruw: ruw.join(' | ') };
    }
  }
  return { kenteken: null, ruw: ruw.join(' | ') };
}

export interface LeesResultaat extends OcrResultaat { ruw: string }

/**
 * Leest kenteken en VIN uit een foto. `bron` is de foto op hoge resolutie (±2800 px):
 * de plaat wordt daaruit scherp uitgesneden, en voor de VIN gebruiken we 2000 px.
 */
export async function leesTekst(bron: HTMLCanvasElement): Promise<LeesResultaat> {
  const plaat = await leesPlaat(bron);
  const grijs = voorbewerk(bron, 2000);
  // PSM 3 (automatische opmaak) leest stickers en deurstijlen het best; PSM 11 (losse tekst) als tweede poging.
  let volTekst = await herken(grijs, '3');
  let r = parseOcrTekst(volTekst);
  if (!r.vin && !(plaat.kenteken ?? r.kenteken)) {
    volTekst += '\n---\n' + (await herken(grijs, '11'));
    r = parseOcrTekst(volTekst);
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
  (window as unknown as Record<string, unknown>).__ocr = { plaatUitsneden, varianten, herken, leesTekst, leesGebied };
}
