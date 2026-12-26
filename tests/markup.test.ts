import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Structural guards on the markup itself.
 *
 * These exist because the same bug arrived twice in one evening from two
 * different components, and neither time was it visible: a button inside a
 * form with no `type` defaults to submit, so "Delete" saved, "Remove from
 * list" saved, and tapping a date shortcut submitted the form. Every one of
 * them did the opposite of its label, silently and without an error anywhere.
 *
 * A grep is a poor substitute for a type system, but this particular hole is
 * not one the type system can see.
 */

function sourceFiles(dir: string, ext: string[]): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full, ext);
    return ext.some((e) => entry.name.endsWith(e)) ? [full] : [];
  });
}

const MARKUP = sourceFiles('src', ['.tsx']);

// Colour is checked across .ts as well: a helper that returns a colour string
// would bypass the rule just as effectively as a component that inlines one.
const ALL_SOURCE = sourceFiles('src', ['.tsx', '.ts']).filter((f) => !f.endsWith('.test.ts'));

describe('every button declares its type', () => {
  it('finds files to check at all', () => {
    // Guards the guard: a broken walk would make everything below pass.
    expect(MARKUP.length).toBeGreaterThan(8);
    expect(ALL_SOURCE.length).toBeGreaterThan(MARKUP.length);
  });

  it('leaves no <button> defaulting to submit', () => {
    const offenders: string[] = [];

    for (const file of MARKUP) {
      const source = readFileSync(file, 'utf8');
      const openingTag = /<button\b([\s\S]*?)>/g;
      let match: RegExpExecArray | null;

      while ((match = openingTag.exec(source))) {
        if (/\btype=/.test(match[1])) continue;
        const line = source.slice(0, match.index).split('\n').length;
        offenders.push(`${file}:${line}`);
      }
    }

    expect(offenders, `add type="button" (or type="submit") at:\n${offenders.join('\n')}`).toEqual(
      [],
    );
  });
});

