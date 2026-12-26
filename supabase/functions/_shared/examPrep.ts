import { addDays, daysBetween, localDayKey, localHourMinute, startOfDayUTC, wallClockToUTC, type DayKey } from './time.ts';
import { kindOf } from './feedsync.ts';

/**
 * A prep plan for an exam: a few sessions, spaced out before it.
 *
 * Spaced rather than crammed: the sessions sit 10, 7, 4, 2 and 1 days before
 * the exam, and only the ones still ahead are offered, so an exam on Thursday
 * planned on Monday gets three. Each is a concrete first move with a size,
 * not "study", which is the original paralysis in one word.
 *
 * Shared by the exam overlay (components/ExamSheet.tsx) and the
 * plan_exam_prep tool Abood and connected apps use (tools.ts), so both build
 * the same sessions. Since 26 Dec 2026, rebuilt from the Dec 17 exam prep work
 * on the overlay:
 *  - An exam worth more of the grade gets longer study sessions
 *    (`weightScale`). An exam with no weight keeps the plain lengths.
 *  - The timed practice exam is as long as the real one, when the exam's
 *    time says how long, and is pinned at the time of day the real one
 *    starts when that slot is free (`mockSlot`, `slotIsFree`).
 *  - Every session is due when the EXAM starts and may not be planned
 *    before its own day (start_after). Autoplan then places it on or after
 *    its day, and a missed session is planned again before the exam instead
 *    of turning into late work with no deadline left to plan against.
 *
 * Arithmetic only, no model: it works offline and costs nothing. Nothing is
 * written from here.
 */

export interface PrepSession {
  day: DayKey;
  title: string;
  effort_minutes: number;
  /** The practice exam: as long as the real one, pinned at its time of day when free. */
  mock?: boolean;
}

/** The fields of an exam event the plan reads. */
export interface PrepExam {
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  weight_percent?: number | string | null;
}

const STEPS: { before: number; title: string; minutes: number; mock?: boolean }[] = [
  { before: 10, title: 'Gather every topic onto one summary sheet', minutes: 60 },
  { before: 7, title: 'Work through the weakest topics', minutes: 75 },
  { before: 4, title: 'Practice problems, mixed topics', minutes: 60 },
  { before: 2, title: 'A practice exam, timed', minutes: 90, mock: true },
  { before: 1, title: 'Light review of the summary sheet', minutes: 30 },
];

/** What a study session becomes when it is given topics to cover. */
const WITH_TOPICS: Record<number, string> = {
  10: 'Summary sheet for',
  7: 'Work through',
  4: 'Practice problems on',
};

/** The practice exam is never shorter or longer than this, whatever the calendar says. */
export const MOCK_MIN = 30;
export const MOCK_MAX = 180;

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

/**
 * More of the grade, more time: a final worth 40% gets half again, a 10%
 * quiz three quarters. No weight, or one that is not a number, changes
 * nothing. Coarse steps on purpose: a weight is coarse, and blocks are
 * placed in fives anyway.
 */
export function weightScale(weight: number | string | null | undefined): number {
  if (weight === null || weight === undefined || weight === '') return 1;
  const w = Number(weight);
  if (!Number.isFinite(w) || w <= 0) return 1;
  if (w >= 35) return 1.5;
  if (w >= 25) return 1.25;
  if (w <= 15) return 0.75;
  return 1;
}

/** How long the real exam runs, in minutes, when its times say so. */
export function examMinutes(exam: Pick<PrepExam, 'starts_at' | 'ends_at' | 'all_day'>): number | null {
  if (exam.all_day || !exam.ends_at) return null;
  const m = Math.round((Date.parse(exam.ends_at) - Date.parse(exam.starts_at)) / 60_000);
  return Number.isFinite(m) && m > 0 ? m : null;
}

/**
 * The sessions still ahead of an exam on `examDay`, planned on `today`.
 *
 * With topics, the study sessions (10, 7 and 4 days out) each take an even,
 * contiguous share of them, so the plan names what to open rather than
 * "the weakest topics". When none of those sessions is still ahead, the
 * light review names them all, since that is the only time left to see them.
 */
export function prepSessions(
  examDay: DayKey,
  today: DayKey,
  topics: string[] = [],
  opts: { weightPercent?: number | string | null; examMinutes?: number | null } = {},
): PrepSession[] {
  const ahead = daysBetween(today, examDay);
  if (ahead <= 0) return [];
  const steps = STEPS.filter((s) => s.before <= ahead);
  const named = topics.map((t) => t.trim()).filter(Boolean);
  const study = steps.filter((s) => s.before in WITH_TOPICS);
  const share = new Map<number, string[]>();
  if (named.length && study.length) {
    // Contiguous slices, the earlier sessions taking any remainder.
    let at = 0;
    study.forEach((s, i) => {
      const n = Math.ceil((named.length - at) / (study.length - i));
      share.set(s.before, named.slice(at, at + n));
      at += n;
    });
  } else if (named.length) {
    share.set(1, named);
  }
  const scale = weightScale(opts.weightPercent);
  return steps.map((s) => {
    const mine = share.get(s.before);
    const title = !mine?.length ? s.title : s.before === 1 ? `Light review: ${mine.join(', ')}` : `${WITH_TOPICS[s.before]} ${mine.join(', ')}`;
    // The practice exam is a rehearsal: the real exam's length, not scaled by weight.
    const effort_minutes = s.mock
      ? opts.examMinutes
        ? Math.min(MOCK_MAX, Math.max(MOCK_MIN, round5(opts.examMinutes)))
        : s.minutes
      : round5(s.minutes * scale);
    return { day: addDays(examDay, -s.before), title, effort_minutes, ...(s.mock ? { mock: true } : {}) };
  });
}

