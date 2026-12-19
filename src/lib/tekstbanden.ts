/**
 * Tekstregels vinden zonder OCR (snel), voor het inzoomen op een VIN en het vinden van de
 * QR-code die op BYD-VIN-plaatjes rechts naast de VIN staat.
 */
export interface Band { x0: number; y0: number; x1: number; y1: number }

function grijsWaarde(d: Uint8ClampedArray, i: number) {
  return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
}

/**
 * Zoekt horizontale tekstbanden zonder OCR: rijen met veel scherpe verticale randen dicht bij
 * elkaar (letters), terwijl reflecties, glas en handen glad zijn. Geeft maximaal `max` banden
 * als Regel in coördinaten van `bron`.
 */
export function zoekTekstbanden(bron: HTMLCanvasElement, max = 2): Band[] {
  const B = 800;
  const s = Math.min(1, B / bron.width);
  const W = Math.round(bron.width * s), H = Math.round(bron.height * s);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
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
  const uit: Band[] = [];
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
    uit.push({ x0: x0 / s, y0: y0 / s, x1: x1 / s, y1: y1 / s });
  }
  return uit;
}

