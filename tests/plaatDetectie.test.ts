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
