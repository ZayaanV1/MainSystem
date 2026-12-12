// The trefoil curve and its crossings, shared by the icons and the loader.
// Curve and crossings, computed once.
export const N = 1800, S = 92, CX = 512, CY = 500;
export const P = [...Array(N)].map((_, i) => { const t = (2 * Math.PI * i) / N; return [CX + S * (Math.sin(t) + 2 * Math.sin(2 * t)), CY - S * (Math.cos(t) - 2 * Math.cos(2 * t))]; });
export const gap = (a, b) => Math.min(Math.abs(a - b), N - Math.abs(a - b));
const hits = [];
for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
  if (gap(i, j) < 100) continue;
  const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
  if (d < 4) { const h = hits.find((h) => gap(h.i, i) < 30 && gap(h.j, j) < 30); if (!h) hits.push({ i, j, d }); else if (d < h.d) Object.assign(h, { i, j, d }); }
}
if (hits.length !== 3) throw new Error(`trefoil should cross 3 times, found ${hits.length}`);
const OCC = hits.flatMap((h) => [h.i, h.j]).sort((a, b) => a - b);
export const OVER = OCC.filter((_, n) => n % 2 === 0);
export const UNDER = OCC.filter((_, n) => n % 2 === 1);
export const TIP = P.reduce((a, q) => (q[0] + q[1] < a[0] + a[1] ? q : a));
export const path = (from, to) => { const pts = []; for (let k = from; k <= to; k++) pts.push(P[((k % N) + N) % N]); return 'M' + pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join(' L'); };

