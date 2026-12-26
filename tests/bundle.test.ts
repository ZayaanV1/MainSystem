import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BREAKDOWN_INSTRUCTION } from '../supabase/functions/_shared/breakdown.ts';
import { CHAT_INSTRUCTION } from '../supabase/functions/_shared/chat.ts';
import { GUIDE_INSTRUCTION } from '../supabase/functions/_shared/guide.ts';
import { LESSON_INSTRUCTION } from '../supabase/functions/_shared/lesson.ts';
import { MORNING_INSTRUCTION } from '../supabase/functions/_shared/morning.ts';
import { SUMMARY_INSTRUCTION } from '../supabase/functions/_shared/summary.ts';
import { SYLLABUS_INSTRUCTION } from '../supabase/functions/_shared/syllabus.ts';

/**
 * What the build hands to a browser.
 *
 * The rest of the suite reads the source, and the source can be right while
 * the bundle is not: the design specimen was guarded where it is rendered and
 * was still built, shipped and precached by every install. These read dist/.
 *
 * `npm run check` builds first, so CI always has one. Without a build there is
 * nothing to check, and the suite reports skipped rather than passed.
 */
const DIST = 'dist';

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const built = existsSync(join(DIST, 'index.html'));
const all = built ? files(DIST) : [];
const code = all.filter((f) => /\.(js|css|html)$/.test(f)).map((f) => ({ file: f, text: readFileSync(f, 'utf8') }));

/** The built files that match. Names only, so a failure is readable. */
const holding = (re: RegExp) => code.filter(({ text }) => re.test(text)).map(({ file }) => file);

describe.skipIf(!built)('the production bundle', () => {
  it('has something in it', () => {
    // Guards the guard: an empty walk would make everything below pass.
    expect(code.length).toBeGreaterThan(20);
    expect(holding(/\/functions\/v1\//)).not.toEqual([]);
  });

  it('carries no source maps', () => {
    expect(all.filter((f) => f.endsWith('.map'))).toEqual([]);
    // pdf.js arrives already built, so its worker is not ours to check.
    expect(holding(/^\/\/# sourceMappingURL=/m).filter((f) => !f.includes('pdf.worker'))).toEqual([]);
  });

  it('leaves the development specimen out', () => {
    expect(all.filter((f) => f.includes('Specimen'))).toEqual([]);
  });

  it('keeps the server\'s instructions to a model on the server', () => {
    // src/ takes types and helpers from the same files these live in, so one
    // import too many is all it would take to ship them.
    const instructions = {
      BREAKDOWN_INSTRUCTION, CHAT_INSTRUCTION, GUIDE_INSTRUCTION, LESSON_INSTRUCTION,
      MORNING_INSTRUCTION, SUMMARY_INSTRUCTION, SYLLABUS_INSTRUCTION,
    };
    const shipped: string[] = [];
    for (const [name, text] of Object.entries(instructions)) {
      expect(text.length).toBeGreaterThan(200);
      // Overlapping windows, because the source is a list of lines and a
      // window across a join would never be found.
      const windows: string[] = [];
      for (let i = 0; i + 40 <= text.length; i += 20) windows.push(text.slice(i, i + 40));
      for (const { file, text: js } of code) if (windows.some((w) => js.includes(w))) shipped.push(`${name} in ${file}`);
    }
    expect(shipped).toEqual([]);
  });

  it('carries no secret key', () => {
    expect(
      holding(/\bsb_secret_[A-Za-z0-9_-]{10}|\bsk-ant-[A-Za-z0-9_-]{10}|\bgsk_[A-Za-z0-9]{20}|\bAIza[A-Za-z0-9_-]{35}|\bGOCSPX-[A-Za-z0-9_-]{10}|BEGIN [A-Z ]*PRIVATE KEY/),
    ).toEqual([]);
  });
});
