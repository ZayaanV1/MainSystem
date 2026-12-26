import { useId, useMemo, useState } from 'react';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { CourseOptions } from './DeadlineCheck';
import { createSeries, type Course, type SeriesFields } from '../lib/planner';
import { seriesDays, MAX_INSTANCES } from '../../supabase/functions/_shared/series';
import { todayKey, formatDay, isoWeekday, type DayKey } from '../lib/time';

/**
 * Setting up a weekly lab.
 *
 * The friction this removes is the largest in the app: a weekly lab was twelve
 * rows typed twelve times, and a Tuesday tutorial over a term was thirteen —
 * the most predictable data a student has was the most laborious to enter.
 *
 * THE PREVIEW IS THE FEATURE
 *
 * Every recurrence UI ever built gets distrusted for the same reason: you
 * configure a pattern, press save, and find out what it meant afterwards. So
 * this shows the actual dates, all of them, before anything is written —
 * derived from the same pure function that will do the generating, not from a
 * second implementation that can disagree with it.
 *
 * That also makes the count honest. "This will add 12 pieces of work" is the
 * number of rows about to appear, and rule 6 says nothing is written until it
 * is confirmed.
 */

const WEEKDAYS = [
  { iso: 1, label: 'Mon' },
  { iso: 2, label: 'Tue' },
  { iso: 3, label: 'Wed' },
  { iso: 4, label: 'Thu' },
  { iso: 5, label: 'Fri' },
  { iso: 6, label: 'Sat' },
  { iso: 7, label: 'Sun' },
];

interface RepeatingWorkProps {
  onBack: () => void;
  userId: string;
  courses: Course[];
  onCreated: (message: string) => void;
}

