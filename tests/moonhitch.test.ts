import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

/** Moonhitch, a choice for titles in Settings > Fonts: licensed, fetched only when used, and out of the way of themes with their own face. */
describe('the Moonhitch title font', () => {
  it('ships its licence beside it', () => {
    expect(existsSync('public/fonts/Moonhitch-var.woff2')).toBe(true);
    expect(readFileSync('public/fonts/Moonhitch-OFL.txt', 'utf8')).toMatch(/SIL Open Font License, Version 1\.1/);
  });

  it('is left out of the install, so only people who see it download it', () => {
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("'**/fonts/Moonhitch-*.woff2'");
  });

  it('yields to a scheme or theme with a typeface of its own', () => {
    // Equal specificity: whichever block comes later wins, so the order is the rule.
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    const chosen = tokens.indexOf(":root[data-titles='moonhitch']");
    const own = tokens.indexOf(":root:is([data-skin='letterpress'], [data-skin='instrument'], [data-skin='fjord'], [data-skin='contrast']");
    expect(chosen).toBeGreaterThan(-1);
    expect(own).toBeGreaterThan(chosen);
  });
});
