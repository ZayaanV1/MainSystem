// The Knott lettering: the KNOTT wordmark's hand (src/components/KnotWordmark.tsx)
// carried through the capitals, the digits and the punctuation a title needs.
// Every letter is a single stroke in the wordmark's own units, so K, N, O and T
// are the wordmark's strokes unchanged. This turns them into a font file.
//
// Knott Lettering is capitals only, no accents: it is for words the app writes,
// never for words a person typed. Lowercase letters draw the capitals, so the
// text itself stays "Tuesday" for a screen reader and for copying. Knott Text
// has a lowercase and the French and Spanish accents, for everything else.
//
// Run: node design/knot/lettering.mjs   (writes public/fonts/Knott*.woff2)
import { writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';

/** A ring: centre and radii. */
const E = (cx, cy, rx, ry) => ({ cx, cy, rx, ry });
const CAPS = {
  // From the wordmark, unchanged: K, N, O, T (O is in draw(), where its ring makes room for the bar).
  K: ['M6 12 V90', 'M0 12 H8', 'M6 60 L46 13 Q48 10 53 11', 'M22 41 L47 85 Q50 91 56 90'],
  N: ['M0 13 Q8 9 9 18 V90', 'M9 15 L52 87', 'M52 90 V12'],
  T: ['M0 22 V12 H62 V22', 'M31 12 V90'],
  A: ['M18 12 H29 L56 90', 'M0 90 L26 12', 'M10 62 H46'],
  B: ['M0 12 H26 Q45 12 45 30 Q45 48 26 48 H6', 'M6 12 V90 H26 Q49 90 49 69 Q49 48 26 48'],
  C: ['M50 27 Q48 11 29 11 Q2 11 2 51 Q2 91 29 91 Q43 91 51 79'],
  D: ['M0 12 H20 Q54 12 54 51 Q54 90 20 90 H6 V12'],
  E: ['M0 12 H42 V22', 'M6 12 V90 H43 V80', 'M6 50 H32'],
  F: ['M6 12 V90', 'M0 12 H42 V22', 'M6 50 H32'],
  G: ['M50 27 Q48 11 29 11 Q2 11 2 51 Q2 91 29 91 Q44 91 52 80 V54 H34'],
  H: ['M0 12 H6 V90', 'M6 50 H50', 'M50 12 V90 H56'],
  I: ['M4 12 V90'],
  J: ['M18 12 H32 V68 Q32 91 16 91 Q4 91 1 78'],
  L: ['M0 12 H6 V90 H42 V80'],
  M: ['M0 13 Q8 9 9 18 V90', 'M9 15 L36 62 H40 L67 15', 'M67 12 V90'],
  P: ['M6 12 V90', 'M0 12 H26 Q48 12 48 33 Q48 55 26 55 H6'],
  Q: [E(29, 51, 27, 40), 'M34 68 L50 87 Q53 91 58 90'],
  R: ['M6 12 V90', 'M0 12 H26 Q47 12 47 33 Q47 54 26 54 H6', 'M25 54 L44 85 Q47 91 53 90'],
  S: ['M46 26 Q44 11 25 11 Q4 11 4 30 Q4 45 25 50 Q48 55 48 72 Q48 91 25 91 Q8 91 2 77'],
  U: ['M0 12 H6 V60 Q6 91 29 91 Q52 91 52 60 V12'],
  V: ['M0 12 H4 L26 90 H30 L52 12'],
  W: ['M0 12 H4 L22 90 H26 L42 30 H46 L62 90 H66 L84 12'],
  X: ['M0 11 Q5 10 8 15 L46 85 Q49 91 55 90', 'M50 12 L4 90'],
  Y: ['M0 11 Q5 10 8 15 L29 52 L52 12', 'M29 52 V90'],
  Z: ['M3 22 V12 H48 L2 90 H50 V80'],
  0: [E(25, 51, 23, 40)],
  1: ['M9 27 L25 12 V90'],
  2: ['M4 27 Q8 11 25 11 Q46 11 46 32 Q46 46 4 90 H48 V81'],
  3: ['M5 24 Q11 11 25 11 Q44 11 44 29 Q44 48 21 48', 'M27 48 Q48 48 48 69 Q48 91 25 91 Q7 91 2 77'],
  4: ['M37 90 V12 H33 L1 67 H50'],
  5: ['M45 20 V12 H10 L7 47 Q14 40 25 40 Q48 40 48 65 Q48 91 24 91 Q7 91 2 78'],
  6: ['M43 22 Q37 11 27 11 Q3 11 3 58 Q3 91 26 91 Q48 91 48 66 Q48 43 27 43 Q13 43 4 58'],
  7: ['M2 22 V12 H48 L18 90'],
  8: [E(25, 30, 19, 19), E(25, 70, 23, 21)],
  9: ['M7 80 Q13 91 23 91 Q47 91 47 44 Q47 11 24 11 Q2 11 2 36 Q2 59 23 59 Q37 59 46 44'],
  '.': ['M3 90 V90.1'], ',': ['M5 89 Q6 97 1 102'], ':': ['M3 40 V40.1', 'M3 78 V78.1'],
  '-': ['M0 53 H20'], '–': ['M0 53 H34'], "'": ['M3 11 V26'], '’': ['M5 11 Q6 20 1 26'],
  '/': ['M0 96 L30 6'], '+': ['M0 53 H36', 'M18 35 V71'],
  '%': [E(13, 27, 11, 15), E(53, 75, 11, 15), 'M56 12 L10 90'],
  '&': ['M56 90 L14 38 Q4 11 25 11 Q43 11 41 27 Q40 38 22 47 Q2 57 2 71 Q2 91 23 91 Q46 91 52 58'],
  '?': ['M2 27 Q6 11 23 11 Q43 11 43 30 Q43 45 23 55 V68', 'M23 90 V90.1'],
  '(': ['M16 4 Q2 24 2 51 Q2 78 16 98'], ')': ['M2 4 Q16 24 16 51 Q16 78 2 98'],
};
/** Shared by capitals and lowercase. */
const MARKS = {
  '!': ['M3 12 V66', 'M3 90 V90.1'], ';': ['M3 40 V40.1', 'M4 78 Q5 88 0 94'], '"': ['M3 11 V26', 'M16 11 V26'],
  '“': ['M4 26 Q0 18 5 11', 'M19 26 Q15 18 20 11'], '”': ['M5 11 Q9 19 4 26', 'M20 11 Q24 19 19 26'], '‘': ['M4 26 Q0 18 5 11'],
  '—': ['M0 53 H52'], '=': ['M0 43 H34', 'M0 63 H34'], '_': ['M0 100 H40'], '#': ['M16 20 L9 84', 'M36 20 L29 84', 'M2 40 H44', 'M0 64 H42'],
  '·': ['M3 56 V56.1'], '•': ['M3 56 V56.1'], '…': ['M3 90 V90.1', 'M19 90 V90.1', 'M35 90 V90.1'], '→': ['M0 53 H42', 'M27 37 L43 53 L27 69'],
};
/**
 * The lowercase. A bowl is an open stroke that meets its stem at a slant, not a
 * ring laid along it: two strokes side by side fill in, and that letter then
 * reads heavier than its neighbours.
 */
const LOWER = {
  a: ['M42 54 Q33 40 21 40 Q1 40 1 65 Q1 90 21 90 Q33 90 42 76', 'M42 40 V82 Q42 91 50 90'],
  b: ['M0 12 H6 V90', 'M6 54 Q15 40 27 40 Q47 40 47 65 Q47 90 27 90 Q15 90 6 76'],
  c: ['M38 50 Q34 40 21 40 Q1 40 1 65 Q1 90 21 90 Q33 90 39 81'],
  d: ['M42 54 Q33 40 21 40 Q1 40 1 65 Q1 90 21 90 Q33 90 42 76', 'M36 12 H42 V82 Q42 91 50 90'],
  e: ['M2 65 H41 Q41 40 21 40 Q1 40 1 65 Q1 90 22 90 Q33 90 39 81'],
  f: ['M31 14 Q13 9 13 29 V90', 'M1 42 H27'],
  g: ['M42 54 Q33 40 21 40 Q1 40 1 65 Q1 90 21 90 Q33 90 42 76', 'M42 40 V93 Q42 112 22 112 Q10 112 5 105'],
  h: ['M0 12 H6 V90', 'M6 55 Q15 40 26 40 Q41 40 41 58 V82 Q41 91 49 90'],
  i: ['M0 40 H6 V82 Q6 91 14 90', 'M5 21 V21.1'],
  j: ['M6 40 H12 V97 Q12 112 0 111', 'M11 21 V21.1'],
  k: ['M0 12 H6 V90', 'M38 40 L6 70', 'M19 59 L34 85 Q37 91 43 90'],
  l: ['M0 12 H6 V82 Q6 91 14 90'],
  m: ['M0 40 H6 V90', 'M6 55 Q14 40 24 40 Q37 40 37 58 V90', 'M37 55 Q45 40 55 40 Q68 40 68 58 V82 Q68 91 76 90'],
  n: ['M0 40 H6 V90', 'M6 55 Q15 40 26 40 Q41 40 41 58 V82 Q41 91 49 90'],
  o: [E(21, 65, 20, 25)],
  p: ['M0 40 H6 V113', 'M6 54 Q15 40 27 40 Q47 40 47 65 Q47 90 27 90 Q15 90 6 76'],
  q: ['M42 54 Q33 40 21 40 Q1 40 1 65 Q1 90 21 90 Q33 90 42 76', 'M42 40 V104 Q42 113 50 112'],
  r: ['M0 40 H6 V90', 'M6 57 Q14 40 28 42'],
  s: ['M34 49 Q31 40 19 40 Q3 40 3 52 Q3 62 19 65 Q36 68 36 78 Q36 90 19 90 Q6 90 1 81'],
  t: ['M13 22 V76 Q13 92 27 89', 'M1 42 H26'],
  u: ['M0 40 H6 V70 Q6 90 21 90 Q32 90 41 75', 'M41 40 V82 Q41 91 49 90'],
  v: ['M0 40 H4 L19 90 H22 L37 40'],
  w: ['M0 40 H4 L17 90 H20 L32 52 H35 L47 90 H50 L63 40'],
  x: ['M0 39 Q5 38 8 43 L32 86 Q35 91 41 90', 'M37 40 L4 90'],
  y: ['M0 40 H4 L22 87', 'M40 40 L17 104 Q13 113 3 111'],
  z: ['M2 48 V40 H36 L2 90 H38 V82'],
};
/** Accents for French and Spanish names, centred on x and hung off the letter's top. */
const ACCENTS = {
  '\u0301': (x, y) => [`M${x - 4} ${y - 14} L${x + 5} ${y - 23}`],
  '\u0300': (x, y) => [`M${x + 4} ${y - 14} L${x - 5} ${y - 23}`],
  '\u0302': (x, y) => [`M${x - 9} ${y - 14} L${x} ${y - 23} L${x + 9} ${y - 14}`],
  '\u0308': (x, y) => [`M${x - 8} ${y - 18} V${y - 17.9}`, `M${x + 8} ${y - 18} V${y - 17.9}`],
  '\u0303': (x, y) => [`M${x - 11} ${y - 15} Q${x - 5} ${y - 24} ${x} ${y - 18} Q${x + 5} ${y - 12} ${x + 11} ${y - 21}`],
  '\u0327': (x) => [`M${x} 92 Q${x + 9} 104 ${x - 6} 106`],
};
const KERN = { TO: -4, TA: -12, AT: -12, AY: -10, YA: -10, AV: -10, VA: -10, LT: -10, LY: -12, PA: -10, FA: -8, RT: -3, RY: -3, DA: -4, TT: -4, KO: -4, 'T.': -14, 'Y.': -12, YO: -5, WA: -8, AW: -8 };

const EM = 2000;
const SCALE = 1400 / 85; // capitals stand 0.7 em

/** Big-endian bytes. */
const B = () => { const a = []; return { a, u8: (v) => a.push(v & 255), u16(v) { a.push((v >> 8) & 255, v & 255); return this; }, u32(v) { this.u16(Math.floor(v / 65536)); this.u16(v & 65535); return this; }, s(t) { for (const c of t) a.push(c.charCodeAt(0)); return this; } }; };

/** One weight of one face. `text` adds the lowercase; without it lowercase letters draw the capitals. */
function draw(WEIGHT, family, text) {
const BASE = 90 + WEIGHT / 2;
const r = WEIGHT / 2;
const G = { ...CAPS, ...MARKS };
// The wordmark's O sits 4 units clear of its bar. A heavier stroke would close
// that gap into one thick line, so the ring gives up the height instead. In
// text the bar reads as an underline, so the O there is plain.
G.O = text ? [E(29, 51, 27, 40)] : [E(27, (97 - WEIGHT) / 2, 27, (73 - WEIGHT) / 2), 'M1 89 H53'];
if (text) {
  Object.assign(G, LOWER);
  for (const ch of 'àâäçèéêëîïñôöùûüÀÂÇÈÉÊËÎÏÑÔÖÙÛÜ') {
    const [base, accent] = ch.normalize('NFD');
    const middle = { i: 5, c: 21, C: 29, I: 4, E: 22, u: 22 }[base] ?? (base === base.toUpperCase() ? 29 : 21);
    G[ch] = [...(base === 'i' ? LOWER.i.slice(0, 1) : G[base]), ...ACCENTS[accent](middle, base === base.toUpperCase() ? 14 : 40)];
  }
}

/** One stroke as points, with curves flattened, and which points are corners. */
function flatten(d) {
  const lines = [];
  let p = [];
  let x = 0;
  let y = 0;
  for (const [, c, args] of d.matchAll(/([MLHVQ])([^MLHVQ]*)/g)) {
    const v = args.trim().split(/[\s,]+/).map(Number);
    if (c === 'M') {
      if (p.length) lines.push(p);
      [x, y] = v;
      p = [[x, y]];
    } else if (c === 'Q') {
      for (let i = 1; i <= 20; i++) {
        const t = i / 20;
        const u = 1 - t;
        p.push([u * u * x + 2 * u * t * v[0] + t * t * v[2], u * u * y + 2 * u * t * v[1] + t * t * v[3]]);
      }
      [x, y] = [v[2], v[3]];
    } else {
      [x, y] = c === 'L' ? v : c === 'H' ? [v[0], y] : [x, v[0]];
      p.push([x, y]);
    }
  }
  return [...lines, p];
}

const toSegment = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

/**
 * A stroke that ends on another is drawn back a little, so its round end sits
 * inside the other stroke. Ending exactly on it put two edges on one line,
 * which antialiasing draws twice: a small bump at every join.
 */
function tuck(lines) {
  for (const p of lines) {
    for (const end of [0, 1]) {
      const at = end ? p.length - 1 : 0;
      const next = p[end ? at - 1 : 1];
      const onto = lines.some((q) => q !== p && q.slice(1).some((b, i) => toSegment(p[at], q[i], b) < 1.5));
      const l = Math.hypot(next[0] - p[at][0], next[1] - p[at][1]);
      if (onto && l > 6) p[at] = [p[at][0] + ((next[0] - p[at][0]) / l) * 1.6, p[at][1] + ((next[1] - p[at][1]) / l) * 1.6];
    }
  }
}

/** The outline of one stroke as a single contour: round ends, round outer corners, sharp inner ones. */
function stroke(p) {
  const out = [];
  const arc = ([x, y], from, turn, n) => {
    for (let i = 0; i <= n; i++) out.push([x + r * Math.cos(from + (turn * i) / n), y + r * Math.sin(from + (turn * i) / n)]);
  };
  const side = (q) => {
    for (let i = 0; i < q.length - 1; i++) {
      const a = Math.atan2(q[i + 1][1] - q[i][1], q[i + 1][0] - q[i][0]);
      if (i === 0) {
        out.push([q[0][0] + r * Math.cos(a - Math.PI / 2), q[0][1] + r * Math.sin(a - Math.PI / 2)]);
      } else {
        const b = Math.atan2(q[i][1] - q[i - 1][1], q[i][0] - q[i - 1][0]);
        const turn = Math.atan2(Math.sin(a - b), Math.cos(a - b));
        if (turn > 0.3) arc(q[i], b - Math.PI / 2, turn, Math.ceil(turn / 0.16));
        else {
          const k = r / Math.cos(turn / 2);
          out.push([q[i][0] + k * Math.cos(b + turn / 2 - Math.PI / 2), q[i][1] + k * Math.sin(b + turn / 2 - Math.PI / 2)]);
        }
      }
      if (i === q.length - 2) arc(q[i + 1], a - Math.PI / 2, Math.PI, 20);
    }
  };
  side(p);
  side([...p].reverse());
  return out;
}

const ring = ({ cx, cy, rx, ry }) => {
  const at = (s) =>
    Array.from({ length: 72 }, (_, i) => {
      const t = (i / 72) * 2 * Math.PI;
      const nx = Math.cos(t) / rx;
      const ny = Math.sin(t) / ry;
      const l = Math.hypot(nx, ny);
      return [cx + rx * Math.cos(t) + (s * r * nx) / l, cy + ry * Math.sin(t) + (s * r * ny) / l];
    });
  return [at(1), at(-1).reverse()];
};

function contours(parts) {
  const lines = parts.filter((s) => typeof s === 'string').flatMap(flatten);
  tuck(lines);
  return [...parts.filter((s) => typeof s !== 'string').flatMap(ring), ...lines.map(stroke)];
}

function build() {
  const chars = Object.keys(G).sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
  const glyphs = [{ c: [], adv: 1000 }, { c: [], adv: Math.round(30 * SCALE) }];
  const cmap = new Map([[32, 1], [160, 1]]);
  for (const ch of chars) {
    let c = contours(G[ch]); const xs = c.flat().map((p) => p[0]); let lo = Math.min(...xs), hi = Math.max(...xs);
    let sb = text ? 5 : 4.5, adv = hi - lo + 2 * sb, dx = sb - lo;
    if (/\d/.test(ch)) { adv = 64; dx = (64 - (hi - lo)) / 2 - lo; }
    c = c.map((k) => { const q = k.map(([x, y]) => [Math.round((x + dx) * SCALE), Math.round((BASE - y) * SCALE)]); return q.filter((p, i) => { const o = q[(i + 1) % q.length]; return p[0] !== o[0] || p[1] !== o[1]; }); });
    cmap.set(ch.codePointAt(0), glyphs.length); if (!text && /[A-Z]/.test(ch)) cmap.set(ch.toLowerCase().charCodeAt(0), glyphs.length);
    glyphs.push({ c, adv: Math.round(adv * SCALE), ch });
  }
  const id = (ch) => cmap.get(ch.codePointAt(0));
  const glyf = B(), loca = B(), hmtx = B(); let mp = 0, mc = 0, X0 = 1e4, Y0 = 1e4, X1 = -1e4, Y1 = -1e4;
  for (const g of glyphs) {
    loca.u32(glyf.a.length); const f = g.c.flat(); let lsb = 0;
    if (f.length) {
      const x0 = Math.min(...f.map((p) => p[0])), x1 = Math.max(...f.map((p) => p[0])), y0 = Math.min(...f.map((p) => p[1])), y1 = Math.max(...f.map((p) => p[1]));
      lsb = x0; X0 = Math.min(X0, x0); X1 = Math.max(X1, x1); Y0 = Math.min(Y0, y0); Y1 = Math.max(Y1, y1); mp = Math.max(mp, f.length); mc = Math.max(mc, g.c.length);
      glyf.u16(g.c.length).u16(x0).u16(y0).u16(x1).u16(y1); let e = -1; for (const k of g.c) glyf.u16((e += k.length)); glyf.u16(0);
      f.forEach((_, i) => glyf.u8(i ? 1 : 0x41)); // 0x40: contours overlap
      let p = 0; for (const q of f) { glyf.u16(q[0] - p); p = q[0]; } p = 0; for (const q of f) { glyf.u16(q[1] - p); p = q[1]; }
      while (glyf.a.length % 4) glyf.u8(0);
    }
    hmtx.u16(g.adv).u16(lsb);
  }
  loca.u32(glyf.a.length);
  const codes = [...cmap].sort((a, b) => a[0] - b[0]); const cm = B(); const n = codes.length + 1; const p2 = 2 ** Math.floor(Math.log2(n));
  cm.u16(0).u16(1).u16(3).u16(1).u32(12).u16(4).u16(16 + 8 * n).u16(0).u16(2 * n).u16(2 * p2).u16(Math.log2(p2)).u16(2 * (n - p2));
  codes.forEach(([c]) => cm.u16(c)); cm.u16(65535).u16(0); codes.forEach(([c]) => cm.u16(c)); cm.u16(65535); codes.forEach(([c, g]) => cm.u16(g - c)); cm.u16(1); for (let i = 0; i < n; i++) cm.u16(0);
  const pairs = Object.entries(KERN).map(([k, v]) => [id(k[0]), id(k[1]), Math.round(v * SCALE)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const kn = pairs.length, kp = 2 ** Math.floor(Math.log2(kn)), kern = B(); kern.u16(0).u16(1).u16(0).u16(14 + 6 * kn).u16(1).u16(kn).u16(6 * kp).u16(Math.log2(kp)).u16(6 * (kn - kp)); pairs.forEach((p) => p.forEach((v) => kern.u16(v)));
  const names = [[1, family], [2, 'Regular'], [4, family], [6, family.replaceAll(' ', '')]], name = B(), str = B(), rec = [];
  for (const [i, t] of names) { rec.push([3, 1, 1033, i, t.length * 2, str.a.length]); for (const c of t) str.u16(c.charCodeAt(0)); }
  name.u16(0).u16(rec.length).u16(6 + 12 * rec.length); rec.flat().forEach((v) => name.u16(v)); name.a.push(...str.a);
  const asc = 1640, desc = -360, head = B().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(3).u16(EM).u32(0).u32(0).u32(0).u32(0).u16(X0).u16(Y0).u16(X1).u16(Y1).u16(0).u16(8).u16(2).u16(1).u16(0);
  const hhea = B().u32(0x10000).u16(asc).u16(desc).u16(0).u16(Math.max(...glyphs.map((g) => g.adv))).u16(0).u16(0).u16(X1).u16(1); for (let i = 0; i < 7; i++) hhea.u16(0); hhea.u16(glyphs.length);
  const maxp = B().u32(0x10000).u16(glyphs.length).u16(mp).u16(mc).u16(0).u16(0).u16(2); for (let i = 0; i < 8; i++) maxp.u16(0);
  const os2 = B().u16(4).u16(960).u16(400).u16(5).u16(0); for (let i = 0; i < 11; i++) os2.u16(0); for (let i = 0; i < 10; i++) os2.u8(0); os2.u32(3).u32(0).u32(0).u32(0).s('KNTT').u16(0x40).u16(32).u16(0x2019).u16(asc).u16(desc).u16(0).u16(1800).u16(400).u32(1).u32(0).u16(1400).u16(1400).u16(0).u16(32).u16(2);
  const post = B().u32(0x30000).u32(0).u16(-100).u16(50).u32(0).u32(0).u32(0).u32(0).u32(0);
  const T = { 'OS/2': os2, cmap: cm, glyf, head, hhea, hmtx, kern, loca, maxp, name, post }, keys = Object.keys(T).sort((a, b) => (a < b ? -1 : 1));
  return woff2(T, keys);
}

return build();
}

/** The tables as WOFF2 with none of its optional transforms, so Node's own brotli is all it takes. */
function woff2(T, keys) {
  const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern'];
  const pad = (n) => Math.ceil(n / 4) * 4;
  const sum = (a) => { let s = 0; for (let i = 0; i < a.length; i += 4) s = (s + (a[i] || 0) * 16777216 + ((a[i + 1] || 0) << 16) + ((a[i + 2] || 0) << 8) + (a[i + 3] || 0)) % 4294967296; return s; };
  // The whole-font checksum lives in head, and covers the plain TrueType layout.
  const n = keys.length;
  const p2 = 2 ** Math.floor(Math.log2(n));
  const dir = B().u32(0x10000).u16(n).u16(16 * p2).u16(Math.log2(p2)).u16(16 * (n - p2));
  let off = 12 + 16 * n;
  let total = 0;
  for (const k of keys) { dir.s(k).u32(sum(T[k].a)).u32(off).u32(T[k].a.length); off += pad(T[k].a.length); total += sum(T[k].a); }
  const adjust = (0xb1b0afba - ((total + sum(dir.a)) % 4294967296) + 4294967296) % 4294967296;
  T.head.a.splice(8, 4, ...B().u32(adjust).a);

  const base128 = (v) => { const o = [v & 127]; while ((v = Math.floor(v / 128))) o.unshift((v & 127) | 128); return o; };
  const table = keys.flatMap((k) => [KNOWN.indexOf(k) | (k === 'glyf' || k === 'loca' ? 0xc0 : 0), ...base128(T[k].a.length)]);
  const data = brotliCompressSync(Buffer.from(keys.flatMap((k) => T[k].a)));
  const size = pad(48 + table.length + data.length);
  const head = B().s('wOF2').u32(0x10000).u32(size).u16(n).u16(0).u32(off).u32(data.length).u16(1).u16(0);
  for (let i = 0; i < 5; i++) head.u32(0);
  const file = Buffer.alloc(size);
  Buffer.from([...head.a, ...table]).copy(file);
  data.copy(file, 48 + table.length);
  return file;
}

for (const [file, weight, family, text] of [
  ['KnottLettering', 10.5, 'Knott Lettering', false],
  ['KnottLetteringHeavy', 13, 'Knott Lettering Heavy', false],
  ['KnottText', 9.6, 'Knott Text', true],
  ['KnottTextBold', 12, 'Knott Text Bold', true],
]) {
  const out = draw(weight, family, text);
  writeFileSync(new URL(`../../public/fonts/${file}.woff2`, import.meta.url), out);
  console.log(`${file}.woff2, ${(out.length / 1024).toFixed(1)} KB`);
}
