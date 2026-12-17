/**
 * The trefoil from the Knot icon as a point cloud on a tube, for the sign-in
 * hero. Same curve as design/knot/geometry.mjs:
 *   x = sin t + 2 sin 2t,  y = cos t - 2 cos 2t,  z = -sin 3t
 *
 * Each point carries the direction its surface faces (the renderer lights the
 * rim from it), where along the strand it sits (0..1, for the running light)
 * and a scattered start position (for the arrival).
 */

/** Curve units to hero units: the knot spans about 1.3 across. */
export const TREFOIL_SCALE = 1 / 4.6;
/** Tube radius in hero units. */
export const TREFOIL_TUBE = 0.13 * TREFOIL_SCALE * 3.2;

export interface Trefoil {
  pos: Float32Array;
  nor: Float32Array;
  start: Float32Array;
  seed: Float32Array;
  along: Float32Array;
}

export function trefoilPoint(t: number): [number, number, number] {
  return [Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t)];
}

export function buildTrefoil(count: number, rand: () => number = Math.random): Trefoil {
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const start = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  const along = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const u = rand();
    const t = u * Math.PI * 2;
    const phi = rand() * Math.PI * 2;
    const c = trefoilPoint(t);
    const a = trefoilPoint(t + 1e-3);
    const b = trefoilPoint(t - 1e-3);
    const tx = a[0] - b[0];
    const ty = a[1] - b[1];
    const tz = a[2] - b[2];
    const tl = Math.hypot(tx, ty, tz);
    // The tangent's xy part never vanishes on this curve (its squared length
    // is 17 + 8 cos 3t >= 9), so the z axis is a safe reference for the frame.
    const bl = Math.hypot(ty, tx);
    const bx = ty / bl;
    const by = -tx / bl;
    const nx = (by * tz) / tl;
    const ny = (-bx * tz) / tl;
    const nz = (bx * ty - by * tx) / tl;
    const ring = [Math.cos(phi) * nx + Math.sin(phi) * bx, Math.cos(phi) * ny + Math.sin(phi) * by, Math.cos(phi) * nz];
    const r = TREFOIL_TUBE * (0.97 + rand() * 0.03);
    for (let k = 0; k < 3; k++) {
      nor[i * 3 + k] = ring[k];
      pos[i * 3 + k] = c[k] * TREFOIL_SCALE + ring[k] * r;
      start[i * 3 + k] = (rand() - 0.5) * 5;
      seed[i * 3 + k] = rand();
    }
    along[i] = u;
  }
  return { pos, nor, start, seed, along };
}
