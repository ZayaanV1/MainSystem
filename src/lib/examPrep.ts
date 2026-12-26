import { supabase } from './supabase';
import { activeTimezone } from './time';
import type { PlannerEvent } from './planner';
import {
  busyFrom,
  mockSlot,
  MOCK_REASON,
  plansPrep,
  slotIsFree,
  slotWindow,
  type PrepExam,
  type PrepSession,
} from '../../supabase/functions/_shared/examPrep';

/*
 * The plan itself lives with the server's code (_shared/examPrep.ts), so the
 * exam overlay and Abood or a connected app ("plan study for my COEN 212
 * final") build the same sessions.
 */
export { examMinutes, isPrepFor, prepDue, prepSessions, sessionDay, weightScale } from '../../supabase/functions/_shared/examPrep';

/**
 * Whether an event is an exam or presentation, for opening the exam overlay.
 *
 * The kind when it says so, and otherwise the title, read the way the
 * calendar sync reads it: events mirrored before the sync classified titles,
 * or added by hand as "other", are still exams when they are called one.
 */
export const isExamEvent = (e: Pick<PlannerEvent, 'kind' | 'title'>) => plansPrep(e);

/** pinned: at the exam's time; busy: that time is taken; failed: could not check or write; none: nothing to pin. */
export type MockPin = 'pinned' | 'busy' | 'failed' | 'none';

/**
 * Pin the practice exam at the real exam's time of day, when that slot is
 * free on its day. Read online, like Autoplan: a pin against a calendar the
 * app cannot see could land on a class. When the slot is taken, or the read
 * fails, nothing is pinned and Autoplan places the session like any other.
 */
export async function pinMockExam(
  userId: string,
  exam: PrepExam,
  session: PrepSession,
  assignmentId: string,
  now = new Date(),
): Promise<MockPin> {
  const slot = mockSlot(exam, session, activeTimezone());
  if (!slot) return 'none';
  const { from, to } = slotWindow(slot);
  const [events, blocks] = await Promise.all([
    supabase.from('events').select('starts_at, ends_at').eq('user_id', userId).eq('all_day', false).gte('starts_at', from).lt('starts_at', to).limit(200),
    supabase.from('planned_blocks').select('starts_at, minutes, assignment_id').eq('user_id', userId).eq('state', 'planned').gte('starts_at', from).lt('starts_at', to).limit(200),
  ]);
  if (events.error || blocks.error) return 'failed';
  const busy = busyFrom(
    (events.data ?? []) as { starts_at: string; ends_at: string | null }[],
    (blocks.data ?? []) as { starts_at: string; minutes: number; assignment_id: string }[],
    assignmentId,
  );
  if (!slotIsFree(slot, busy, now)) return 'busy';
  const { error } = await supabase.from('planned_blocks').insert({
    user_id: userId,
    assignment_id: assignmentId,
    starts_at: slot.starts_at,
    minutes: slot.minutes,
    state: 'planned',
    pinned: true,
    reason: MOCK_REASON,
  });
  // A unique slot (0066) or a session that has not synced yet: Autoplan places it instead.
  return error ? 'failed' : 'pinned';
}
