import { courseCodeOf, normaliseCode } from '../../supabase/functions/_shared/feedsync';
import { refreshFeed } from './feeds';
import { flush } from './outbox';
import { addCourse, loadAllCourses, loadEvents, trackAsWork, untrackedDeadlines, type Course, type PlannerEvent } from './planner';
import { supabase } from './supabase';
import { addDays, localDayKey } from './time';

/**
 * Setting up a term from the calendars already subscribed.
 *
 * A Moodle calendar, a university timetable or a Google calendar that carries
 * either already names every course in its titles ("MATH 205 - Assignment 3
 * is due", "H435 - COEN 212-J - LEC"). Until now each course was typed by
 * hand, and each deadline tracked one tap at a time from Month. This reads
 * what the calendars already hold and offers it as one list: the courses the
 * planner does not have yet, and the deadlines no piece of work stands for.
 * Nothing is added until the button that says how many.
 */

export interface NewCourse {
  code: string;
  /** How many upcoming calendar events name it, so a stray code reads as one. */
  events: number;
}

export interface FoundDeadline {
  event: PlannerEvent;
  code: string | null;
}

export interface ImportPlan {
  courses: NewCourse[];
  deadlines: FoundDeadline[];
}

/** The code a course already answers to, from its code field or its name. */
function codeOfCourse(c: Pick<Course, 'code' | 'name'>): string | null {
  return normaliseCode(c.code) ?? normaliseCode(courseCodeOf(c.name));
}

/**
 * What the subscribed calendars hold that the planner does not.
 *
 * Only events from a subscribed calendar count: an event the account typed
 * itself was already put where it belongs. Archived courses count as known,
 * so last term's course is never made again from an old deadline.
 */
export function importPlan(
  events: readonly PlannerEvent[],
  courses: readonly Pick<Course, 'code' | 'name'>[],
  work: { title: string; due_at: string | null }[],
  now: Date,
): ImportPlan {
  const known = new Set(courses.map(codeOfCourse).filter((c): c is string => Boolean(c)));
  const upcoming = events.filter((e) => e.feed_id && Date.parse(e.starts_at) >= now.getTime());
  const counts = new Map<string, number>();
  for (const e of upcoming) {
    const code = normaliseCode(courseCodeOf(e.title));
    if (code && !known.has(code)) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return {
    courses: [...counts].map(([code, n]) => ({ code, events: n })).sort((a, b) => a.code.localeCompare(b.code)),
    deadlines: untrackedDeadlines(upcoming, work).map((event) => ({ event, code: normaliseCode(courseCodeOf(event.title)) })),
  };
}

/** How far ahead the import looks: the rest of a term. */
const HORIZON_DAYS = 150;

export async function loadImportPlan(now: Date = new Date()): Promise<ImportPlan & { known: Course[] }> {
  const today = localDayKey(now);
  const [events, known, work] = await Promise.all([
    loadEvents(today, addDays(today, HORIZON_DAYS)),
    loadAllCourses(),
    supabase.from('assignments').select('title, due_at').gte('due_at', now.toISOString()),
  ]);
  return { ...importPlan(events, known, (work.data ?? []) as { title: string; due_at: string | null }[], now), known };
}

/**
 * Add the courses and deadlines kept on the list.
 *
 * Courses go first, with ids made here, so each deadline can be filed under
 * the course its title names in the same pass. Each calendar is then synced
 * once, so its classes and exams pick up the new courses straight away
 * rather than at the next background sync.
 */
export async function runImport(
  userId: string,
  plan: { courses: string[]; deadlines: FoundDeadline[] },
  known: readonly Course[],
  feedIds: readonly string[],
): Promise<void> {
  const byCode = new Map<string, string>();
  for (const c of known) {
    const code = codeOfCourse(c);
    if (code && !c.archived) byCode.set(code, c.id);
  }
  let colour = known.filter((c) => !c.archived).length;
  for (const code of plan.courses) {
    const id = crypto.randomUUID();
    await addCourse(userId, code, (colour++ % 8) + 1, code, id);
    byCode.set(code, id);
  }
  for (const d of plan.deadlines) {
    await trackAsWork(userId, { ...d.event, course_id: d.event.course_id ?? (d.code ? byCode.get(d.code) ?? null : null) });
  }
  await flush();
  if (plan.courses.length) await Promise.all(feedIds.map((id) => refreshFeed(id).catch(() => undefined)));
}
