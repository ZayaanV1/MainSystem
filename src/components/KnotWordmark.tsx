/**
 * The Knott wordmark, lettered rather than typeset: one even stroke with
 * rounded ends and small hooks on the K, N and T, after the Northwest manner,
 * with the O raised over a bar the way a numero sign is, since KNOTT holds an
 * N-O. The second T, added for the rename to Knott on 17 Dec 2026, repeats
 * the first 74 units to the right. Drawn here so it needs no font file or licence, and so it is the same
 * in every theme. It strokes in currentColor.
 *
 * The strokes are exported so the welcome page's footer can sample the same
 * letters into dust, rather than keeping a second copy that could drift.
 */
export const KNOT_VIEWBOX = '-6 0 344 100';
export const KNOT_STROKES = [
  'M6 12 V90 M0 12 H8',
  'M6 60 L46 13 Q48 10 53 11',
  'M22 41 L47 85 Q50 91 56 90',
  'M64 13 Q72 9 73 18 V90',
  'M73 15 L116 87',
  'M116 90 V12',
  'M131 89 H183',
  'M198 22 V12 H260 V22',
  'M229 12 V90',
  'M272 22 V12 H334 V22',
  'M303 12 V90',
];
/** The raised O: cx, cy, rx, ry. */
export const KNOT_O = [157, 44, 27, 32] as const;

export function KnotWordmark({ className, weight = 7 }: { className?: string; weight?: number }) {
  return (
    <svg
      className={className}
      viewBox={KNOT_VIEWBOX}
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {KNOT_STROKES.map((d) => (
        <path key={d} d={d} />
      ))}
      <ellipse cx={KNOT_O[0]} cy={KNOT_O[1]} rx={KNOT_O[2]} ry={KNOT_O[3]} />
    </svg>
  );
}
