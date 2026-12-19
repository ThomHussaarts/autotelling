/**
 * Zoekt gele kentekenplaten in een afbeelding: aaneengesloten gele vlakken met een
 * plaatachtige verhouding. Pure functies op ruwe RGBA-pixels (testbaar zonder browser).
 */
export interface Rechthoek { x: number; y: number; w: number; h: number }
export interface PlaatKandidaat extends Rechthoek {
  /** Middelpunt van het gele vlak. */
  cx: number;
  cy: number;
  /** Scheefstand in radialen (positief = rechts omlaag). */
  hoek: number;
  /** Lengte en hoogte langs de as van de plaat (voor een scheve plaat kleiner dan de bounding box). */
  lengte: number;
  hoogte: number;
}
export interface Pixels { data: Uint8ClampedArray | number[]; width: number; height: number }

/**
 * Geel op tint (hue) in plaats van vaste RGB-grenzen, zodat een plaat in de schaduw,
 * bij bewolking of in fel zonlicht ook herkend wordt.
 */
export function isGeel(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 80) return false; // te donker
  const s = (max - min) / max;
  if (s < 0.3) return false; // te grijs/wit
  let h: number;
  const d = max - min;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  // Vanaf 28°: in warm licht is een plaat oranje (±32°). Rood (±0–15°) valt erbuiten.
  return h >= 28 && h <= 68;
}

/** Alle plaatachtige gele vlakken, grootste eerst (maximaal `max`). */
export function zoekGeleplaten(p: Pixels, max = 3): PlaatKandidaat[] {
  const { width: W, height: H, data } = p;
  const geel = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) geel[i] = isGeel(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) ? 1 : 0;
  const gezien = new Uint8Array(W * H);
  const uit: (PlaatKandidaat & { n: number })[] = [];
  const stapel: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!geel[start] || gezien[start]) continue;
    let n = 0, minX = W, minY = H, maxX = 0, maxY = 0;
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    stapel.push(start);
    gezien[start] = 1;
    while (stapel.length) {
      const i = stapel.pop()!;
      const x = i % W, y = (i / W) | 0;
      n++;
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= W * H || gezien[j] || !geel[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue;
        gezien[j] = 1;
        stapel.push(j);
      }
    }
    if (n < W * H * 0.0015 || n < 30) continue;
    // Oriëntatie en afmetingen uit de tweede momenten (werkt ook als de plaat scheef staat).
    const cx = sx / n, cy = sy / n;
    const mu20 = sxx / n - cx * cx, mu02 = syy / n - cy * cy, mu11 = sxy / n - cx * cy;
    const hoek = 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
    const gem = (mu20 + mu02) / 2, diff = Math.sqrt(((mu20 - mu02) / 2) ** 2 + mu11 ** 2);
    const lengte = Math.sqrt(12 * (gem + diff)), hoogte = Math.sqrt(12 * Math.max(gem - diff, 0.01));
    const verhouding = lengte / hoogte;
    // Een NL-plaat is ±4,7:1 (lang) of ±2:1 (hoog model); schuin gefotografeerd iets anders.
    if (verhouding < 1.6 || verhouding > 9) continue;
    if (Math.abs(hoek) > 0.6) continue; // meer dan ±35° scheef: waarschijnlijk geen plaat
    if (n / (lengte * hoogte) < 0.35) continue; // redelijk gevuld (letters zijn niet geel)
    const w = maxX - minX + 1, h = maxY - minY + 1;
    uit.push({ x: minX, y: minY, w, h, cx, cy, hoek, lengte, hoogte, n });
  }
  return uit
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map(({ n: _n, ...k }) => k);
}

/** Het grootste plaatachtige gele vlak, of null. */
export function zoekGeleplaat(p: Pixels): Rechthoek | null {
  const k = zoekGeleplaten(p, 1)[0];
  return k ? { x: k.x, y: k.y, w: k.w, h: k.h } : null;
}

/** Otsu-drempel over een lijst helderheden (0–255). */
export function otsuDrempel(waarden: ArrayLike<number>): number {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < waarden.length; i++) hist[Math.max(0, Math.min(255, waarden[i] | 0))]++;
  const totaal = waarden.length;
  let som = 0;
  for (let i = 0; i < 256; i++) som += i * hist[i];
  let somB = 0, wB = 0, beste = -1, drempel = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = totaal - wB;
    if (!wF) break;
    somB += t * hist[t];
    const mB = somB / wB, mF = (som - somB) / wF;
    const tussen = wB * wF * (mB - mF) ** 2;
    if (tussen > beste) { beste = tussen; drempel = t; }
  }
  return drempel;
}
