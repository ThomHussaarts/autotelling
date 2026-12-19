/**
 * Barcodes lezen (VIN als Code 39 / Code 128 / DataMatrix / QR), uit een videoframe of een foto.
 * Gebruikt de ingebouwde BarcodeDetector als die er is (Android Chrome), anders ZXing (iPhone).
 */
import { vinUitBarcode } from './vin';
import { zoekTekstbanden } from './tekstbanden';

declare global {
  interface Window { BarcodeDetector?: any }
}

export interface BarcodeLezer {
  naam: string;
  /** Geeft de tekst van alle gevonden barcodes; nooit een fout. */
  lees: (beeld: HTMLCanvasElement) => Promise<string[]>;
}

const FORMATEN = ['code_39', 'code_128', 'data_matrix', 'qr_code', 'pdf417'];
let lezerPromise: Promise<BarcodeLezer> | null = null;

/**
 * zxing-cpp (WebAssembly): veel beter dan de JavaScript-versie van ZXing met kleine, scheve of
 * omgekeerde codes, zoals de QR-code naast de VIN achter de voorruit. Het .wasm-bestand komt van
 * onze eigen host (public/zxing), niet van een CDN, zodat het offline werkt.
 */
async function zxingCppLezer(): Promise<BarcodeLezer> {
  const { prepareZXingModule, readBarcodes } = await import('zxing-wasm/reader');
  const wasm = new URL(`${import.meta.env.BASE_URL}zxing/zxing_reader.wasm`, location.href).href;
  await prepareZXingModule({
    overrides: { locateFile: (pad: string, prefix: string) => (pad.endsWith('.wasm') ? wasm : prefix + pad) },
    fireImmediately: true,
  });
  const opties = {
    formats: ['QRCode', 'Code39', 'Code128', 'DataMatrix', 'PDF417'] as ('QRCode' | 'Code39' | 'Code128' | 'DataMatrix' | 'PDF417')[],
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDownscale: true,
    maxNumberOfSymbols: 4,
  };
  return {
    naam: 'zxing-cpp',
    lees: async (c) => {
      try {
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        const res = await readBarcodes(ctx.getImageData(0, 0, c.width, c.height), opties);
        return res.filter((r) => r.isValid && r.text).map((r) => r.text);
      } catch {
        return [];
      }
    },
  };
}

async function zxingLezer(): Promise<BarcodeLezer> {
  const { BrowserMultiFormatReader } = await import('@zxing/browser');
  const { DecodeHintType, BarcodeFormat } = await import('@zxing/library');
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_39, BarcodeFormat.CODE_128, BarcodeFormat.DATA_MATRIX, BarcodeFormat.QR_CODE, BarcodeFormat.PDF_417]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  const r = new BrowserMultiFormatReader(hints);
  return {
    naam: 'ZXing',
    lees: async (c) => {
      try {
        return [r.decodeFromCanvas(c).getText()];
      } catch {
        return []; // niets gevonden (of een onleesbaar frame): gewoon doorgaan
      }
    },
  };
}

export function barcodeLezer(): Promise<BarcodeLezer> {
  lezerPromise ??= (async () => {
    const BD = window.BarcodeDetector;
    // ?zxing in de adresbalk forceert de lezer die een iPhone gebruikt, handig om te testen.
    if (BD && !location.search.includes('zxing')) {
      try {
        const ondersteund: string[] = (await BD.getSupportedFormats?.()) ?? [];
        const formats = FORMATEN.filter((f) => ondersteund.includes(f));
        if (formats.includes('code_39') || formats.includes('code_128')) {
          const det = new BD({ formats });
          const ingebouwd = async (c: HTMLCanvasElement): Promise<string[]> => {
            try {
              return (await det.detect(c)).map((b: { rawValue: string }) => b.rawValue);
            } catch {
              return [];
            }
          };
          // zxing-cpp als tweede poging: leest kleine QR-codes (VIN achter de voorruit) vaak wél.
          const cpp = await zxingCppLezer().catch(() => null);
          return {
            naam: cpp ? 'ingebouwd + zxing-cpp' : 'ingebouwd',
            lees: async (c: HTMLCanvasElement) => {
              const r = await ingebouwd(c);
              return r.length || !cpp ? r : cpp.lees(c);
            },
          } satisfies BarcodeLezer;
        }
      } catch { /* val terug op ZXing */ }
    }
    // ?zxingjs forceert de oude JavaScript-lezer (om te vergelijken).
    if (!location.search.includes('zxingjs')) {
      try {
        return await zxingCppLezer();
      } catch (e) {
        console.warn('zxing-cpp laadt niet, terugval op ZXing (JS)', e);
      }
    }
    return zxingLezer();
  })();
  lezerPromise.catch(() => (lezerPromise = null));
  return lezerPromise;
}

