import { useEffect, useState, type CSSProperties } from 'react';
import { Button } from './Button';
import { SectionHead } from './SectionHead';
import { Sheet } from './Sheet';
import { durationLabel } from '../lib/blocks';
import { prepSessions } from '../lib/examPrep';
import { flush } from '../lib/outbox';
import { addAssignment, assignmentDueAt, courseVar, setEventTopics, type Assignment, type Course, type PlannerEvent } from '../lib/planner';
import { supabase } from '../lib/supabase';
import { daysBetween, formatDay, formatTimeRange, localDayKey, todayKey, type DayKey } from '../lib/time';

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
 */

type Exam = Pick<PlannerEvent, 'id' | 'title' | 'kind' | 'starts_at' | 'ends_at' | 'all_day' | 'location' | 'course_id'>;

interface Details {
  topics: string[];
  weight: number | null;
  grade: number | null;
  sessions: Assignment[];
}

/** Prep sessions are the course's work titled "<exam>: …". */
const isPrepFor = (examTitle: string, a: Pick<Assignment, 'title'>) => a.title.startsWith(`${examTitle}: `);

async function loadDetails(exam: Exam): Promise<Details | null> {
  const work = supabase
    .from('assignments')
    .select('id, course_id, title, due_at, due_has_time, effort_minutes, actual_minutes, status, notes, start_by_override, remind_at, weight_percent, grade_percent, link');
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
    sessions: ((as.data ?? []) as Assignment[]).filter((a) => isPrepFor(exam.title, a)).sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? '')),
  };
}

const KIND: Record<string, string> = { exam: 'Exam', presentation: 'Presentation', lab: 'Lab', class: 'Class', other: 'Event' };

