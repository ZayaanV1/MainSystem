import { useState } from 'react';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Sheet } from '../components/Sheet';
import { deleteSeries, extendSeries, fillSeriesGaps, setSeriesActive, type Course, type SeriesSummary } from '../lib/planner';
import { describeSeries, MAX_INSTANCES } from '../../supabase/functions/_shared/series';
import { formatDay, todayKey } from '../lib/time';

/**
 * One repeating pattern, and what to do about it.
 *
 * Repeating work is the highest-leverage capture in the app and the hardest to
 * undo: one tap creates up to two hundred rows. A feature you cannot reverse
 * is one people stop using after the first time it goes wrong.
 *
 * No full editor. Changing the weekday of a live series would mean deleting
 * instances that may already be done and regenerating around them, and there
 * is no answer to "what happens to the lab you finished on the old Tuesday"
 * that is not a guess. Ending the pattern and starting a new one is explicit
 * and loses nothing.
 *
 * No count of what you missed. How many exist and how many are done are facts
 * about a term; "you missed 3" is a score, and rule 3 rules it out.
 */
export function SeriesSheet({
  item,
  course,
  userId,
  onClose,
  onChanged,
}: {
  item: SeriesSummary;
  course: Course | undefined;
  userId: string;
  onClose: () => void;
  /** Something was written: the lists reload. */
  onChanged: () => void;
}) {
  const { series, missing } = item;
  const [until, setUntil] = useState(series.until_day);
  const [deleting, setDeleting] = useState(false);
  const [alsoRemove, setAlsoRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const moved = until !== '' && until !== series.until_day;

  async function run(write: () => Promise<{ error: string | null }>) {
    setBusy(true);
    setError(null);
    const r = await write();
    setBusy(false);
    if (r.error) {
      setError(r.error);
      return;
    }
    onChanged();
    onClose();
  }

  return (
    <Sheet open onClose={onClose} title={series.title}>
      <div className="flex flex-col gap-5">
        <p className="type-body text-text-mid">
          {describeSeries(series)}
          {course && `, ${course.code ?? course.name}`}. {item.total} {item.total === 1 ? 'item' : 'items'}, {item.done} done.
          {!series.active && ' It has stopped repeating.'}
        </p>

        {deleting ? (
          <>
            {/* The default keeps everything, because the foreign key orphans
                instances rather than removing them and that is the safe
                direction. Finished and past work is never removed. */}
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={alsoRemove}
                onChange={(e) => setAlsoRemove(e.target.checked)}
                className="mt-1 size-5 shrink-0"
              />
              <span className="flex flex-col gap-1">
                <span className="type-body text-text-hi">Also remove the ones not done yet</span>
                <span className="type-note text-text-low">
                  From {formatDay(todayKey())} onwards. Anything finished, and anything already past, stays exactly
                  where it is.
                </span>
              </span>
            </label>
            <div className="flex gap-2">
              <Button variant="primary" disabled={busy} onClick={() => void run(() => deleteSeries(userId, series.id, alsoRemove))}>
                Delete the pattern
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => setDeleting(false)}>
                Keep it
              </Button>
            </div>
          </>
        ) : (
          <>
            {missing.length > 0 && (
              <div className="flex flex-col items-start gap-2">
                <p className="type-note text-text-mid">
                  {missing.length} {missing.length === 1 ? 'date has' : 'dates have'} no work item
                  {item.total >= MAX_INSTANCES && `, because generating stopped at ${MAX_INSTANCES}`}. {formatDay(missing[0])}
                  {missing.length > 1 && ` to ${formatDay(missing[missing.length - 1])}`}.
                </p>
                <Button variant="secondary" disabled={busy} onClick={() => void run(() => fillSeriesGaps(userId, series.id))}>
                  Add the missing {missing.length}
                </Button>
              </div>
            )}

            <Field
              label="Until"
              type="date"
              value={until}
              min={series.anchor_day}
              onChange={(e) => setUntil(e.target.value)}
              hint={
                moved
                  ? until > series.until_day
                    ? 'Moving it later adds the dates in between.'
                    : 'Moving it earlier stops new items being made. Anything already on the calendar stays.'
                  : 'The last day an item may fall on.'
              }
            />

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                disabled={busy || !moved || until < series.anchor_day}
                onClick={() => void run(() => extendSeries(userId, series.id, until))}
              >
                Save the date
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => void run(() => setSeriesActive(series.id, !series.active))}>
                {series.active ? 'Stop repeating' : 'Start again'}
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="type-note text-t-critical">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
