/*
 * The Knott wordmark: K, N, a raised O over its bar, and two Ts, drawn as
 * single strokes in the current colour so it takes the theme's ink. Renamed
 * from Knot to Knott on 17 Dec 2026; the second T repeats the first one
 * 74 units to the right, so the letters keep their spacing.
 */
const KNOT_VIEWBOX = '-6 0 344 100';

const KNOT_STROKES = [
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

const KNOT_O = [157, 44, 27, 32] as const;

export function KnotWordmark({ className }: { className?: string }) {
  const [cx, cy, rx, ry] = KNOT_O;
  return (
    <svg
      className={className}
      viewBox={KNOT_VIEWBOX}
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {KNOT_STROKES.map((d) => (
        <path key={d} d={d} />
      ))}
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} />
    </svg>
  );
}
