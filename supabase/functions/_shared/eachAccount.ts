/**
 * One account's share of a scheduled pass, run so that a failure stays with
 * that account.
 *
 * dispatch walks every account in one loop per pass (digest, weekly review,
 * escalations and reminders). Before this, anything one account threw, such
 * as a timezone Intl cannot read or a row a builder did not expect, ended the
 * whole run, and every account after it lost its digest that tick. The
 * 13 Dec 2026 audit found it; check-in already isolated accounts this way.
 *
 * The failure is logged and reported in the run's results, and the pass goes
 * on to the next account. The next tick tries the failed account again.
 */
export async function forEachAccount<T extends { user_id: string }>(
  rows: readonly T[],
  pass: string,
  results: unknown[],
  run: (row: T) => Promise<void>,
): Promise<void> {
  for (const row of rows) {
    try {
      await run(row);
    } catch (e) {
      console.error(`[dispatch] ${pass} failed for ${row.user_id.slice(0, 8)}`, e);
      results.push({ user: row.user_id, pass, error: e instanceof Error ? e.message : String(e) });
    }
  }
}
