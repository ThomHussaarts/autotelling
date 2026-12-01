import type { Worker } from 'tesseract.js';
import { parseOcrTekst, zoekKenteken, type OcrResultaat } from './ocrParse';
import { zoekGeleplaat } from './plaatDetectie';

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

/**
 * Zoekt de gele plaat, snijdt die uit en maakt er zwart-op-wit van (blauwe NL-strook weg),
 * zodat Tesseract één regel tekst hoeft te lezen.
 */
function plaatUitsnede(bron: HTMLCanvasElement): HTMLCanvasElement | null {
  const schaal = Math.min(1, 320 / bron.width);
  const klein = canvas(Math.round(bron.width * schaal), Math.round(bron.height * schaal));
  const kctx = klein.getContext('2d', { willReadFrequently: true })!;
  kctx.drawImage(bron, 0, 0, klein.width, klein.height);
  const r = zoekGeleplaat(kctx.getImageData(0, 0, klein.width, klein.height));
  if (!r) return null;
  // Terug naar originele coördinaten, met wat marge (de blauwe strook valt links buiten het gele vlak).
  const m = 0.08;
  const x = Math.max(0, (r.x - r.w * m) / schaal), y = Math.max(0, (r.y - r.h * m * 2) / schaal);
  const w = Math.min(bron.width - x, (r.w * (1 + 2 * m)) / schaal), h = Math.min(bron.height - y, (r.h * (1 + 4 * m)) / schaal);
  const doelH = 140;
  const s = doelH / h;
  const uit = canvas(Math.round(w * s), doelH);
  const ctx = uit.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bron, x, y, w, h, 0, 0, uit.width, uit.height);
  const img = ctx.getImageData(0, 0, uit.width, uit.height);
  const d = img.data;
  // Alles wat niet donker-neutraal is (geel, blauw, wit) wordt wit; de letters worden zwart.
  for (let i = 0; i < d.length; i += 4) {
    const [R, G, B] = [d[i], d[i + 1], d[i + 2]];
    const helder = 0.299 * R + 0.587 * G + 0.114 * B;
    const blauw = B > R + 40 && B > G + 20;
    const v = !blauw && helder < 95 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  // Witte rand helpt Tesseract.
  const rand = canvas(uit.width + 40, uit.height + 40);
  const rctx = rand.getContext('2d')!;
  rctx.fillStyle = '#fff';
  rctx.fillRect(0, 0, rand.width, rand.height);
  rctx.drawImage(uit, 20, 20);
  return rand;
}

export async function leesTekst(bron: HTMLCanvasElement): Promise<OcrResultaat & { ruw: string }> {
  let plaatTekst = '';
  const plaat = plaatUitsnede(bron);
  if (plaat) plaatTekst = await herken(plaat, '7'); // PSM 7: één tekstregel
  const kentekenUitPlaat = plaatTekst ? zoekKenteken(plaatTekst) : null;
  const grijs = voorbewerk(bron);
  // PSM 3 (automatische opmaak) leest stickers en deurstijlen het best; PSM 11 (losse tekst) als tweede poging.
  let volTekst = await herken(grijs, '3');
  let r = parseOcrTekst(volTekst);
  if (!r.vin && !(kentekenUitPlaat ?? r.kenteken)) {
    volTekst += '\n---\n' + (await herken(grijs, '11'));
    r = parseOcrTekst(volTekst);
  }
  return { ...r, kenteken: kentekenUitPlaat ?? r.kenteken, ruw: `${plaatTekst}\n---\n${volTekst}` };
}
