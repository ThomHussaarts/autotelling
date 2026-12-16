/**
 * Fotoverwerking: decoderen met EXIF-oriëntatie, verkleinen tot max. 1600 px aan de
 * lange kant en opslaan als JPEG (kwaliteit 0,8). Plus een kleine thumbnail voor de lijst.
 */
const MAX = 1600;
const THUMB = 160;

async function decodeer(bestand: Blob): Promise<ImageBitmap | HTMLImageElement> {
  // createImageBitmap met imageOrientation past EXIF toe; valt terug op <img>, dat
  // in iOS 13.4+ en Chrome 81+ de EXIF-oriëntatie ook toepast.
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(bestand, { imageOrientation: 'from-image' });
    } catch { /* terugval hieronder */ }
  }
  const url = URL.createObjectURL(bestand);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function naarCanvas(bron: ImageBitmap | HTMLImageElement | HTMLCanvasElement, max: number): HTMLCanvasElement {
  const w = bron instanceof HTMLImageElement ? bron.naturalWidth : bron.width;
  const h = bron instanceof HTMLImageElement ? bron.naturalHeight : bron.height;
  const schaal = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * schaal);
  c.height = Math.round(h * schaal);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bron, 0, 0, c.width, c.height);
  return c;
}

function naarBlob(c: HTMLCanvasElement, kwaliteit: number): Promise<Blob> {
  return new Promise((ok, fout) => c.toBlob((b) => (b ? ok(b) : fout(new Error('Foto kon niet worden opgeslagen'))), 'image/jpeg', kwaliteit));
}

export interface VerwerkteFoto {
  blob: Blob;
  thumb: Blob;
  /** De opgeslagen foto (max. 1600 px). */
  canvas: HTMLCanvasElement;
  /** Scherpere versie (max. 2800 px), alleen voor herkenning; wordt niet opgeslagen. */
  groot: HTMLCanvasElement;
}

const MAX_HERKENNING = 2800;

export async function verwerkFoto(bestand: Blob): Promise<VerwerkteFoto> {
  const bron = await decodeer(bestand);
  const groot = naarCanvas(bron, MAX_HERKENNING);
  if ('close' in bron) bron.close();
  const canvas = naarCanvas(groot, MAX);
  const thumbCanvas = naarCanvas(canvas, THUMB);
  const [blob, thumb] = await Promise.all([naarBlob(canvas, 0.8), naarBlob(thumbCanvas, 0.7)]);
  return { blob, thumb, canvas, groot };
}

/** Alleen een thumbnail maken (bij importeren van foto's van een ander toestel). */
export async function maakThumb(bestand: Blob): Promise<Blob> {
  const bron = await decodeer(bestand);
  const c = naarCanvas(bron, THUMB);
  if ('close' in bron) bron.close();
  return naarBlob(c, 0.7);
}