describe('the colour law holds in the markup', () => {
  it('writes no colour value outside tokens.css', () => {
    // The single rule that keeps a seven-phase build from looking like seven
    // apps. Components reference tokens; they never name a colour.
    const offenders: string[] = [];

    for (const file of ALL_SOURCE) {
      const source = readFileSync(file, 'utf8');

      for (const [i, line] of source.split('\n').entries()) {
        if (/#[0-9a-fA-F]{3,8}\b/.test(line) && !line.includes('//')) {
          offenders.push(`${file}:${i + 1} — hex literal`);
        }
        if (/\b(bg|text|border|fill|stroke)-\[/.test(line)) {
          offenders.push(`${file}:${i + 1} — arbitrary Tailwind colour`);
        }
        if (/\b(rgb|rgba|hsl|hsla)\(/.test(line)) {
          offenders.push(`${file}:${i + 1} — literal colour function`);
        }
      }
    }

    expect(offenders, `colour values belong in tokens.css:\n${offenders.join('\n')}`).toEqual([]);
  });
});

/**
 * Prose is never rendered in the uppercase caption style.
 *
 * This bug has now arrived three times from three unrelated places: the
 * captured wording on the triage screen, the raw text of a food entry, and
 * every input hint in the app at once, because `Field` put its hint slot in
 * `type-caption`. The design system reserves that style for "urgency labels,
 * metadata (uppercase)"; running a sentence through it both shouts and breaks
 * the sentence-case copy rule.
 *
 * It matters most in exactly the places it is least visible. "2 OTHER THINGS
 * ARE HIDDEN. THEY KEEP." is the low-battery footer — the one screen written
 * for the worst day — and the whole point of that copy is that it does not
 * raise its voice.
 *
 * `type-note` is the correct home for small prose. Fixing an instance is not
 * fixing the class, so this fails the build instead.
 *
 * Limit worth stating: only authored text is checked. Content that is entirely
 * an interpolation is skipped, because "7:57 p.m. · ai" and "45 min" are
 * genuine metadata and belong in `type-caption`. A sentence assembled wholly
 * inside a template literal would slip through.
 */
/** Removes every balanced {...} region, leaving only authored text. */
function stripBraces(input: string): string {
  let depth = 0;
  let out = '';
  for (const ch of input) {
    if (ch === '{') depth += 1;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
    if (ch === '{' || ch === '}') out += ' ';
  }
  return out;
}

describe('prose is not rendered in the uppercase caption style', () => {
  it('leaves no sentence in type-caption', () => {
    const offenders: string[] = [];

    for (const file of MARKUP) {
      const source = readFileSync(file, 'utf8');
      const element =
        /<(\w+)[^>]*className=(?:"|\{`)[^"`]*\btype-caption\b[^"`]*(?:"|`\})[^>]*>([\s\S]*?)<\/\1>/g;

      for (const match of source.matchAll(element)) {
        const body = match[2];
        if (/<\w/.test(body)) continue; // nested elements; not a text node

        // Drop interpolations entirely: what remains is what a person wrote.
        // Braces nest — `{cond && ` · ${x}`}` — so this counts depth rather
        // than pattern-matching, which would strip the inner pair and leave
        // the outer one behind as text.
        const authored = stripBraces(body).replace(/\s+/g, ' ').trim();
        if (!authored) continue;

        const words = authored.split(' ').filter(Boolean).length;
        const endsASentence = /[a-z]\.$/.test(authored);
        const containsASentenceBreak = /[a-z]\. [A-Z]/.test(authored);

        if (words >= 5 || endsASentence || containsASentenceBreak) {
          const line = source.slice(0, match.index).split('\n').length;
          offenders.push(`${file}:${line} — ${authored}`);
        }
      }
    }

    expect(offenders, 'use type-note for prose; type-caption is for labels').toEqual([]);
  });
});

/**
 * Fixing an instance is not fixing the class.
 *
 * On 24 Aug the routes held 46 hand-written <button> elements. They had
 * already drifted — some rows were `items-center` and some `items-baseline`,
 * some had `w-full` and some did not, so a few list rows were quietly
 * narrower than the list they sat in, and none of them shared the press or
 * focus treatment that Button had gained. Twenty-nine <span> elements were
 * also wearing the ACTION style, so labels that did nothing looked exactly as
 * pressable as the controls beside them.
 *
 * Both were swept. These assertions are what stop the sweep being a one-off.
 */
describe('routes build from the kit rather than from raw markup', () => {
  const ROUTES = sourceFiles('src/routes', ['.tsx']).filter(
    // The specimen page exists to render the primitives in isolation, so it
    // is the one file allowed to reach past them.
    (f) => !f.endsWith('Specimen.tsx'),
  );

  it('finds routes to check at all', () => {
    expect(ROUTES.length).toBeGreaterThan(15);
  });

  it('never puts the action style on a <span>', () => {
    // action-chip carries a 44px floor, a border and a raised surface. On
    // something that cannot be pressed, all three are a lie. `tag` is the
    // honest form. A <label htmlFor> is genuinely interactive and may keep it.
    const offenders: string[] = [];
    for (const file of ROUTES) {
      const source = readFileSync(file, 'utf8');
      const spans = /<span\b[^<>]*className="[^"]*action-chip[^"]*"[^<>]*>/g;
      for (const m of source.matchAll(spans)) {
        offenders.push(`${file}: ${m[0].slice(0, 70)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('routes no new action-chip button around the Button component', () => {
    // The pattern this sweep removed. A raw <button className="action-chip">
    // is a Button variant="quiet" that has opted out of the press treatment,
    // the focus ring and the disabled state without saying so.
    const offenders: string[] = [];
    for (const file of ROUTES) {
      const source = readFileSync(file, 'utf8');
      const tags = /<button\b[\s\S]{0,400}?className="[^"]*action-chip[^"]*"/g;
      for (const m of source.matchAll(tags)) offenders.push(`${file}: ${m[0].slice(0, 60)}`);
    }
    expect(offenders).toEqual([]);
  });
});

describe('translucent colour is a token, never a color-mix utility', () => {
  /*
   * A Tailwind opacity modifier on a colour (bg-t-done/40) compiles to
   * color-mix with an OPAQUE fallback — the base colour at full strength. On
   * iOS 16.0 and 16.1 that fallback is what renders: the glass tab bar once
   * shipped as a solid cream slab this way, and History's partial days drew
   * the same green as complete ones. Translucency lives in tokens.css as a
   * real rgb() alpha instead.
   */
  it('puts no /NN alpha on a colour utility', () => {
    const offenders: string[] = [];
    const alpha =
      /\b(?:bg|text|border|ring|from|via|to|fill|stroke|outline|decoration|divide|placeholder|caret|accent|shadow)-(?:ink|text|t|c|accent|on|focus|white|black)[a-z0-9-]*\/\d{1,3}\b/g;

    for (const file of MARKUP) {
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(alpha)) {
        const line = source.slice(0, m.index).split('\n').length;
        offenders.push(`${file}:${line} ${m[0]}`);
      }
    }

    expect(offenders, `use a token with a real alpha instead:\n${offenders.join('\n')}`).toEqual([]);
  });
});

describe('swipes ride native scrolling', () => {
  /*
   * A swipe that moved its row from JavaScript on every pointermove lagged
   * behind the finger whenever the screen was busy, and had no momentum. Rows
   * swipe through SwipeRow, a horizontal scroll container the browser moves.
   * A component that tracks a pointer to slide something horizontally is the
   * old shape coming back.
   */
  const tracksPointer = (source: string) =>
    /onPointerMove|addEventListener\(\s*'pointermove'/.test(source) && /translate(3d|X)\(/.test(source);

  it('catches a planted pointer swipe', () => {
    expect(tracksPointer('<div onPointerMove={m} style={{ transform: `translateX(${dx}px)` }} />')).toBe(true);
    expect(tracksPointer('<SwipeRow onRight={done}>{row}</SwipeRow>')).toBe(false);
  });

  it('has no component sliding a row from pointer events', () => {
    expect(MARKUP.filter((f) => tracksPointer(readFileSync(f, 'utf8')))).toEqual([]);
  });
});

describe('labels look like labels', () => {
  it('never sets a section label in the tag style', () => {
    // The tag is a pill: a filled, rimmed shape that reads as a control. Used
    // for "Course" above a row of chips it looked like one more field to tap,
    // and it was the only label in the editor drawn that way. Labels are
    // kickers.
    const offenders: string[] = [];
    for (const file of MARKUP) {
      const source = readFileSync(file, 'utf8');
      const re = /className="tag type-label"/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(source))) {
        offenders.push(`${file}:${source.slice(0, match.index).split('\n').length}`);
      }
    }
    expect(offenders, `use className="kicker" for a label at:\n${offenders.join('\n')}`).toEqual([]);
  });
});

describe('the Knott lettering', () => {
  // Capitals only and no accents, so a title that shows what a person typed
  // must step out of it.
  it('is never used for a title a person typed', () => {
    const typed = /<h1 className="page-title"[^>]*>\s*\{(?:work|course|state|item)\b/;
    const routes = readdirSync('src/routes').filter((f) => f.endsWith('.tsx'));
    expect(routes.filter((f) => typed.test(readFileSync(`src/routes/${f}`, 'utf8')))).toEqual([]);
    for (const f of ['WorkPage', 'CoursePage']) {
      expect(readFileSync(`src/routes/${f}.tsx`, 'utf8')).toContain('page-title page-title-words');
    }
  });
});
