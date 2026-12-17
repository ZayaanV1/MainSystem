import { addDays, daysBetween, type DayKey } from './time';
import { kindOf } from '../../supabase/functions/_shared/feedsync';
import type { PlannerEvent } from './planner';

/**
 * Whether an event is an exam or presentation, for opening the exam overlay.
 *
 * The kind when it says so, and otherwise the title, read the way the
 * calendar sync reads it: events mirrored before the sync classified titles,
 * or added by hand as "other", are still exams when they are called one.
 */
export const isExamEvent = (e: Pick<PlannerEvent, 'kind' | 'title'>) =>
  e.kind === 'exam' || e.kind === 'presentation' || (e.kind === 'other' && kindOf(e.title) === 'exam');

/**
 * A prep plan for an exam: a few sessions, spaced out before it.
 *
 * Spaced rather than crammed: the sessions sit 10, 7, 4, 2 and 1 days before
 * the exam, and only the ones still ahead are offered, so an exam on Thursday
 * planned on Monday gets three. Each is a concrete first move with a size,
 * not "study", which is the original paralysis in one word.
 *
 * Arithmetic only, no model: it works offline and costs nothing. Nothing is
 * written from here; the plan is shown to be edited, kept or dropped (rule 6).
 */

export interface PrepSession {
  day: DayKey;
  title: string;
  effort_minutes: number;
}

const STEPS: { before: number; title: string; minutes: number }[] = [
  { before: 10, title: 'Gather every topic onto one summary sheet', minutes: 60 },
  { before: 7, title: 'Work through the weakest topics', minutes: 75 },
  { before: 4, title: 'Practice problems, mixed topics', minutes: 60 },
  { before: 2, title: 'A practice exam, timed', minutes: 90 },
  { before: 1, title: 'Light review of the summary sheet', minutes: 30 },
];

/** What a study session becomes when it is given topics to cover. */
const WITH_TOPICS: Record<number, string> = {
  10: 'Summary sheet for',
  7: 'Work through',
  4: 'Practice problems on',
};

/**
 * With topics, the study sessions (10, 7 and 4 days out) each take an even,
 * contiguous share of them, so the plan names what to open rather than
 * "the weakest topics". When none of those sessions is still ahead, the
 * light review names them all, since that is the only time left to see them.
 */
export function prepSessions(examDay: DayKey, today: DayKey, topics: string[] = []): PrepSession[] {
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
  return steps.map((s) => {
    const mine = share.get(s.before);
    const title = !mine?.length ? s.title : s.before === 1 ? `Light review: ${mine.join(', ')}` : `${WITH_TOPICS[s.before]} ${mine.join(', ')}`;
    return { day: addDays(examDay, -s.before), title, effort_minutes: s.minutes };
  });
}