function untilLabel(day: DayKey, today: DayKey): string {
  const n = daysBetween(today, day);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n > 1) return `In ${n} days`;
  return 'Finished';
}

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
  const [plan, setPlan] = useState<{ day: DayKey; title: string; effort_minutes: number; keep: boolean }[] | null>(null);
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
  const suggested = prepSessions(examDay, today, topics).map((s) => ({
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
    for (const r of kept) {
      await addAssignment(userId, {
        title: r.title.trim(),
        course_id: exam.course_id,
        due_at: assignmentDueAt(r.day, null),
        due_has_time: false,
        effort_minutes: r.effort_minutes,
      });
    }
    // Sent before re-reading, or the list reads a plan half-written. Offline,
    // the flush ends without sending and the sync banner says so.
    await flush();
    setBusy(false);
    setPlan(null);
    setReload((n) => n + 1);
    onChanged?.();
  }

  const v = courseVar(course?.colour_index);
  const sessions = d?.sessions ?? [];
  const done = sessions.filter((s) => s.status === 'done');
  const minutes = (list: Assignment[]) => list.reduce((n, s) => n + (s.effort_minutes ?? 0), 0);

  return (
    <Sheet open dock title={exam.title} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-2 type-caption text-text-mid">
            {v && <span aria-hidden data-block className="chip-dot" style={{ '--b': `var(${v}-rgb)` } as CSSProperties} />}
            {[course?.code || course?.name, KIND[exam.kind] ?? 'Event'].filter(Boolean).join(' · ')}
          </span>
          <span className="type-h2 text-text-hi">{untilLabel(examDay, today)}</span>
          <span className="type-body text-text-mid">
            {formatDay(examDay)}
            {exam.all_day ? ', all day' : `, ${formatTimeRange(start, exam.ends_at ? new Date(exam.ends_at) : null)}`}
            {exam.location ? ` · ${exam.location}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap gap-3">
          {!full && (
            <Button variant="primary" onClick={() => setFull(true)}>
              Full details
            </Button>
          )}
          {course && onOpenCourse && <Button onClick={() => onOpenCourse(course.id)}>Open course</Button>}
          {onOpenDay && <Button variant="quiet" onClick={() => onOpenDay(examDay)}>Open day</Button>}
        </div>

        {full && details === null && <p className="type-note text-text-low">Loading the details.</p>}
        {full && details === 'failed' && (
          <div className="flex flex-col gap-3">
            <p className="type-body text-text-mid">The details did not load. Check the connection and try again.</p>
            <Button onClick={() => setReload((n) => n + 1)}>Try again</Button>
          </div>
        )}

        {full && d && (
          <>
            <section>
              <SectionHead title="Topics covered" count={topics.length || null} />
              {topics.length > 0 && (
                <div className="mat mb-3 flex flex-col">
                  {topics.map((t) => (
                    <div key={t} className="mat-row prep-row">
                      <span className="min-w-0 flex-1 type-label text-text-hi">{t}</span>
                      <Button variant="quiet" size="sm" aria-label={`Remove ${t}`} onClick={() => saveTopics(topics.filter((x) => x !== t))}>
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addTopic();
                }}
              >
                <input
                  className="well type-body min-w-0 flex-1"
                  value={draft}
                  placeholder={topics.length ? 'Another topic' : 'A topic, or several separated by commas'}
                  aria-label="Add a topic"
                  onChange={(e) => setDraft(e.target.value)}
                />
                <Button type="submit" disabled={!draft.trim()}>
                  Add
                </Button>
              </form>
            </section>

            <section>
              <SectionHead title="Study plan" count={sessions.length || null} />
              {sessions.length > 0 ? (
                <div className="mat flex flex-col">
                  {sessions.map((s) => (
                    <div key={s.id} className="mat-row prep-row" data-dropped={s.status === 'done' || undefined}>
                      <span className="min-w-0 flex-1">
                        <span className="block type-caption text-text-low">
                          {s.due_at ? formatDay(localDayKey(new Date(s.due_at))) : 'No date'}
                          {s.effort_minutes ? ` · ${durationLabel(s.effort_minutes)}` : ''}
                          {s.status === 'done' ? ' · Done' : ''}
                        </span>
                        <span className="block type-label text-text-hi">{s.title.slice(exam.title.length + 2)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : rows.length === 0 ? (
                <p className="type-body text-text-mid">There is no day left before it to plan for.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  <p className="type-note text-text-mid">
                    {rows.length} {rows.length === 1 ? 'session' : 'sessions'} before {formatDay(examDay)}, spaced out rather than all at the end
                    {topics.length ? ', with the topics shared between them' : ''}. Change any of them; nothing is added until you say.
                  </p>
                  <div className="mat flex flex-col">
                    {rows.map((r, i) => (
                      <div key={r.day} className="mat-row prep-row" data-dropped={!r.keep || undefined}>
                        <input
                          type="checkbox"
                          className="settings-switch"
                          checked={r.keep}
                          aria-label={`Keep the session on ${formatDay(r.day)}`}
                          onChange={(e) => setPlan(rows.map((x, n) => (n === i ? { ...x, keep: e.target.checked } : x)))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block type-caption text-text-low">
                            {formatDay(r.day)} · {durationLabel(r.effort_minutes)}
                          </span>
                          <input
                            className="prep-title type-label"
                            value={r.title}
                            aria-label={`What to do on ${formatDay(r.day)}`}
                            onChange={(e) => setPlan(rows.map((x, n) => (n === i ? { ...x, title: e.target.value } : x)))}
                          />
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="primary" disabled={busy || kept.length === 0} onClick={() => void addPlan()}>
                      {busy ? 'Adding' : kept.length ? `Add ${kept.length} ${kept.length === 1 ? 'session' : 'sessions'}` : 'Nothing kept'}
                    </Button>
                    {plan && (
                      <Button variant="quiet" onClick={() => setPlan(null)}>
                        Start over
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section>
              <SectionHead title="Breakdown" />
              <dl className="mat flex flex-col">
                <div className="mat-row prep-row">
                  <dt className="flex-1 type-label text-text-mid">Worth</dt>
                  <dd className="type-label text-text-hi tabular-nums">
                    {d.weight != null ? `${d.weight}% of ${course?.code || course?.name || 'the course'}` : 'No weight set'}
                  </dd>
                </div>
                {d.grade != null && (
                  <div className="mat-row prep-row">
                    <dt className="flex-1 type-label text-text-mid">Your mark</dt>
                    <dd className="type-label text-text-hi tabular-nums">{d.grade}%</dd>
                  </div>
                )}
                <div className="mat-row prep-row">
                  <dt className="flex-1 type-label text-text-mid">Prep sessions</dt>
                  <dd className="type-label text-text-hi tabular-nums">{sessions.length ? `${done.length} of ${sessions.length} done` : 'None added'}</dd>
                </div>
                {sessions.length > 0 && (
                  <div className="mat-row prep-row">
                    <dt className="flex-1 type-label text-text-mid">Prep time</dt>
                    <dd className="type-label text-text-hi tabular-nums">
                      {durationLabel(minutes(done))} of {durationLabel(minutes(sessions))}
                    </dd>
                  </div>
                )}
                <div className="mat-row prep-row">
                  <dt className="flex-1 type-label text-text-mid">Topics</dt>
                  <dd className="type-label text-text-hi tabular-nums">{topics.length || 'None listed'}</dd>
                </div>
              </dl>
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}
