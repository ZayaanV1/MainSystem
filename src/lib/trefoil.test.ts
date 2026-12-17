import { describe, expect, it } from 'vitest';
import { buildTrefoil, trefoilPoint, TREFOIL_SCALE, TREFOIL_TUBE } from './trefoil';

describe('buildTrefoil', () => {
  const knot = buildTrefoil(500);

  it('puts every point on the tube surface with a unit normal facing out', () => {
    for (let i = 0; i < 500; i++) {
      const n = [knot.nor[i * 3], knot.nor[i * 3 + 1], knot.nor[i * 3 + 2]];
      expect(Math.hypot(...n)).toBeCloseTo(1, 5);
      // Stepping back along the normal by the tube radius lands on the curve.
      const c = trefoilPoint(knot.along[i] * Math.PI * 2).map((v) => v * TREFOIL_SCALE);
      const back = [0, 1, 2].map((k) => knot.pos[i * 3 + k] - n[k] * TREFOIL_TUBE);
      expect(Math.hypot(back[0] - c[0], back[1] - c[1], back[2] - c[2])).toBeLessThan(TREFOIL_TUBE * 0.05);
    }
  });

  it('keeps the normal perpendicular to the strand', () => {
    for (let i = 0; i < 500; i++) {
      const t = knot.along[i] * Math.PI * 2;
      const a = trefoilPoint(t + 1e-4);
      const b = trefoilPoint(t - 1e-4);
      const tan = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const dot = tan[0] * knot.nor[i * 3] + tan[1] * knot.nor[i * 3 + 1] + tan[2] * knot.nor[i * 3 + 2];
      expect(Math.abs(dot) / Math.hypot(...tan)).toBeLessThan(1e-3);
    }
  });
});