/** Eerste geldige VIN uit een lijst barcode-teksten. */
export function vinUitTeksten(teksten: string[]): string | null {
  for (const t of teksten) {
    const v = vinUitBarcode(t);
    if (v) return v;
  }
  return null;
}

function canvasVan(bron: CanvasImageSource, w: number, h: number, sx = 0, sy = 0, sw = w, sh = h, draai = false): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = draai ? h : w;
  c.height = draai ? w : h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  if (draai) {
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.drawImage(bron, sx, sy, sw, sh, 0, 0, w, h);
  return c;
}

/**
 * Uitsnede op ware grootte (nooit vergroten of verkleinen: ZXing, de lezer op iPhone, leest een
 * QR-code dan slechter) met een witte rand eromheen: een QR-code heeft een "stille zone" nodig.
 */
export function uitsnedeMetRand(bron: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  x = Math.max(0, Math.round(x));
  y = Math.max(0, Math.round(y));
  w = Math.round(Math.min(bron.width - x, w));
  h = Math.round(Math.min(bron.height - y, h));
  const m = Math.round(Math.max(w, h) * 0.2) + 10;
  const c = document.createElement('canvas');
  c.width = w + 2 * m;
  c.height = h + 2 * m;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  if (w > 0 && h > 0) ctx.drawImage(bron, x, y, w, h, m, m, w, h);
  return c;
}

/**
 * Zoekt een VIN-barcode of QR-code in een foto. Volgorde:
 * 1. het hele beeld;
 * 2. rond de VIN-regel (bij BYD staat de QR-code rechts naast de VIN achter de voorruit);
 * 3. vier overlappende kwarten (een kleine code in een grote foto);
 * 4. gedraaid (verticale barcode op de deurstijl) en het midden.
 * Alles op ware grootte.
 */
export async function leesVinUitBeeld(bron: HTMLCanvasElement | ImageBitmap): Promise<string | null> {
  const lezer = await barcodeLezer();
  const W = bron.width, H = bron.height;
  const pogingen: (() => HTMLCanvasElement)[] = [() => canvasVan(bron, W, H)];
  // Rond de tekstregels: rechts ernaast (QR), en de hele regel ruim.
  let banden: { x0: number; y0: number; x1: number; y1: number }[] = [];
  try {
    const c = bron instanceof HTMLCanvasElement ? bron : canvasVan(bron, W, H);
    banden = zoekTekstbanden(c, 2);
  } catch { /* geen banden */ }
  for (const b of banden) {
    const h = b.y1 - b.y0, cy = (b.y0 + b.y1) / 2, zij = h * 3;
    pogingen.push(() => uitsnedeMetRand(bron, b.x1 - zij, cy - zij * 0.8, zij * 2.2, zij * 1.6));
    pogingen.push(() => uitsnedeMetRand(bron, b.x0 - h * 2, cy - h * 3, b.x1 - b.x0 + h * 7, h * 6));
  }
  // Vier overlappende kwarten (60% × 60%).
  for (const [fx, fy] of [[0, 0], [0.4, 0], [0, 0.4], [0.4, 0.4]]) {
    pogingen.push(() => uitsnedeMetRand(bron, W * fx, H * fy, W * 0.6, H * 0.6));
  }
  pogingen.push(() => canvasVan(bron, W, H, 0, 0, W, H, true));
  pogingen.push(() => canvasVan(bron, W, Math.round(H / 2), 0, Math.round(H / 4), W, Math.round(H / 2)));
  for (const maak of pogingen) {
    const vin = vinUitTeksten(await lezer.lees(maak()));
    if (vin) return vin;
  }
  return null;
}

/** Zoekt een VIN-barcode in een fotobestand, op hogere resolutie dan de opgeslagen foto. */
export async function leesVinUitBestand(bestand: Blob, max = 2400): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(bestand, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
  try {
    const schaal = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const c = canvasVan(bitmap, Math.round(bitmap.width * schaal), Math.round(bitmap.height * schaal), 0, 0, bitmap.width, bitmap.height);
    return await leesVinUitBeeld(c);
  } finally {
    bitmap.close();
  }
}

// ?debug in de adresbalk: barcode-hulpfuncties beschikbaar in de console.
if (typeof location !== 'undefined' && location.search.includes('debug')) {
  (window as unknown as Record<string, unknown>).__barcode = { barcodeLezer, leesVinUitBeeld };
}
