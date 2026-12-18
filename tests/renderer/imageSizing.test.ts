import { describe, expect, it } from 'vitest';
import { standardSize } from '../../src/renderer/src/lib/imageSizing.js';

const big = { w: 4000, h: 3000 };
const small = { w: 400, h: 300 };
const mid = { w: 1600, h: 1200 };

describe('standardSize', () => {
  it("ramène une très grande image et agrandit une petite vers la taille moyenne", () => {
    const all = [big, small, mid]; // moyenne 2000 × 1500
    expect(standardSize(big, all)).toEqual({ width: 2000, height: 1500 });
    expect(standardSize(small, all)).toEqual({ width: 2000, height: 1500 });
  });

  it("une seule petite image ne rend pas les grandes minuscules", () => {
    const all = [mid, mid, mid, small];
    const size = standardSize(mid, all)!;
    expect(size.width).toBeGreaterThan(1000);
  });

  it("garde les proportions et reste dans la fenêtre", () => {
    const wide = { w: 2000, h: 1000 };
    const size = standardSize(wide, [wide, mid], { w: 800, h: 600 })!;
    expect(size.width / size.height).toBeCloseTo(2);
    expect(size.width).toBeLessThanOrEqual(800);
    expect(size.height).toBeLessThanOrEqual(600);
  });

  it("n'invente rien tant que les tailles ne sont pas connues", () => {
    expect(standardSize(undefined, [])).toBeNull();
    expect(standardSize({ w: 0, h: 0 }, [mid])).toBeNull();
  });
});
