import { useEffect, useState, type CSSProperties } from 'react';
import '../styles/exam.css';
import { Sheet } from './Sheet';
import { durationLabel } from '../lib/blocks';
import { examMinutes, isPrepFor, pinMockExam, prepDue, prepSessions, sessionDay, weightScale, type MockPin } from '../lib/examPrep';
import { flush } from '../lib/outbox';
import { addAssignment, courseVar, setEventTopics, type Assignment, type Course, type PlannerEvent } from '../lib/planner';
import { supabase } from '../lib/supabase';
import { activeTimezone, daysBetween, formatDay, formatTime, formatTimeRange, localDayKey, todayKey, type DayKey } from '../lib/time';


/**
 * One exam (or presentation), wherever it was tapped: a widget on Today or
 * the course page. A summary first, so the tap answers "when, where, how
 * long until" without leaving Today; "Full details" opens the rest in place:
 * the topics it covers, a spaced study plan built from them, and a breakdown
 * of what it is worth and how far the prep has got.
 *
 * Nothing is written without a deliberate act (rule 6): topics save as they
 * are added or removed, and the plan is a list to change until the button
 * that says how many sessions it adds. Prep sessions are ordinary work in
 * the course whose titles start with the exam's, the shape the prep sheet always
 * wrote, so plans made before this screen are found too.
 *
 * Since 26 Dec 2026 the plan follows the exam (lib/examPrep.ts): longer
 * sessions for an exam worth more, a practice exam as long as the real one and
 * pinned at its time of day when that is free, and every session due when the
 * exam starts, held back until its own day, so a missed one is booked again
 * before the exam.
 */

type Exam = Pick<PlannerEvent, 'id' | 'title' | 'kind' | 'starts_at' | 'ends_at' | 'all_day' | 'location' | 'course_id'>;

interface Details {
  topics: string[];
  weight: number | null;
  grade: number | null;
  sessions: Session[];
}

/** A prep session as the overlay lists it: the day it belongs to, not when it is due. */
type Session = Assignment & { start_after?: string | null; day: DayKey | null };

async function loadDetails(exam: Exam): Promise<Details | null> {
  const work = supabase
    .from('assignments')
    .select('id, course_id, title, due_at, due_has_time, effort_minutes, actual_minutes, status, notes, start_by_override, remind_at, weight_percent, grade_percent, link, start_after');
  const [ev, as] = await Promise.all([
    supabase.from('events').select('topics, weight_percent, grade_percent').eq('id', exam.id).maybeSingle(),
    exam.course_id ? work.eq('course_id', exam.course_id) : work.is('course_id', null),
  ]);
  if (ev.error || as.error) return null;
  const row = ev.data as { topics: string[] | null; weight_percent: number | null; grade_percent: number | null } | null;
  return {
    topics: row?.topics ?? [],
    weight: row?.weight_percent == null ? null : Number(row.weight_percent),
    grade: row?.grade_percent == null ? null : Number(row.grade_percent),
    sessions: ((as.data ?? []) as (Assignment & { start_after?: string | null })[])
      .filter((a) => isPrepFor(exam.title, a))
      .map((a) => ({ ...a, day: sessionDay(a, activeTimezone()) }))
      .sort((a, b) => (a.day ?? '').localeCompare(b.day ?? '') || a.title.localeCompare(b.title)),
  };
}

const KIND: Record<string, string> = { exam: 'Exam', presentation: 'Presentation', lab: 'Lab', class: 'Class', other: 'Event' };

/** The countdown's figure and what it counts: days out, then the clock on the day. */
function countdown(start: Date, end: Date | null, now: Date, days: number): { n: string; unit: string } {
  if (days > 1) return { n: String(days), unit: 'days to go' };
  if (days === 1) return { n: '1', unit: 'day to go' };
  if (days < 0) return { n: 'Over', unit: '' };
  const mins = Math.round((start.getTime() - now.getTime()) / 60_000);
  if (mins > 0) return { n: `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`, unit: 'until it starts' };
  if (end && end > now) return { n: 'Now', unit: `until ${formatTime(end)}` };
  return { n: 'Over', unit: '' };
}

