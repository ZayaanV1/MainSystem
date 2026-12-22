/**
 * The Knott wordmark, lettered rather than typeset: one even stroke with
 * rounded ends and small hooks on the K, N and Ts, after the Northwest manner,
 * with the O raised over a bar the way a numero sign is, since KNOTT holds an
 * N-O. Drawn here so it needs no font file or licence, and so it is the same
 * in every theme. It strokes in currentColor.
 */
const VIEWBOX = '-6 0 348 100';
const STROKES = [
  'M6 12 V90 M0 12 H8',
  'M6 60 L46 13 Q48 10 53 11',
  'M22 41 L47 85 Q50 91 56 90',
  'M64 13 Q72 9 73 18 V90',
  'M73 15 L116 87',
  'M116 90 V12',
  'M131 89 H183',
  'M198 22 V12 H260 V22',
  'M229 12 V90',
  'M270 22 V12 H332 V22',
  'M301 12 V90',
];
/** The raised O: cx, cy, rx, ry. */
const O = [157, 44, 27, 32] as const;

export function KnotWordmark({ className, weight = 7 }: { className?: string; weight?: number }) {
  return (
    <svg
      className={className}
      viewBox={VIEWBOX}
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {STROKES.map((d) => (
        <path key={d} d={d} />
      ))}
      <ellipse cx={O[0]} cy={O[1]} rx={O[2]} ry={O[3]} />
    </svg>
  );
}
