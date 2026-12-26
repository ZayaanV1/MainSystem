import { Fragment, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { looksFarOff, type EventKind } from '../lib/bulk';
import { sourceIndex } from '../lib/intake';
import { keepSyllabusText } from '../lib/coursePage';
import { addAssignment, addEvent, assignmentDueAt, type Course } from '../lib/planner';
import { formatDay } from '../lib/time';

/**
 * Checking deadlines before any is written (rule 6), whether a model read
 * them from a syllabus or the list parser read them as typed.
 *
 * Every row is edited where it stands, and carries the line it came from:
 * beside the table on a wide screen, under the name on a phone. Undated items
 * are grouped rather than buried, and still added. They are real work, and
 * dropping them is how a calendar ends up looking finished when it is not.
 */

export type DraftKind = 'assignment' | EventKind;

export interface Draft {
  title: string;
  kind: DraftKind;
  day: string | null;
  time: string | null;
  course_id: string | null;
  weight: number | null;
  minutes: number | null;
  /** The words it was read from. */
  line: string | null;
  notes: string[];
  keep: boolean;
}

const KIND: Record<DraftKind, string> = {
  assignment: 'Assignment',
  exam: 'Exam',
  presentation: 'Presentation',
  lab: 'Lab',
  other: 'Event',
};

export function DeadlineCheck({
  from,
  drafts: initial,
  text,
  warnings,
  courses,
  courseId: initialCourse,
  userId,
  onBack,
  onAdded,
}: {
  /** A syllabus belongs to one course; a typed list names one per line. */
  from: 'syllabus' | 'list';
  drafts: Draft[];
  /** The pasted syllabus, or '' when it was a file. */
  text: string;
  warnings: string[];
  courses: Course[];
  courseId: string | null;
  userId: string;
  onBack: () => void;
  onAdded: (message: string) => void;
}) {
  const [drafts, setDrafts] = useState(initial);
  const [courseId, setCourseId] = useState(initialCourse);
  const [saving, setSaving] = useState(false);
  const [lit, setLit] = useState<number | null>(null);
  const doc = useRef<HTMLDivElement>(null);

  const syllabus = from === 'syllabus';
  const kinds = (syllabus ? ['assignment', 'exam', 'presentation'] : Object.keys(KIND)) as DraftKind[];
  const lines = useMemo(() => (syllabus && text ? text.split('\n') : []), [syllabus, text]);
  const lineOf = useMemo(
    () => initial.map((d) => (lines.length ? sourceIndex(lines, { title: d.title, source_line: d.line }) : -1)),
    [initial, lines],
  );
  // Set once: a row that jumped as its date was typed would leave the cursor behind.
  const [dated, undated] = useMemo(() => {
    const all = initial.map((_, i) => i);
    const when = (i: number) => `${initial[i].day}${initial[i].time ?? '24:00'}`;
    return [
      all.filter((i) => initial[i].day).sort((a, b) => when(a).localeCompare(when(b))),
      all.filter((i) => !initial[i].day),
    ];
  }, [initial]);

  const edit = (i: number, patch: Partial<Draft>) =>
    setDrafts((list) => list.map((d, n) => (n === i ? { ...d, ...patch } : d)));

  const kept = drafts.filter((d) => d.keep && d.title.trim());
  const worth = Math.round(kept.reduce((n, d) => n + (d.weight ?? 0), 0) * 10) / 10;
  const course = courses.find((c) => c.id === courseId);
  const count = `${kept.length} ${kept.length === 1 ? 'item' : 'items'}`;

  /** Lights an item and its line together, bringing the line into the text's own view. */
  function light(i: number | null, reveal = false) {
    setLit(i);
    const box = doc.current;
    const p = i !== null && reveal ? box?.querySelector<HTMLElement>(`[data-line="${lineOf[i]}"]`) : null;
    if (box && p) {
      const top = p.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top + p.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 2;
    }
  }

  async function commit() {
    setSaving(true);
    try {
      for (const d of kept) {
        const course_id = syllabus ? courseId : d.course_id;
        // An event cannot exist without a date, so an undated exam is work
        // until it has one. A dated one gets the reminder the night before.
        if (d.kind !== 'assignment' && d.day) {
          await addEvent(userId, { title: d.title, kind: d.kind, day: d.day, time: d.time, course_id, weight_percent: d.weight });
        } else {
          await addAssignment(userId, {
            title: d.title,
            course_id,
            due_at: assignmentDueAt(d.day, d.time),
            due_has_time: Boolean(d.day && d.time),
            effort_minutes: d.minutes,
            weight_percent: d.weight,
          });
        }
      }
      // The text the deadlines came from, kept on the course's page.
      if (syllabus) await keepSyllabusText(userId, courseId, text);
      onAdded(`${count} added${syllabus && course ? ` to ${course.code ?? course.name}` : ''}.`);
    } finally {
      setSaving(false);
    }
  }

  const row = (i: number) => {
    const d = drafts[i];
    const name = d.title.trim() || 'this item';
    const found = lineOf[i] >= 0 ? lines[lineOf[i]].trim() : lines.length ? null : d.line;
    const notes = d.day && looksFarOff({ dueDay: d.day }) ? [...d.notes, 'That is more than a year away. Check the year.'] : d.notes;
    return (
      <tr
        key={i}
        data-off={!d.keep || undefined}
        data-lit={lit === i || undefined}
        onPointerEnter={() => light(i)}
        onFocus={() => light(i, true)}
      >
        <td>
          <Tick checked={d.keep} onChange={(keep) => edit(i, { keep })} label={`Add ${name}`} />
        </td>
        <td className="check-name">
          <input className="cell" aria-label="Name" value={d.title} title={d.title} onChange={(e) => edit(i, { title: e.target.value })} />
          {found && <span className="check-from type-quote">{found}</span>}
          {notes.map((n) => (
            <span key={n} className="check-note type-note text-t-approaching">
              {n}
            </span>
          ))}
        </td>
        {!syllabus && (
          <td className="check-course">
            <select className="cell" aria-label={`Course for ${name}`} value={d.course_id ?? ''} onChange={(e) => edit(i, { course_id: e.target.value || null })}>
              <CourseOptions courses={courses} />
            </select>
          </td>
        )}
        <td className="check-date">
          <span className="check-weekday">{d.day ? formatDay(d.day).slice(0, 3) : ''}</span>
          <input className="cell" type="date" aria-label={`Date for ${name}`} value={d.day ?? ''} onChange={(e) => edit(i, { day: e.target.value || null })} />
        </td>
        <td className="check-time">
          <input className="cell" type="time" aria-label={`Time for ${name}`} value={d.time ?? ''} onChange={(e) => edit(i, { time: e.target.value || null })} />
        </td>
        <td className="check-kind">
          <select className="cell" aria-label={`Type of ${name}`} value={d.kind} onChange={(e) => edit(i, { kind: e.target.value as DraftKind })}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND[k]}
              </option>
            ))}
          </select>
        </td>
        <td className="check-end">{syllabus ? d.weight !== null && `${d.weight}%` : d.minutes !== null && `${d.minutes} min`}</td>
      </tr>
    );
  };

  return (
    <>
      <header className="plan-head">
        <div>
          <h1 className="page-title page-title-words">{syllabus ? 'Check what the syllabus says' : 'Check your list'}</h1>
          <p className="type-body text-text-mid">Nothing is added yet. Change any name, date or type here.</p>
        </div>
        {syllabus && courses.length > 0 && (
          <label className="check-for type-body text-text-mid">
            Add to
            <select className="cell" value={courseId ?? ''} onChange={(e) => setCourseId(e.target.value || null)}>
              <CourseOptions courses={courses} />
            </select>
          </label>
        )}
      </header>

      <div className={lines.length ? 'check-grid' : undefined}>
        {lines.length > 0 && (
          <section className="check-doc" aria-labelledby="check-doc">
            <h2 id="check-doc" className="plan-h2">
              Your syllabus
            </h2>
            <div ref={doc} className="check-text type-quote" tabIndex={0} role="region" aria-label="Syllabus text">
              {lines.map((l, n) => {
                const i = lineOf.indexOf(n);
                return (
                  <p
                    key={n}
                    data-line={i >= 0 ? n : undefined}
                    data-lit={(lit !== null && lineOf[lit] === n) || undefined}
                    onPointerEnter={i >= 0 ? () => light(i) : undefined}
                  >
                    {l}
                  </p>
                );
              })}
            </div>
          </section>
        )}

        <section aria-label="Items found">
          <table className="check-table">
            <thead>
              <tr>
                <th>
                  <span className="sr-only">Add</span>
                </th>
                <th>Item</th>
                {!syllabus && <th>Course</th>}
                <th>Date</th>
                <th>Time</th>
                <th>Type</th>
                <th className="check-end">{syllabus ? 'Worth' : 'Takes'}</th>
              </tr>
            </thead>
            <tbody>
              {dated.map(row)}
              {undated.length > 0 && (
                <Fragment>
                  <tr className="check-group">
                    <td colSpan={7}>
                      <b>No date given</b>
                      <br />
                      These go on your work list, not the calendar, until you set one.
                    </td>
                  </tr>
                  {undated.map(row)}
                </Fragment>
              )}
            </tbody>
          </table>

          {warnings.map((w) => (
            <p key={w} className="mt-3 type-note text-t-approaching">
              {w}
            </p>
          ))}

          <div className="check-foot">
            <p className="type-body text-text-mid" aria-live="polite">
              <b>{count}</b>
              {worth > 0 && ` worth ${worth}% of the grade`}
            </p>
            <Button variant="secondary" disabled={saving} onClick={onBack}>
              Back
            </Button>
            <Button variant="primary" disabled={saving || kept.length === 0} onClick={() => void commit()}>
              {saving ? 'Adding' : `Add ${kept.length}${syllabus && course ? ` to ${course.code ?? course.name}` : ''}`}
            </Button>
          </div>
        </section>
      </div>
    </>
  );
}

export function CourseOptions({ courses }: { courses: Course[] }) {
  return (
    <>
      <option value="">No course</option>
      {courses.map((c) => (
        <option key={c.id} value={c.id}>
          {c.code ?? c.name}
        </option>
      ))}
    </>
  );
}

/** A square tick with a finger-sized target, for keeping or dropping one row of a check. */
export function Tick({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="check-hit">
      <input type="checkbox" className="check-tick" checked={checked} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
