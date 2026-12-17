import { formatDay, formatTime, localDayKey } from './time.ts';

/**
 * Texting work in, and hearing back when it is booked (17 Dec 2026, the
 * competitor comparison: "MATH 205 assignment due Friday" should add the work,
 * split it into steps, book the study blocks and reply with when they are).
 *
 * Two halves, both pure so they can be tested without a database:
 *  - `readSteps` checks the steps a model sends with add_work. They are the
 *    whole job in order, not the four first moves of a breakdown, so a step
 *    may run longer than forty minutes; the shape is still enforced here
 *    rather than trusted to the prompt.
 *  - `bookingLines` turns the blocks Autoplan placed into the sentence the
 *    reply ends with. The times come from the planned_blocks rows, never from
 *    the model, for the same reason the "Changed:" line comes from the undo
 *    log: a wrong time said confidently is the one mistake Abood may not make.
 */

export interface WorkStep {
  title: string;
  minutes: number | null;
}

export const MAX_STEPS = 8;
const MAX_STEP_TITLE = 300;
const MIN_STEP = 5;
const MAX_STEP = 240;

/**
 * Steps from a tool call's arguments. Anything that is not a list of steps is
 * refused with a reason the model can act on; an empty title is dropped, a
 * repeat is kept once, and minutes outside 5-240 are refused rather than
 * clamped, because clamping would book time nobody asked for.
 */
export function readSteps(raw: unknown): { steps: WorkStep[]; problem: string | null } {
  if (raw === undefined || raw === null) return { steps: [], problem: null };
  if (!Array.isArray(raw)) return { steps: [], problem: '"steps" must be a list of {title, minutes}.' };
  if (raw.length > MAX_STEPS) return { steps: [], problem: `At most ${MAX_STEPS} steps at once.` };
  const steps: WorkStep[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const item = (typeof entry === 'string' ? { title: entry } : entry) as { title?: unknown; minutes?: unknown } | null;
    const title = typeof item?.title === 'string' ? item.title.trim().replace(/\s+/g, ' ') : '';
    if (!title) continue;
    if (title.length > MAX_STEP_TITLE) return { steps: [], problem: `A step is longer than ${MAX_STEP_TITLE} characters.` };
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let minutes: number | null = null;
    if (item?.minutes !== undefined && item?.minutes !== null) {
      const n = Number(item.minutes);
      if (!Number.isFinite(n) || n < MIN_STEP || n > MAX_STEP) {
        return { steps: [], problem: `Step minutes must be between ${MIN_STEP} and ${MAX_STEP}.` };
      }
      minutes = Math.round(n);
    }
    steps.push({ title, minutes });
  }
  return { steps, problem: null };
}

/**
 * The estimate a piece of work gets: the person's own when they gave one,
 * otherwise the sum of its steps, but only when every step carries minutes.
 * One unsized step means the total would be a guess about that step too, and
 * Autoplan never invents an hour for unsized work.
 */
export function estimateFrom(own: number | null, steps: WorkStep[]): { minutes: number | null; fromSteps: boolean } {
  if (own !== null) return { minutes: own, fromSteps: false };
  if (!steps.length || steps.some((s) => s.minutes === null)) return { minutes: null, fromSteps: false };
  const total = steps.reduce((sum, s) => sum + (s.minutes as number), 0);
  return { minutes: Math.min(6000, total), fromSteps: true };
}

export function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

/** "2:00 – 3:30 p.m.", or both periods across noon. Same rule as the app's formatTimeRange. */
export function timeRange(start: Date, end: Date, tz: string): string {
  const a = formatTime(start, tz);
  const b = formatTime(end, tz);
  const pa = /\s*([ap]\.m\.)$/u.exec(a);
  const pb = /\s*([ap]\.m\.)$/u.exec(b);
  if (pa && pb && pa[1] === pb[1]) return `${a.slice(0, pa.index)} – ${b}`;
  return `${a} – ${b}`;
}

export interface BookingWork {
  id: string;
  title: string;
  effort_minutes: number | null;
  due_at: string | null;
  status: string;
}

export interface BookingBlock {
  assignment_id: string;
  starts_at: string;
  minutes: number;
  state: string;
  done_minutes?: number | null;
}

/** Blocks listed by name before the rest are counted. */
const LISTED = 4;

/**
 * One line per piece of work Abood just added or changed, saying when its
 * study time is. `factor` is Autoplan's calibration (factorFrom), so the
 * shortfall is measured against what the plan actually tried to book.
 * Finished work says nothing. Work with no estimate says why
 * nothing was booked and how to fix it, in one ask; work whose blocks fall
 * short of the estimate before it is due says by how much.
 */
export function bookingLines(work: BookingWork[], blocks: BookingBlock[], tz: string, now: Date, factor = 1): string[] {
  const lines: string[] = [];
  for (const w of work) {
    if (w.status === 'done') continue;
    const mine = blocks
      .filter((b) => b.assignment_id === w.id && b.state === 'planned' && Date.parse(b.starts_at) + b.minutes * 60_000 > now.getTime())
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    if (!w.effort_minutes) {
      if (w.due_at && Date.parse(w.due_at) > now.getTime()) {
        lines.push(`“${w.title}” has no estimate, so no study time is booked. Say roughly how long it will take and I will book it.`);
      }
      continue;
    }
    if (!mine.length) {
      lines.push(`No free study time was found for “${w.title}” in the next two weeks.`);
      continue;
    }
    const spans = mine.slice(0, LISTED).map((b) => {
      const start = new Date(b.starts_at);
      const end = new Date(start.getTime() + b.minutes * 60_000);
      return `${formatDay(localDayKey(start, tz), tz)}, ${timeRange(start, end, tz)}`;
    });
    if (mine.length > LISTED) spans.push(`${mine.length - LISTED} more`);
    const done = blocks
      .filter((b) => b.assignment_id === w.id && b.state === 'done')
      .reduce((s, b) => s + (b.done_minutes ?? b.minutes), 0);
    const booked = done + mine.reduce((s, b) => s + b.minutes, 0);
    const list = spans.join('; ');
    let line = `Booked for “${w.title}”: ${list}${list.endsWith('.') ? '' : '.'}`;
    // Blocks that come to less than the estimate, scaled the way Autoplan
    // scales it: the rest did not fit before the due date. Said in minutes,
    // the way the plan says it elsewhere.
    const needed = Math.ceil((w.effort_minutes * factor) / 5) * 5;
    if (w.due_at && booked < needed) {
      line += ` ${done ? 'With what is done, that is' : 'That is'} ${minutesLabel(booked)} of ${minutesLabel(needed)}; the rest does not fit before it is due.`;
    }
    lines.push(line);
  }
  return lines;
}
