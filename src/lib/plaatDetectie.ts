/**
 * Zoekt een geel kenteken in een afbeelding: het grootste aaneengesloten gele vlak
 * met een plaatachtige verhouding. Pure functie op ruwe RGBA-pixels (testbaar zonder browser).
 */
export interface Rechthoek { x: number; y: number; w: number; h: number }
export interface Pixels { data: Uint8ClampedArray | number[]; width: number; height: number }

export function isGeel(r: number, g: number, b: number): boolean {
  return r > 140 && g > 100 && b < 120 && r - b > 70 && g - b > 45 && Math.abs(r - g) < 90;
}

/** Zoekt het gele vlak op een (verkleinde) afbeelding. Coördinaten in pixels van die afbeelding. */
export function zoekGeleplaat(p: Pixels): Rechthoek | null {
  const { width: W, height: H, data } = p;
  const geel = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) geel[i] = isGeel(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) ? 1 : 0;
  const gezien = new Uint8Array(W * H);
  let beste: (Rechthoek & { n: number }) | null = null;
  const stapel: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!geel[start] || gezien[start]) continue;
    let n = 0, minX = W, minY = H, maxX = 0, maxY = 0;
    stapel.push(start);
    gezien[start] = 1;
    while (stapel.length) {
      const i = stapel.pop()!;
      const x = i % W, y = (i / W) | 0;
      n++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= W * H || gezien[j] || !geel[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue;
        gezien[j] = 1;
        stapel.push(j);
      }
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const verhouding = w / h;
    // Een NL-plaat is ±4,7:1 (lang) of ±2:1 (hoog/vierkant model); schuin gefotografeerd iets anders.
    if (verhouding < 1.6 || verhouding > 8) continue;
    if (n < W * H * 0.002) continue;
    if (n / (w * h) < 0.35) continue; // moet redelijk gevuld zijn (letters zijn niet geel)
    if (!beste || n > beste.n) beste = { x: minX, y: minY, w, h, n };
  }
  if (!beste) return null;
  const { x, y, w, h } = beste;
  return { x, y, w, h };
}