/** The plan for one exam event, in the account's zone. */
export function prepFor(exam: PrepExam, now: Date, tz: string, topics: string[] = []): PrepSession[] {
  return prepSessions(localDayKey(new Date(exam.starts_at), tz), localDayKey(now, tz), topics, {
    weightPercent: exam.weight_percent ?? null,
    examMinutes: examMinutes(exam),
  });
}

/** "COEN 212 Final: a practice exam, timed": the exam's title first, so the overlay finds its sessions. */
export function sessionTitle(examTitle: string, sessionTitleText: string): string {
  const t = sessionTitleText.trim();
  return `${examTitle}: ${t.charAt(0).toLowerCase()}${t.slice(1)}`.slice(0, 200);
}

/** Whether a piece of work is one of this exam's prep sessions. */
export const isPrepFor = (examTitle: string, a: { title: string }) => a.title.startsWith(`${examTitle}: `);

/**
 * When every session is due: the moment the exam starts, or the start of its
 * day when it has no time. That is the deadline that matters; the session's
 * own day goes in start_after.
 */
export function prepDue(exam: Pick<PrepExam, 'starts_at' | 'all_day'>, tz: string): { due_at: string; due_has_time: boolean } {
  if (!exam.all_day) return { due_at: new Date(exam.starts_at).toISOString(), due_has_time: true };
  return { due_at: startOfDayUTC(localDayKey(new Date(exam.starts_at), tz), tz).toISOString(), due_has_time: false };
}

/**
 * The day a prep session belongs to. Sessions made since 26 Dec say it in
 * start_after; older ones were due on their own day.
 */
export function sessionDay(a: { start_after?: string | null; due_at: string | null }, tz: string): DayKey | null {
  if (a.start_after) return a.start_after.slice(0, 10);
  return a.due_at ? localDayKey(new Date(a.due_at), tz) : null;
}

/**
 * The practice exam's slot: its own day, at the real exam's clock time, for
 * its length. Null when the exam has no time to copy (all day), or the slot
 * would run into the exam itself.
 */
export function mockSlot(exam: Pick<PrepExam, 'starts_at' | 'all_day'>, s: PrepSession, tz: string): { starts_at: string; minutes: number } | null {
  if (!s.mock || exam.all_day) return null;
  const { hour, minute } = localHourMinute(new Date(exam.starts_at), tz);
  const start = wallClockToUTC(s.day, hour, minute, 0, tz);
  if (start.getTime() + s.effort_minutes * 60_000 > Date.parse(exam.starts_at)) return null;
  return { starts_at: start.toISOString(), minutes: s.effort_minutes };
}

/** How far around the slot to look for anything already there. */
export function slotWindow(slot: { starts_at: string; minutes: number }): { from: string; to: string } {
  const start = Date.parse(slot.starts_at);
  return {
    from: new Date(start - 6 * 3_600_000).toISOString(),
    to: new Date(start + (slot.minutes + 6 * 60) * 60_000).toISOString(),
  };
}

/** Events and other work's planned blocks, as busy intervals. A block of `exceptId`'s own work does not count. */
export function busyFrom(
  events: { starts_at: string; ends_at: string | null }[],
  blocks: { starts_at: string; minutes: number; assignment_id: string }[],
  exceptId: string,
): { start: number; end: number }[] {
  return [
    ...events.map((e) => {
      const start = Date.parse(e.starts_at);
      return { start, end: e.ends_at ? Date.parse(e.ends_at) : start + 3_600_000 };
    }),
    ...blocks
      .filter((b) => b.assignment_id !== exceptId)
      .map((b) => ({ start: Date.parse(b.starts_at), end: Date.parse(b.starts_at) + Number(b.minutes) * 60_000 })),
  ];
}

/** Whether a slot is still ahead and clear of every busy interval, with Autoplan's buffer either side. */
export function slotIsFree(slot: { starts_at: string; minutes: number }, busy: { start: number; end: number }[], now: Date, bufferMinutes = 10): boolean {
  const start = Date.parse(slot.starts_at);
  const end = start + slot.minutes * 60_000;
  if (start <= now.getTime()) return false;
  const pad = bufferMinutes * 60_000;
  return !busy.some((b) => b.start < end + pad && b.end > start - pad);
}

/** The reason a pinned practice exam shows in the plan. */
export const MOCK_REASON = 'Practice exam, at the time of day the real one starts';

/** Whether an event gets a prep plan: an exam or presentation, or an unclassified event named as an exam. */
export function plansPrep(e: { kind: string; title: string }): boolean {
  return e.kind === 'exam' || e.kind === 'presentation' || (e.kind === 'other' && kindOf(e.title) === 'exam');
}
