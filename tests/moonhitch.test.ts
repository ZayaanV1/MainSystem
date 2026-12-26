import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

/** Moonhitch, the optional title font: licensed, never installed for everyone, and still aimed at real classes. */
const css = readFileSync('src/styles/moonhitch.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the Moonhitch title font', () => {
  it('ships its licence beside it', () => {
    expect(existsSync('public/fonts/Moonhitch-var.woff2')).toBe(true);
    expect(readFileSync('public/fonts/Moonhitch-OFL.txt', 'utf8')).toMatch(/SIL Open Font License, Version 1\.1/);
  });

  it('is left out of the install, so only people who see it download it', () => {
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("'**/fonts/Moonhitch-*.woff2'");
  });

  it('names only classes that another stylesheet still defines', () => {
    const others = ['src/index.css', ...readdirSync('src/styles').filter((f) => f !== 'moonhitch.css').map((f) => `src/styles/${f}`)]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const named = [...new Set([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]))].filter((c) => c !== 'woff2' && c !== 'title-sample');
    expect(named.length).toBeGreaterThan(20);
    const gone = named.filter((c) => !others.includes(`.${c}`) && !others.includes(`@utility ${c} `));
    expect(gone).toEqual([]);
  });

  it('changes nothing until it is chosen', () => {
    const rules = [...css.replace(/@font-face\s*\{[^}]*\}/, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((r) => !r.startsWith('@'));
    expect(rules.filter((r) => !r.includes("[data-titles='moonhitch']") && !r.startsWith('.title-sample'))).toEqual([]);
  });
});
