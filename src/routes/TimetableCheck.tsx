import { useMemo, useState, type CSSProperties } from 'react';
import { Button } from '../components/Button';
import { CourseOptions, Tick } from './DeadlineCheck';
import { courseIn, weeklyClasses } from '../lib/intake';
import { saveClass, type ClassSummary } from '../lib/classes';
import { addEvent, courseVar, type Course } from '../lib/planner';
import { activeTimezone, formatDay, formatTime, formatTimeRange, wallClockToUTC } from '../lib/time';
import { clockMinutes, describeDays, planClass, sessionOn } from '../../supabase/functions/_shared/classes';
import type { ParseResult } from '../../supabase/functions/_shared/icsparse';

/**
 * Checking a timetable before any of it is written (rule 6), beside the week
 * it makes.
 *
 * What meets weekly becomes a class, the same thing "Add a class" makes, so
 * it can be changed, ended or deleted as one afterwards. Anything else in the
 * file is added as the plain event it is, never as an exam: a timetable that
 * escalated every evening is how notifications get turned off for good.
 */

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function TimetableCheck({
  parsed,
  courses,
  classes,
  userId,
  onBack,
  onAdded,
}: {
  parsed: ParseResult;
  courses: Course[];
  /** Classes already on the list, so a file pasted twice is not added twice. */
  classes: ClassSummary[];
  userId: string;
  onBack: () => void;
  onAdded: (message: string) => void;
}) {
  const tz = activeTimezone();
  const found = useMemo(() => weeklyClasses(parsed.events), [parsed]);
  const already = useMemo(
    () =>
      found.classes.map((f) =>
        classes.some(
          ({ series: s }) =>
            s.title === f.title &&
            s.start_time.slice(0, 5) === f.pattern.start_time &&
            s.first_day <= f.pattern.last_day &&
            s.last_day >= f.pattern.first_day,
        ),
      ),
    [found, classes],
  );
  const [keep, setKeep] = useState(() => [...already.map((a) => !a), ...found.others.map(() => true)]);
  const [course, setCourse] = useState(() => [...found.classes.map((c) => courseIn(c.title, courses)), ...found.others.map((e) => courseIn(e.summary, courses))]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = found.classes.length;
  const at = (day: string, time: string) => wallClockToUTC(day, Number(time.slice(0, 2)), Number(time.slice(3, 5)), 0, tz);
  const rows = [
    ...found.classes.map((c) => {
      const at = sessionOn(c.pattern.first_day, c.pattern, tz);
      return { title: c.title, days: describeDays(c.pattern.weekdays), time: formatTimeRange(new Date(at.starts_at), new Date(at.ends_at), tz), room: c.location, sessions: c.days.length };
    }),
    ...found.others.map((e) => ({
      title: e.summary,
      days: `${formatDay(e.day)}${e.days.length > 1 ? `, ${e.days.length} times` : ''}`,
      time: !e.time ? 'All day' : e.endTime ? formatTimeRange(at(e.day, e.time), at(e.day, e.endTime), tz) : formatTime(at(e.day, e.time), tz),
      room: e.location,
      sessions: e.days.length,
    })),
  ];
  const sessions = rows.reduce((t, r, i) => t + (keep[i] ? r.sessions : 0), 0);
  const keptClasses = keep.slice(0, n).filter(Boolean).length;
  const keptEvents = keep.slice(n).filter(Boolean).length;
  const what = [
    keptClasses && `${keptClasses} ${keptClasses === 1 ? 'class' : 'classes'}`,
    keptEvents && `${keptEvents} ${keptEvents === 1 ? 'event' : 'events'}`,
  ].filter(Boolean).join(' and ');
  const last = found.classes.filter((_, i) => keep[i]).map((c) => c.pattern.last_day).sort().at(-1);

  const flip = (i: number, v: boolean) => setKeep((k) => k.map((x, j) => (j === i ? v : x)));

  async function save() {
    setSaving(true);
    setError(null);
    for (const [i, c] of found.classes.entries()) {
      if (!keep[i]) continue;
      const series = { id: crypto.randomUUID(), course_id: course[i], title: c.title, location: c.location, ...c.pattern };
      const r = await saveClass(series, planClass([], c.pattern, c.pattern.first_day, tz, false));
      if (r.error) {
        // Each class saves whole or not at all. The ones already saved are
        // unticked, so trying again adds only what is left.
        setError(`${c.title}: ${r.error}`);
        setSaving(false);
        return;
      }
      flip(i, false);
    }
    for (const [j, e] of found.others.entries()) {
      if (!keep[n + j]) continue;
      const a = clockMinutes(e.time ?? '');
      const b = clockMinutes(e.endTime ?? '');
      for (const { day, time } of e.occurrences) {
        await addEvent(userId, {
          title: e.summary,
          kind: 'other',
          day,
          time,
          course_id: course[n + j],
          notes: e.location,
          minutes: a !== null && b !== null && b > a ? b - a : null,
        });
      }
    }
    setSaving(false);
    onAdded(`${what} added.`);
  }

  return (
    <>
      <header className="plan-head">
        <div>
          <h1 className="page-title page-title-words">Check your timetable</h1>
          <p className="type-body text-text-mid">Nothing is added yet. Untick a class you dropped.</p>
        </div>
      </header>

      <div className={n ? 'check-grid check-even' : undefined}>
        <section aria-label="Classes found">
          <table className="check-table">
            <thead>
              <tr>
                <th>
                  <span className="sr-only">Add</span>
                </th>
                <th>Class</th>
                <th>Course</th>
                <th>When</th>
                <th className="check-end">Room</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} data-off={!keep[i] || undefined}>
                  <td>
                    <Tick checked={keep[i]} onChange={(v) => flip(i, v)} label={`Add ${r.title}, ${r.days}`} />
                  </td>
                  <td className="check-name">
                    <span className="check-title">{r.title}</span>
                    {already[i] && <span className="check-note type-note text-text-mid">Already in your week</span>}
                  </td>
                  <td className="check-course">
                    <select
                      className="cell"
                      aria-label={`Course for ${r.title}, ${r.days}`}
                      value={course[i] ?? ''}
                      onChange={(e) => setCourse((c) => c.map((x, j) => (j === i ? e.target.value || null : x)))}
                    >
                      <CourseOptions courses={courses} />
                    </select>
                  </td>
                  <td className="check-when">
                    {r.days}
                    <span>{r.time}</span>
                  </td>
                  <td className="check-end">{r.room}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* A file that reads short looks exactly like a file with less in
              it, so what could not be read is never left out quietly. */}
          {parsed.skipped.length > 0 && (
            <div className="mt-4 flex flex-col gap-1">
              <h2 className="type-label text-text-hi">Could not be read in full</h2>
              {parsed.skipped.map((s, i) => (
                <p key={i} className="type-note text-text-mid">
                  {s}
                </p>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="mt-4 type-note text-t-critical">
              {error}
            </p>
          )}

          <div className="check-foot">
            <p className="type-body text-text-mid" aria-live="polite">
              <b>
                {sessions} {sessions === 1 ? 'session' : 'sessions'}
              </b>
              {last && ` until ${formatDay(last)}`}
            </p>
            <Button variant="secondary" disabled={saving} onClick={onBack}>
              Back
            </Button>
            <Button variant="primary" disabled={saving || !what} onClick={() => void save()}>
              {saving ? 'Adding' : `Add ${what || 'classes'}`}
            </Button>
          </div>
        </section>

        {n > 0 && (
          <WeekDrawing
            blocks={found.classes.flatMap((c, i) =>
              c.pattern.weekdays.map((day) => ({
                day,
                from: clockMinutes(c.pattern.start_time) as number,
                to: clockMinutes(c.pattern.end_time) as number,
                title: courses.find((x) => x.id === course[i])?.code ?? c.title,
                room: c.location,
                colour: courseVar(courses.find((x) => x.id === course[i])?.colour_index),
                off: !keep[i],
              })),
            )}
          />
        )}
      </div>
    </>
  );
}

interface Block {
  day: number;
  from: number;
  to: number;
  title: string;
  room: string | null;
  colour: string | undefined;
  off: boolean;
}

/** The week the ticked classes make. A picture of the table, so it is not read out twice. */
function WeekDrawing({ blocks }: { blocks: Block[] }) {
  const start = Math.floor(Math.min(...blocks.map((b) => b.from)) / 60);
  const end = Math.ceil(Math.max(...blocks.map((b) => b.to)) / 60);
  const days = DAYS.slice(0, Math.max(5, ...blocks.map((b) => b.day)));
  const pc = (minutes: number) => `${((minutes - start * 60) / ((end - start) * 60)) * 100}%`;
  return (
    <div
      aria-hidden
      className="week-drawing"
      style={{ '--hours': end - start, gridTemplateColumns: `2.75rem repeat(${days.length}, minmax(0, 1fr))` } as CSSProperties}
    >
      <span className="week-top" />
      {days.map((d) => (
        <span key={d} className="week-top">
          {d}
        </span>
      ))}
      <div className="week-col week-hours">
        {Array.from({ length: end - start }, (_, h) => (
          <span key={h} style={{ top: pc((start + h) * 60) }}>
            {(start + h) % 12 || 12} {start + h < 12 ? 'am' : 'pm'}
          </span>
        ))}
      </div>
      {days.map((d, i) => {
        const mine = blocks.filter((b) => b.day === i + 1);
        return (
          <div key={d} className="week-col">
            {mine.map((b, k) => {
              // Two at once share the column rather than hiding one another.
              const same = mine.filter((o) => o.from < b.to && b.from < o.to);
              const w = 100 / same.length;
              return (
                <div
                  key={k}
                  className="week-block"
                  data-off={b.off || undefined}
                  style={{ '--c': `var(${b.colour ?? '--text-low'})`, top: pc(b.from), height: `calc(${pc(b.to)} - ${pc(b.from)})`, left: `${same.indexOf(b) * w}%`, width: `calc(${w}% - 0.25rem)` } as CSSProperties}
                >
                  {b.title}
                  {b.room && <small>{b.room}</small>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
