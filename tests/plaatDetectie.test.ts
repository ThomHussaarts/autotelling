import { describe, it, expect } from 'vitest';
import { zoekGeleplaat } from '../src/lib/plaatDetectie';

function beeld(W: number, H: number, vul: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = vul(x, y);
    const i = (y * W + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}

describe('gele plaat zoeken', () => {
  it('vindt een geel vlak met letters erin', () => {
    const p = beeld(200, 120, (x, y) => {
      const inPlaat = x >= 40 && x < 160 && y >= 50 && y < 76;
      if (!inPlaat) return [80, 80, 90];
      if (x % 12 < 3 && y > 55 && y < 70) return [20, 20, 20]; // "letters"
      return [247, 198, 0];
    });
    expect(zoekGeleplaat(p)).toEqual({ x: 40, y: 50, w: 120, h: 26 });
  });
  it('negeert een geel vierkant zonder plaatverhouding en te kleine vlekjes', () => {
    const p = beeld(200, 120, (x, y) => ((x >= 10 && x < 60 && y >= 10 && y < 60) || (x === 150 && y === 100) ? [247, 198, 0] : [80, 80, 90]));
    expect(zoekGeleplaat(p)).toBeNull();
  });
});

import { zoekGeleplaten, isGeel, otsuDrempel } from '../src/lib/plaatDetectie';

describe('robuustere plaatdetectie', () => {
  function beeld(W: number, H: number, vul: (x: number, y: number) => [number, number, number]) {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [r, g, b] = vul(x, y);
      const i = (y * W + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
    return { data, width: W, height: H };
  }
  it('geel in schaduw, zon en bewolking; geen wit, grijs of oranje', () => {
    expect(isGeel(247, 198, 0)).toBe(true);   // normaal
    expect(isGeel(150, 120, 30)).toBe(true);  // schaduw
    expect(isGeel(255, 235, 120)).toBe(true); // fel licht
    expect(isGeel(240, 240, 235)).toBe(false); // wit
    expect(isGeel(120, 120, 120)).toBe(false); // grijs
    expect(isGeel(234, 137, 7)).toBe(true);   // oranje plaat in warm licht (echte foto)
    expect(isGeel(230, 110, 20)).toBe(false);  // echt oranje
    expect(isGeel(200, 30, 40)).toBe(false);   // rode auto
  });
  it('vindt een scheve plaat en meet de hoek', () => {
    const hoek = 0.15; // ±8,6°
    const p = beeld(240, 180, (x, y) => {
      const dx = x - 120, dy = y - 90;
      const u = dx * Math.cos(hoek) + dy * Math.sin(hoek), v = -dx * Math.sin(hoek) + dy * Math.cos(hoek);
      return Math.abs(u) < 70 && Math.abs(v) < 15 ? [150, 120, 30] : [70, 70, 80];
    });
    const [k] = zoekGeleplaten(p);
    expect(k).toBeTruthy();
    expect(k.hoek).toBeCloseTo(hoek, 1);
    expect(k.lengte).toBeGreaterThan(120);
    expect(k.hoogte).toBeLessThan(40);
  });
  it('geeft meerdere kandidaten, grootste eerst', () => {
    const p = beeld(300, 200, (x, y) => ((x > 20 && x < 140 && y > 20 && y < 45) || (x > 160 && x < 240 && y > 150 && y < 168) ? [247, 198, 0] : [60, 60, 60]));
    const k = zoekGeleplaten(p);
    expect(k).toHaveLength(2);
    expect(k[0].w).toBeGreaterThan(k[1].w);
  });
  it('otsu scheidt donker en licht', () => {
    const t = otsuDrempel([...Array(50).fill(40), ...Array(50).fill(200)]);
    expect(t).toBeGreaterThanOrEqual(40);
    expect(t).toBeLessThan(200);
  });
});