export function RepeatingWork({ onBack, userId, courses, onCreated }: RepeatingWorkProps) {
  const ids = { course: useId(), every: useId(), days: useId() };
  const [fields, setFields] = useState<SeriesFields>(() => ({
    title: '',
    course_id: null,
    recurrence: 'weekdays',
    weekdays: [],
    interval_days: 7,
    anchor_day: todayKey(),
    // A term, roughly. Chosen rather than left blank because until_day is
    // required — an unbounded series would silently stop at the generator's
    // horizon and look like a bug.
    until_day: addMonths(todayKey(), 4),
    due_time: null,
    effort_minutes: null,
    weight_percent: null,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);

  const set = <K extends keyof SeriesFields>(key: K, value: SeriesFields[K]) =>
    setFields((f) => ({ ...f, [key]: value }));

  // The same function the generator uses. A separate preview implementation is
  // how a preview ends up lying.
  const days = useMemo(
    () =>
      seriesDays({
        id: 'preview',
        active: true,
        ...fields,
        weekdays: fields.weekdays,
      }),
    [fields],
  );

  const ready = fields.title.trim().length > 0 && days.length > 0;

  /*
   * The generator stops at MAX_INSTANCES, so a pattern that would run past it
   * comes back truncated — and the preview would then show a last date that is
   * not the end date asked for, silently. The preview's entire justification
   * is that you can check it before anything is written, which a preview that
   * quietly misreports its own range does not survive.
   */
  const truncated = days.length >= MAX_INSTANCES;

  async function save() {
    setSaving(true);
    setError(null);
    const result = await createSeries(userId, fields);
    setSaving(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    onCreated(`${days.length} ${days.length === 1 ? 'item' : 'items'} added for ${fields.title.trim()}.`);
  }

  const every = fields.recurrence === 'weekdays' ? 'week' : fields.interval_days === 14 && !custom ? 'two' : 'days';
  const worth = Math.round(days.length * (fields.weight_percent ?? 0) * 10) / 10;

  return (
    <>
      <header className="plan-head">
        <div>
          <h1 className="page-title page-title-words">Add repeating work</h1>
          <p className="type-body text-text-mid">Set the pattern once. Each one gets its own date.</p>
        </div>
      </header>

      <div className="check-grid check-form">
        <div className="form-grid">
          <div className="form-full">
            <Field label="Name" value={fields.title} onChange={(e) => set('title', e.target.value)} placeholder="Assembly lab" />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor={ids.course} className="kicker">
              Course
            </label>
            <select id={ids.course} value={fields.course_id ?? ''} onChange={(e) => set('course_id', e.target.value || null)} className="well type-body">
              <CourseOptions courses={courses} />
            </select>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor={ids.every} className="kicker">
              Repeats
            </label>
            <select
              id={ids.every}
              value={every}
              onChange={(e) => {
                const v = e.target.value;
                setCustom(v === 'days');
                setFields((f) => ({
                  ...f,
                  recurrence: v === 'week' ? 'weekdays' : 'interval',
                  interval_days: v === 'two' ? 14 : f.interval_days,
                }));
              }}
              className="well type-body"
            >
              <option value="week">Every week</option>
              <option value="two">Every two weeks</option>
              <option value="days">Every few days</option>
            </select>
          </div>

          {every === 'week' && (
            <div className="form-full">
              <span id={ids.days} className="kicker">
                On
              </span>
              <div className="day-row" role="group" aria-labelledby={ids.days}>
                {WEEKDAYS.map((d) => {
                  const on = fields.weekdays.includes(d.iso);
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set('weekdays', on ? fields.weekdays.filter((w) => w !== d.iso) : [...fields.weekdays, d.iso])}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {every === 'days' && (
            <div className="form-full">
              <Field
                label="Days between each"
                type="number"
                inputMode="numeric"
                min={1}
                value={fields.interval_days ?? ''}
                onChange={(e) => set('interval_days', Number(e.target.value) || null)}
              />
            </div>
          )}

          <Field label="First one" type="date" value={fields.anchor_day} onChange={(e) => set('anchor_day', e.target.value)} />
          <Field label="Until" type="date" value={fields.until_day} onChange={(e) => set('until_day', e.target.value)} />
          <Field label="Due time, if any" type="time" value={fields.due_time ?? ''} onChange={(e) => set('due_time', e.target.value || null)} />
          <Field
            label="Worth, each (%)"
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step="0.5"
            value={fields.weight_percent ?? ''}
            onChange={(e) => set('weight_percent', Number(e.target.value) || null)}
          />
        </div>

        {/* Every date, before anything is written. Rule 6 applies to a
            pattern exactly as it does to an extracted syllabus. */}
        <section>
          <h2 className="plan-h2" aria-live="polite">
            {days.length > 0
              ? `${days.length} ${days.length === 1 ? 'date' : 'dates'}, ${formatDay(days[0])}${days.length > 1 ? ` to ${formatDay(days[days.length - 1])}` : ''}`
              : fields.recurrence === 'weekdays' && fields.weekdays.length === 0
                ? 'Pick at least one day'
                : 'Nothing falls in that range yet'}
          </h2>
          {truncated && (
            <p className="mt-3 type-note text-t-urgent">
              That is the most this can make at once, so it stops short of {formatDay(fields.until_day)}. Narrow the
              pattern or bring the end date in, or extend it later from Every week.
            </p>
          )}
          <Months days={days} />
        </section>
      </div>

      {error && (
        <p role="alert" className="mt-4 type-note text-t-critical">
          {error} Nothing was added.
        </p>
      )}

      <div className="check-foot">
        <p className="type-body text-text-mid">
          {worth > 0 && (
            <>
              <b>{worth}%</b> of the grade in total
            </>
          )}
        </p>
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button variant="primary" disabled={!ready || saving} onClick={() => void save()}>
          {saving ? 'Adding' : days.length ? `Add ${days.length} ${days.length === 1 ? 'item' : 'items'}` : 'Add items'}
        </Button>
      </div>
    </>
  );
}

/** The dates on the months they fall in. The heading above says the same in words. */
function Months({ days }: { days: DayKey[] }) {
  const on = new Set(days);
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  return (
    <div className="months" aria-hidden>
      {months.map((m) => {
        const [y, n] = m.split('-').map(Number);
        const name = new Date(Date.UTC(y, n - 1, 1)).toLocaleDateString('en-CA', { month: 'long', timeZone: 'UTC' });
        return (
          <div key={m}>
            <h3>{name}</h3>
            <div className="month-days">
              {Array.from({ length: new Date(Date.UTC(y, n, 0)).getUTCDate() }, (_, i) => {
                const day = `${m}-${String(i + 1).padStart(2, '0')}`;
                return (
                  <span key={day} data-on={on.has(day) || undefined} style={i === 0 ? { gridColumnStart: isoWeekday(day) } : undefined}>
                    {i + 1}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Four months on, clamped to the end of the month. Local dates only. */
function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}
