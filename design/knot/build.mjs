// The Knot mark, from one curve: the app icons (Paper is the live one, Tricolour
// is kept as the alternate) and the boot loader written into index.html.
// Also writes public/favicon.svg, public/icons/*.png and the iOS shell's AppIcon.
// Run: node design/knot/build.mjs, then npx @tauri-apps/cli@2 icon design/knot/icon-paper.png -o src-tauri/icons
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { N, P, OVER, UNDER, TIP, path } from './geometry.mjs';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const OUT = new URL('.', import.meta.url).pathname;
const INDEX = new URL('../../index.html', import.meta.url);

// The icon is a picture, not UI: its colours are the token values, frozen at the
// moment of export, because an .icns cannot read a CSS variable.
const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const tok = (name) => { const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(tokens); if (!m) throw new Error(`tokens.css has no --${name}`); return m[1]; };
const C = { ink: tok('ink-900'), inkTop: tok('ink-700'), ember: tok('accent'), emberLit: tok('accent-lit'), emberDeep: tok('accent-deep'), cream: tok('text-hi'), teal: tok('accent-2-lit') };
// Paper is the light palette's ground and text, read from the light block.
const light = tokens.slice(tokens.indexOf(":root[data-theme='light'] {"));
C.paper = /--ink-900:\s*(#[0-9a-fA-F]{6})/.exec(light)[1];
C.paperDeep = /--ink-600:\s*(#[0-9a-fA-F]{6})/.exec(light)[1];
C.paperInk = /--text-hi:\s*(#[0-9a-fA-F]{6})/.exec(light)[1];

const W = 72;
const lobeOf = (k) => (UNDER.filter((u) => u <= ((k % N) + N) % N).length + 2) % 3;
const segs = (thin = (d) => d) => UNDER.map((a, n) => { const b = n + 1 < UNDER.length ? UNDER[n + 1] : UNDER[0] + N; return { d: thin(path(a, b + 2)), lobe: lobeOf(a + 5) }; });
const overs = (thin = (d) => d) => OVER.map((k) => ({ gap: thin(path(k - 22, k + 22)), d: thin(path(k - 60, k + 60)), lobe: lobeOf(k) }));

// shape 'mac': the macOS tile, a rounded body on a transparent margin with a shadow.
// 'bleed': full-bleed square for iOS and Android masks, which cut their own corners;
// the knot stays inside the maskable safe circle (radius 40%).
// 'tab': a rounded tile filling the canvas, thinned, for the favicon and sidebar mark.
function icon(id, { top, bottom, ground, lobes, rim }, shape = 'mac') {
  const thin = shape === 'tab' ? (d) => d.split(' L').filter((_, n) => n % 4 === 0).map((p) => p.replace(/(\d+)\.\d+/g, '$1')).join(' L') : (d) => d;
  const art = segs(thin).map((s) => `<path d="${s.d}" stroke="${lobes[s.lobe]}"/>`).join('') +
    overs(thin).map((o) => `<path d="${o.gap}" stroke="${ground}" stroke-opacity=".85" stroke-width="${W + 32}"/><path d="${o.d}" stroke="${lobes[o.lobe]}"/>`).join('');
  const knot = `<g fill="none" stroke-width="${W}" stroke-linejoin="round">${art}</g>`;
  if (shape !== 'mac') {
    const rx = shape === 'tab' ? 230 : 0;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs>
<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>
<rect width="1024" height="1024" rx="${rx}" fill="url(#${id}b)"/><g transform="translate(512 512) scale(1.12) translate(-512 -512)">${knot}</g></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs>
<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
<linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${0.16 * rim}"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="${id}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${0.45 * rim}"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".14"/></linearGradient>
<filter id="${id}d" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity=".35"/></filter>
<clipPath id="${id}c"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath></defs>
<rect x="100" y="100" width="824" height="824" rx="185" fill="url(#${id}b)" filter="url(#${id}d)"/>
<g clip-path="url(#${id}c)">${knot}<rect x="100" y="100" width="824" height="824" fill="url(#${id}s)"/></g>
<rect x="102" y="102" width="820" height="820" rx="183" fill="none" stroke="url(#${id}r)" stroke-width="4"/></svg>`;
}

const PAPER = { top: C.paper, bottom: C.paperDeep, ground: C.paper, lobes: [C.paperInk, C.paperInk, C.paperInk], rim: 0.6 };
const TRICOLOUR = { top: C.inkTop, bottom: C.ink, ground: C.ink, lobes: [C.ember, C.cream, C.teal], rim: 1 };
const icons = { 'icon-paper': icon('p', PAPER), 'icon-tricolour': icon('t', TRICOLOUR) };
// The web app's icons. Swap PAPER for TRICOLOUR here to change the live mark.
const LIVE = PAPER;
const ROOT = new URL('../../', import.meta.url).pathname;
const webIcons = [
  ['public/icons/apple-touch-icon.png', icon('w', LIVE, 'bleed'), 180],
  ['public/icons/icon-maskable-512.png', icon('w', LIVE, 'bleed'), 512],
  ['public/icons/icon-192.png', icon('w', LIVE, 'tab'), 192],
  ['public/icons/icon-512.png', icon('w', LIVE, 'tab'), 512],
  // The optional native iPhone shell; iOS wants it opaque and cuts its own corners.
  ['ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', icon('w', LIVE, 'bleed'), 1024],
];
writeFileSync(`${ROOT}public/favicon.svg`, icon('f', LIVE, 'tab'));

// Boot loader: no colours of its own; boot.css paints it from the tokens, so it
// follows the scheme and the light/dark mode the pre-paint script already set.
function bootMarkup() {
  const thin = (d) => d.split(' L').filter((_, n) => n % 6 === 0).map((p) => p.replace(/(\d+)\.\d/g, '$1')).join(' L');
  const xs = P.map((q) => q[0]), ys = P.map((q) => q[1]), pad = 60;
  const vb = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad].map(Math.round).join(' ');
  const loop = thin(path(0, N - 1)) + ' Z';
  const trail = [[26, 1], [22, 0.55], [18, 0.35], [14, 0.2], [10, 0.1]].map(([r, o], n) =>
    `<circle class="${n ? 'boot-trail' : 'boot-dot'}" r="${r}" fill-opacity="${o}"><animateMotion dur="2.6s" begin="-${(n * 0.07).toFixed(2)}s" repeatCount="indefinite"><mpath href="#boot-loop"/></animateMotion></circle>`).reverse().join('');
  return `<div class="boot" role="status" aria-label="Loading"><svg viewBox="${vb}" aria-hidden="true"><defs><path id="boot-loop" d="${loop}"/></defs>` +
    `<g fill="none" stroke-width="${W}" stroke-linejoin="round">${segs(thin).map((s) => `<path class="boot-k${s.lobe}" d="${s.d}"/>`).join('')}</g>` +
    `<g class="boot-moving">${trail}</g><circle class="boot-dot boot-still" cx="${Math.round(TIP[0])}" cy="${Math.round(TIP[1])}" r="26"/>` +
    `<g fill="none" stroke-width="${W}">${overs(thin).map((o) => `<path class="boot-gap" stroke-width="${W + 32}" d="${o.gap}"/><path class="boot-k${o.lobe}" d="${o.d}"/>`).join('')}</g></svg></div>`;
}

const html = readFileSync(INDEX, 'utf8');
const re = /<div id="root">[\s\S]*?<\/div>\n    <script type="module"/;
if (!re.test(html)) throw new Error('index.html: could not find <div id="root"> before the module script');
writeFileSync(INDEX, html.replace(re, `<div id="root"><!-- knot boot loader: generated by design/knot/build.mjs; React replaces it on mount -->${bootMarkup()}</div>\n    <script type="module"`));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
for (const [name, svg] of Object.entries(icons)) {
  writeFileSync(`${OUT}${name}.svg`, svg);
  await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
  await page.screenshot({ path: `${OUT}${name}.png`, omitBackground: true, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
}
for (const [file, svg, px] of webIcons) {
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<body style="margin:0;background:transparent">${svg.replace('width="1024" height="1024"', `width="${px}" height="${px}"`)}</body>`);
  await page.screenshot({ path: `${ROOT}${file}`, omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
}
await browser.close();
console.log('icons and boot loader written');
