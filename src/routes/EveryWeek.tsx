import type { CSSProperties } from 'react';
import { Button } from '../components/Button';
import { describeSeries } from '../../supabase/functions/_shared/series';
import { sessionOn } from '../../supabase/functions/_shared/classes';
import type { ClassSummary } from '../lib/classes';
import { courseVar, type Course, type SeriesSummary } from '../lib/planner';
import { activeTimezone, formatDay, formatTimeRange, isoWeekday, todayKey } from '../lib/time';

/**
 * What comes round every week: classes and repeating work on the days they
 * fall. Anything without a weekday of its own (every ten days) and anything
 * that has ended is listed after the week, so it can still be opened.
 */

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Entry {
  id: string;
  title: string;
  detail: string | null;
  time: string;
  /** 'HH:MM', or '' for work with no time, which sorts after the classes. */
  at: string;
  colour: string;
  days: number[];
  ended: boolean;
  open: () => void;
}

export function EveryWeek({
  classes,
  series,
  failed,
  courses,
  onRetry,
  onOpenClass,
  onOpenSeries,
  onAddClass,
  onAddRepeating,
}: {
  classes: ClassSummary[];
  series: SeriesSummary[];
  failed: boolean;
  courses: Course[];
  onRetry: () => void;
  onOpenClass: (item: ClassSummary) => void;
  onOpenSeries: (item: SeriesSummary) => void;
  onAddClass: () => void;
  /** Absent when repeating work is switched off in Settings. */
  onAddRepeating?: () => void;
}) {
  const tz = activeTimezone();
  const today = todayKey();
  const colour = (id: string | null) => courseVar(courses.find((c) => c.id === id)?.colour_index) ?? '--text-low';

  const entries: Entry[] = [
    ...classes.map((item): Entry => {
      const s = item.series;
      const at = sessionOn(s.first_day, s, tz);
      return {
        id: s.id,
        title: s.title,
        detail: [s.location, s.first_day > today && `starts ${formatDay(s.first_day)}`].filter(Boolean).join(', ') || null,
        time: formatTimeRange(new Date(at.starts_at), new Date(at.ends_at), tz),
        at: s.start_time,
        colour: colour(s.course_id),
        days: s.weekdays,
        ended: s.last_day < today,
        open: () => onOpenClass(item),
      };
    }),
    ...series.map((item): Entry => {
      const s = item.series;
      const weekly = s.recurrence === 'weekdays' || (s.interval_days ?? 0) % 7 === 0;
      return {
        id: s.id,
        title: s.title,
        detail: s.recurrence === 'weekdays' ? null : describeSeries(s),
        time: s.due_time ? `due ${s.due_time.slice(0, 5)}` : 'due',
        at: s.due_time ?? '99',
        colour: colour(s.course_id),
        days: s.recurrence === 'weekdays' ? (s.weekdays ?? []) : weekly ? [isoWeekday(s.anchor_day)] : [],
        ended: !s.active || s.until_day < today,
        open: () => onOpenSeries(item),
      };
    }),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const running = entries.filter((e) => !e.ended);
  const ended = entries.filter((e) => e.ended);
  const groups = [
    ...DAYS.map((label, i) => ({ label, today: isoWeekday(today) === i + 1, list: running.filter((e) => e.days.includes(i + 1)) })),
    { label: 'Also', today: false, list: running.filter((e) => e.days.length === 0) },
  ].filter((g) => g.list.length > 0);

  const row = (e: Entry) => (
    <button key={e.id} type="button" className="week-item" style={{ '--c': `var(${e.colour})` } as CSSProperties} onClick={e.open}>
      <span>{e.title}</span>
      <time>{e.time}</time>
      {e.detail && <small>{e.detail}</small>}
    </button>
  );

  return (
    <aside aria-labelledby="every-week">
      <h2 id="every-week" className="plan-h2 plan-rule">
        Every week
      </h2>
      {failed && (
        <p className="mt-3 type-note text-text-mid" role="alert">
          Could not load all of your week.{' '}
          <button type="button" className="underline" onClick={onRetry}>
            Try again
          </button>
        </p>
      )}
      {groups.length === 0 && !failed && (
        <p className="mt-3 type-note text-text-mid">Classes and repeating work show here once you add them.</p>
      )}
      {groups.map((g) => (
        <div key={g.label} className="week-day" data-today={g.today || undefined}>
          <b>{g.label}</b>
          <div>{g.list.map(row)}</div>
        </div>
      ))}
      {ended.length > 0 && (
        <details className="week-ended">
          <summary className="type-note text-text-mid">Ended</summary>
          {ended.map(row)}
        </details>
      )}
      <div className="mt-2 flex flex-wrap gap-x-6">
        <Button variant="secondary" onClick={onAddClass}>
          Add a class
        </Button>
        {onAddRepeating && (
          <Button variant="secondary" onClick={onAddRepeating}>
            Add repeating work
          </Button>
        )}
      </div>
    </aside>
  );
}
