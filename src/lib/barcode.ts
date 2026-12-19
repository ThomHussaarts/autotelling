/**
 * Barcodes lezen (VIN als Code 39 / Code 128 / DataMatrix / QR), uit een videoframe of een foto.
 * Gebruikt de ingebouwde BarcodeDetector als die er is (Android Chrome), anders ZXing (iPhone).
 */
import { vinUitBarcode } from './vin';

declare global {
  interface Window { BarcodeDetector?: any }
}

export interface BarcodeLezer {
  naam: 'ingebouwd' | 'ZXing';
  /** Geeft de tekst van alle gevonden barcodes; nooit een fout. */
  lees: (beeld: HTMLCanvasElement) => Promise<string[]>;
}

const FORMATEN = ['code_39', 'code_128', 'data_matrix', 'qr_code', 'pdf417'];
let lezerPromise: Promise<BarcodeLezer> | null = null;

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
    // ?zxing in de adresbalk forceert ZXing (zoals op iPhone), handig om te testen.
    if (BD && !location.search.includes('zxing')) {
      try {
        const ondersteund: string[] = (await BD.getSupportedFormats?.()) ?? [];
        const formats = FORMATEN.filter((f) => ondersteund.includes(f));
        if (formats.includes('code_39') || formats.includes('code_128')) {
          const det = new BD({ formats });
          return {
            naam: 'ingebouwd',
            lees: async (c: HTMLCanvasElement) => {
              try {
                return (await det.detect(c)).map((b: { rawValue: string }) => b.rawValue);
              } catch {
                return [];
              }
            },
          } satisfies BarcodeLezer;
        }
      } catch { /* val terug op ZXing */ }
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
 * Zoekt een VIN-barcode in een foto. Probeert het hele beeld, dan gedraaid (een verticale
 * barcode op de deurstijl), en als laatste het midden vergroot.
 */
export async function leesVinUitBeeld(bron: HTMLCanvasElement | ImageBitmap): Promise<string | null> {
  const lezer = await barcodeLezer();
  const W = bron.width, H = bron.height;
  const pogingen: (() => HTMLCanvasElement)[] = [
    () => canvasVan(bron, W, H),
    () => canvasVan(bron, W, H, 0, 0, W, H, true),
    () => canvasVan(bron, W, Math.round(H / 2), 0, Math.round(H / 4), W, Math.round(H / 2)),
  ];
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
