import { addDays, daysBetween, localDayKey, localHourMinute, startOfDayUTC, wallClockToUTC, type DayKey } from './time.ts';

/**
 * A prep plan for an exam: a few sessions, spaced out before it, that grow as
 * the exam gets closer, with the practice exam at the real exam's time.
 *
 * Spaced rather than crammed: the sessions sit 10, 7, 4, 2 and 1 days before
 * the exam, and only the ones still ahead are offered, so an exam on Thursday
 * planned on Monday gets three. Each is a concrete first move with a size,
 * not "study", which is the original paralysis in one word.
 *
 * Since 17 Dec 2026 (the competitor comparison: "auto-schedule for exams, not
 * meetings"), three things changed:
 *  - Study time ramps up toward the exam, and an exam worth more of the grade
 *    gets more of it (`weightScale`).
 *  - The timed practice exam is as long as the real one and, when the exam
 *    has a time, is pinned at that same time of day, so the practice runs in
 *    the hours the real one will.
 *  - Every session is due when the EXAM starts and may not start before its
 *    own day (start_after). Autoplan then places it on or after its day, and
 *    a missed session is planned again before the exam rather than becoming
 *    late work with no deadline left to plan against.
 *
 * Arithmetic only, no model: it works offline and costs nothing. Nothing is
 * written from here; the plan is shown to be edited, kept or dropped (rule 6),
 * or, when Abood makes it, saved visibly with Undo.
 */

export interface PrepSession {
  day: DayKey;
  title: string;
  effort_minutes: number;
  /** The practice exam: pinned at the real exam's clock time, when it has one. */
  mock?: boolean;
}

export interface PrepExam {
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  weight_percent?: number | null;
}

const STEPS: { before: number; title: string; minutes: number; mock?: boolean }[] = [
  { before: 10, title: 'Gather every topic onto one summary sheet', minutes: 45 },
  { before: 7, title: 'Work through the weakest topics', minutes: 60 },
  { before: 4, title: 'Practice problems, mixed topics', minutes: 75 },
  { before: 2, title: 'A practice exam, timed', minutes: 90, mock: true },
  { before: 1, title: 'Light review of the summary sheet', minutes: 30 },
];

const MOCK_MIN = 30;
const MOCK_MAX = 180;

/**
 * More of the grade, more time: a final worth 40% gets half again, a 10%
 * quiz three quarters. Unknown weight changes nothing. Steps are coarse on
 * purpose, because a weight is coarse and a block is placed in fives anyway.
 */
export function weightScale(weight: number | null | undefined): number {
  if (weight === null || weight === undefined || !Number.isFinite(weight)) return 1;
  if (weight >= 35) return 1.5;
  if (weight >= 25) return 1.25;
  if (weight <= 15) return 0.75;
  return 1;
}

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

/** How long the real exam is, in minutes, when its time says so. */
export function examMinutes(exam: Pick<PrepExam, 'starts_at' | 'ends_at' | 'all_day'>): number | null {
  if (exam.all_day || !exam.ends_at) return null;
  const m = Math.round((Date.parse(exam.ends_at) - Date.parse(exam.starts_at)) / 60_000);
  return m > 0 ? m : null;
}

export function prepSessions(
  examDay: DayKey,
  today: DayKey,
  opts: { weightPercent?: number | null; examMinutes?: number | null } = {},
): PrepSession[] {
  const ahead = daysBetween(today, examDay);
  if (ahead <= 0) return [];
  const scale = weightScale(opts.weightPercent);
  return STEPS.filter((s) => s.before <= ahead).map((s) => ({
    day: addDays(examDay, -s.before),
    title: s.title,
    // The practice exam is the real exam's length, not scaled: it is a rehearsal.
    effort_minutes: s.mock
      ? opts.examMinutes
        ? Math.min(MOCK_MAX, Math.max(MOCK_MIN, round5(opts.examMinutes)))
        : s.minutes
      : round5(s.minutes * scale),
    ...(s.mock ? { mock: true } : {}),
  }));
}

/** The plan for one exam event, in the account's zone. */
export function prepFor(exam: PrepExam, now: Date, tz: string): PrepSession[] {
  return prepSessions(localDayKey(new Date(exam.starts_at), tz), localDayKey(now, tz), {
    weightPercent: exam.weight_percent ?? null,
    examMinutes: examMinutes(exam),
  });
}

/** "COEN 212 Final: a practice exam, timed". */
export function sessionTitle(examTitle: string, s: Pick<PrepSession, 'title'>): string {
  return `${examTitle}: ${s.title.charAt(0).toLowerCase()}${s.title.slice(1)}`.slice(0, 200);
}

/**
 * When every session is due: the moment the exam starts, or the start of its
 * day when it has no time. That is the deadline that matters; the session's
 * own day goes in start_after.
 */
export function prepDue(exam: Pick<PrepExam, 'starts_at' | 'all_day'>, tz: string): { due_at: string; due_has_time: boolean } {
  if (!exam.all_day) return { due_at: exam.starts_at, due_has_time: true };
  return { due_at: startOfDayUTC(localDayKey(new Date(exam.starts_at), tz), tz).toISOString(), due_has_time: false };
}

/**
 * The practice exam's slot: its own day, at the real exam's clock time, for
 * its length. Null when the exam has no time to copy, or the slot would run
 * into the exam itself.
 */
export function mockSlot(exam: Pick<PrepExam, 'starts_at' | 'all_day'>, s: PrepSession, tz: string): { starts_at: string; minutes: number } | null {
  if (!s.mock || exam.all_day) return null;
  const { hour, minute } = localHourMinute(new Date(exam.starts_at), tz);
  const start = wallClockToUTC(s.day, hour, minute, 0, tz);
  if (start.getTime() + s.effort_minutes * 60_000 > Date.parse(exam.starts_at)) return null;
  return { starts_at: start.toISOString(), minutes: s.effort_minutes };
}

/** Whether a slot is clear of every busy interval, with Autoplan's buffer either side. */
export function slotIsFree(slot: { starts_at: string; minutes: number }, busy: { start: number; end: number }[], now: Date, bufferMinutes = 10): boolean {
  const start = Date.parse(slot.starts_at);
  const end = start + slot.minutes * 60_000;
  if (start <= now.getTime()) return false;
  const pad = bufferMinutes * 60_000;
  return !busy.some((b) => b.start < end + pad && b.end > start - pad);
}
