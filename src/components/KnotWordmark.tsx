/**
 * The Knot wordmark, lettered rather than typeset: one even stroke with
 * rounded ends and small hooks on the K, N and T, after the Northwest manner,
 * with the O raised over a bar the way a numero sign is, since KNOT holds an
 * N-O. Drawn here so it needs no font file or licence, and so it is the same
 * in every theme. It strokes in currentColor.
 */
export function KnotWordmark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="-6 0 276 100" aria-hidden fill="none" stroke="currentColor" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 12 V90 M0 12 H8" />
      <path d="M6 60 L46 13 Q48 10 53 11" />
      <path d="M22 41 L47 85 Q50 91 56 90" />
      <path d="M64 13 Q72 9 73 18 V90" />
      <path d="M73 15 L116 87" />
      <path d="M116 90 V12" />
      <ellipse cx="157" cy="44" rx="27" ry="32" />
      <path d="M131 89 H183" />
      <path d="M198 22 V12 H260 V22" />
      <path d="M229 12 V90" />
    </svg>
  );
}