const two = (n: number) => String(n).padStart(2, '0');

export function ExamSheet({
  exam,
  course,
  userId,
  full: startFull = false,
  onClose,
  onOpenCourse,
  onOpenDay,
  onChanged,
}: {
  exam: Exam;
  course: Course | undefined;
  userId: string;
  /** Open with the full details already showing. */
  full?: boolean;
  onClose: () => void;
  onOpenCourse?: (id: string) => void;
  onOpenDay?: (day: DayKey) => void;
  /** Called after prep sessions are added, so the screen underneath re-reads. */
  onChanged?: () => void;
}) {
  const today = todayKey();
  const start = new Date(exam.starts_at);
  const examDay = localDayKey(start);
  const [full, setFull] = useState(startFull);
  const [details, setDetails] = useState<Details | null | 'failed'>(null);
  const [draft, setDraft] = useState('');
  const [plan, setPlan] = useState<{ day: DayKey; title: string; effort_minutes: number; mock?: boolean; keep: boolean }[] | null>(null);
  /** What adding the plan did with the practice exam, said once under the plan. */
  const [pinned, setPinned] = useState<MockPin | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    void loadDetails(exam).then((d) => live && setDetails(d ?? 'failed'));
    return () => {
      live = false;
    };
  }, [exam, reload]);

  const d = details && details !== 'failed' ? details : null;
  const topics = d?.topics ?? [];
  // The suggested plan follows the topics until it is edited by hand.
  const suggested = prepSessions(examDay, today, topics, { weightPercent: d?.weight ?? null, examMinutes: examMinutes(exam) }).map((s) => ({
    ...s,
    title: `${exam.title}: ${s.title.charAt(0).toLowerCase()}${s.title.slice(1)}`,
    keep: true,
  }));
  const rows = plan ?? suggested;
  const kept = rows.filter((r) => r.keep && r.title.trim());

  function saveTopics(next: string[]) {
    if (!d) return;
    setDetails({ ...d, topics: next });
    void setEventTopics(exam.id, next);
  }

  function addTopic() {
    const parts = draft.split(/[,\n]/).map((t) => t.trim()).filter((t) => t && !topics.includes(t));
    setDraft('');
    if (parts.length) saveTopics([...topics, ...parts]);
  }

  async function addPlan() {
    setBusy(true);
    // Due when the exam starts: a session missed on its day is booked again
    // before the exam, rather than becoming late work with nothing to plan against.
    const due = prepDue(exam, activeTimezone());
    let mock: { id: string; row: (typeof kept)[number] } | null = null;
    for (const r of kept) {
      const id = crypto.randomUUID();
      if (r.mock) mock = { id, row: r };
      await addAssignment(userId, {
        id,
        title: r.title.trim(),
        course_id: exam.course_id,
        ...due,
        effort_minutes: r.effort_minutes,
        // Not before its own day, or autoplan packs every session into the first free days.
        start_after: r.day,
      });
    }
    // Sent before re-reading, or the list reads a plan half-written. Offline,
    // the flush ends without sending and the sync banner says so.
    await flush();
    setPinned(mock ? await pinMockExam(userId, exam, mock.row, mock.id) : null);
    setBusy(false);
    setPlan(null);
    setReload((n) => n + 1);
    onChanged?.();
  }


  const v = courseVar(course?.colour_index);
  const sessions = d?.sessions ?? [];
  const done = sessions.filter((s) => s.status === 'done');
  const daysOut = daysBetween(today, examDay);
  const c = countdown(start, exam.ends_at ? new Date(exam.ends_at) : null, new Date(), daysOut);
  const courseName = course?.code || course?.name;
  const tMinus = (day: DayKey) => `T−${daysBetween(day, examDay)}`;
  const examStop = (
    <li className="xs-stop" data-exam="">
      <span className="xs-t">T−0</span>
      <span aria-hidden className="xs-dot" />
      <span>
        <span className="block type-caption text-text-low">{formatDay(examDay)}</span>
        <span className="xs-what">The exam</span>
      </span>
    </li>
  );

  return (
    <Sheet open dock title={exam.title} onClose={onClose}>
      <div className="xs">
        <div className="flex flex-col gap-3">
          <span className="flex items-center gap-2 xs-label">
            {v && <span aria-hidden data-block className="chip-dot" style={{ '--b': `var(${v}-rgb)` } as CSSProperties} />}
            {[courseName, KIND[exam.kind] ?? 'Event'].filter(Boolean).join(' · ')}
          </span>
          <p className="xs-count">
            <b>{c.n}</b>
            {c.unit && <span>{c.unit}</span>}
          </p>
        </div>

        <div className="xs-docket">
          <div>
            <span className="xs-label">Day</span>
            <strong>{formatDay(examDay)}</strong>
          </div>
          <div>
            <span className="xs-label">Time</span>
            <strong>{exam.all_day ? 'All day' : formatTimeRange(start, exam.ends_at ? new Date(exam.ends_at) : null)}</strong>
          </div>
          <div>
            <span className="xs-label">Room</span>
            <strong>{exam.location || '—'}</strong>
          </div>
        </div>

        {(onOpenCourse || onOpenDay) && (
          <div className="xs-links">
            {course && onOpenCourse && (
              <button type="button" className="xs-link" onClick={() => onOpenCourse(course.id)}>
                Open {courseName}
              </button>
            )}
            {onOpenDay && (
              <button type="button" className="xs-link" onClick={() => onOpenDay(examDay)}>
                Open the day
              </button>
            )}
          </div>
        )}

        {!full && (
          <button type="button" className="xs-rule-btn" onClick={() => setFull(true)}>
            Topics, study plan and breakdown <i aria-hidden>↓</i>
          </button>
        )}

        {full && details === null && <p className="type-note text-text-low">Loading the details.</p>}
        {full && details === 'failed' && (
          <div className="flex flex-col gap-2">
            <p className="type-body text-text-mid">The details did not load. Check the connection and try again.</p>
            <button type="button" className="xs-rule-btn" onClick={() => setReload((n) => n + 1)}>
              Try again <i aria-hidden>↻</i>
            </button>
          </div>
        )}

        {full && d && (
          <>
            <section className="flex flex-col gap-2">
              <h3 className="xs-label">Topics covered</h3>
              <ol className="xs-topics">
                {topics.map((t, i) => (
                  <li key={t}>
                    <span>{two(i + 1)}</span>
                    <span className="type-body text-text-hi">{t}</span>
                    <button type="button" className="xs-x" aria-label={`Remove ${t}`} onClick={() => saveTopics(topics.filter((x) => x !== t))}>
                      ×
                    </button>
                  </li>
                ))}
                <li>
                  <span>{two(topics.length + 1)}</span>
                  <form
                    className="contents"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addTopic();
                    }}
                  >
                    <input
                      className="type-body"
                      value={draft}
                      placeholder={topics.length ? 'Another topic' : 'Add a topic, or several with commas'}
                      aria-label="Add a topic"
                      onChange={(e) => setDraft(e.target.value)}
                    />
                    {draft.trim() ? (
                      <button type="submit" className="xs-link px-3">
                        Add
                      </button>
                    ) : (
                      <span />
                    )}
                  </form>
                </li>
              </ol>
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="xs-label">Study plan</h3>
              {sessions.length > 0 ? (
                <>
                <ol className="xs-axis">
                  {sessions.map((s) => {
                    const day = s.day;
                    const isDone = s.status === 'done';
                    return (
                      <li key={s.id} className="xs-stop" data-done={isDone || undefined}>
                        <span className="xs-t">{day ? tMinus(day) : '—'}</span>
                        <span aria-hidden className="xs-dot" data-done={isDone || undefined} data-on="" />
                        <span>
                          <span className="block type-caption text-text-low">
                            {day ? formatDay(day) : 'No date'}
                            {s.effort_minutes ? ` · ${durationLabel(s.effort_minutes)}` : ''}
                            {isDone ? ' · Done' : ''}
                          </span>
                          <span className="xs-what">{s.title.slice(exam.title.length + 2)}</span>
                        </span>
                      </li>
                    );
                  })}
                  {examStop}
                </ol>
                {pinned && pinned !== 'none' && (
                  <p role="status" className="type-note text-text-mid">
                    {pinned === 'pinned'
                      ? `The practice exam is booked at ${formatTime(start)}, the time the real one starts.`
                      : pinned === 'busy'
                        ? `${formatTime(start)} is taken on the practice day, so the practice exam goes wherever it fits.`
                        : 'The practice exam goes wherever it fits, because its time could not be checked just now.'}
                  </p>
                )}
                </>
              ) : rows.length === 0 ? (
                <p className="type-body text-text-mid">There is no day left before it to plan for.</p>
              ) : (
                <>
                  <p className="type-note text-text-mid">
                    Spaced out rather than all at the end{topics.length ? ', with your topics shared between the sessions' : ''}
                    {weightScale(d.weight) > 1 ? `, and longer because it is worth ${d.weight}%` : weightScale(d.weight) < 1 ? `, and shorter because it is worth ${d.weight}%` : ''}. A missed session is
                    booked again before the exam. Tap a dot to drop a session, or rewrite one. Nothing is added until you say.
                  </p>
                  <ol className="xs-axis">
                    {rows.map((r, i) => (
                      <li key={r.day} className="xs-stop" data-dropped={!r.keep || undefined}>
                        <span className="xs-t">{tMinus(r.day)}</span>
                        <button
                          type="button"
                          className="xs-dot"
                          aria-pressed={r.keep}
                          aria-label={`Keep the session on ${formatDay(r.day)}`}
                          onClick={() => setPlan(rows.map((x, n) => (n === i ? { ...x, keep: !x.keep } : x)))}
                        />
                        <span>
                          <span className="block type-caption text-text-low">
                            {formatDay(r.day)} · {durationLabel(r.effort_minutes)}
                            {r.mock && !exam.all_day ? ` · at ${formatTime(start)} if free` : ''}
                          </span>
                          <input
                            className="xs-what type-body"
                            value={r.title.startsWith(`${exam.title}: `) ? r.title.slice(exam.title.length + 2) : r.title}
                            aria-label={`What to do on ${formatDay(r.day)}`}
                            onChange={(e) => setPlan(rows.map((x, n) => (n === i ? { ...x, title: `${exam.title}: ${e.target.value}` } : x)))}
                          />
                        </span>
                      </li>
                    ))}
                    {examStop}
                  </ol>
                  <button type="button" className="xs-rule-btn" disabled={busy || kept.length === 0} onClick={() => void addPlan()}>
                    {busy ? 'Adding' : kept.length ? `Add ${kept.length} ${kept.length === 1 ? 'session' : 'sessions'} to the plan` : 'Every session is dropped'}
                    <i aria-hidden>→</i>
                  </button>
                </>
              )}
            </section>

            <section className="flex flex-col gap-4">
              <h3 className="xs-label">Breakdown</h3>
              <div className="xs-gauges">
                <div className="xs-gauge">
                  <b>
                    {d.weight != null ? d.weight : '—'}
                    {d.weight != null && <small>%</small>}
                  </b>
                  <div className="xs-share" aria-hidden>
                    <i style={{ width: `${Math.min(100, d.weight ?? 0)}%` }} />
                  </div>
                  <span className="xs-label">{d.weight != null ? `Of ${courseName ?? 'the course'}` : 'No weight set'}</span>
                </div>
                {d.grade != null && (
                  <div className="xs-gauge">
                    <b>
                      {d.grade}
                      <small>%</small>
                    </b>
                    <div className="xs-share" aria-hidden>
                      <i style={{ width: `${Math.min(100, d.grade)}%` }} />
                    </div>
                    <span className="xs-label">Your mark</span>
                  </div>
                )}
                <div className="xs-gauge">
                  <b>
                    {sessions.length ? done.length : '—'}
                    {sessions.length > 0 && <small>/{sessions.length}</small>}
                  </b>
                  <div className="xs-bar" aria-hidden>
                    {(sessions.length ? sessions : [null]).map((s, i) => (
                      <i key={s?.id ?? i} data-on={s?.status === 'done' || undefined} />
                    ))}
                  </div>
                  <span className="xs-label">{sessions.length ? 'Prep sessions done' : 'No prep sessions yet'}</span>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}
