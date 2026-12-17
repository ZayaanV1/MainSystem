import { supabase } from './supabase';
import { activeTimezone } from './time';
import { mockSlot, slotIsFree, type PrepExam, type PrepSession } from '../../supabase/functions/_shared/examPrep';

/*
 * The plan itself lives with the server's code, so the course page and Abood
 * ("plan study for my COEN 212 final") build the same sessions.
 */
export { prepDue, prepFor, prepSessions, sessionTitle, weightScale, type PrepSession } from '../../supabase/functions/_shared/examPrep';

export type MockPin = 'pinned' | 'busy' | 'none';

/**
 * Pin the practice exam at the real exam's time of day, when that slot is
 * free on its day. Read online, like Autoplan: a pin against a calendar the
 * app cannot see could land on a class. When the slot is taken, or the read
 * fails, nothing is pinned and Autoplan places the session like any other.
 */
export async function pinMockExam(userId: string, exam: PrepExam, session: PrepSession, assignmentId: string, now = new Date()): Promise<MockPin> {
  const tz = activeTimezone();
  const slot = mockSlot(exam, session, tz);
  if (!slot) return 'none';
  const from = new Date(Date.parse(slot.starts_at) - 6 * 3_600_000).toISOString();
  const to = new Date(Date.parse(slot.starts_at) + (slot.minutes + 6 * 60) * 60_000).toISOString();
  const [events, blocks] = await Promise.all([
    supabase.from('events').select('starts_at, ends_at').eq('user_id', userId).eq('all_day', false).gte('starts_at', from).lt('starts_at', to).limit(200),
    supabase.from('planned_blocks').select('starts_at, minutes, assignment_id').eq('user_id', userId).eq('state', 'planned').gte('starts_at', from).lt('starts_at', to).limit(200),
  ]);
  if (events.error || blocks.error) return 'busy';
  const busy = [
    ...(events.data ?? []).map((e) => {
      const start = Date.parse(e.starts_at as string);
      return { start, end: e.ends_at ? Date.parse(e.ends_at as string) : start + 3_600_000 };
    }),
    // Blocks of other work hold their time; this session's own blocks are about to give way to the pin.
    ...(blocks.data ?? [])
      .filter((b) => b.assignment_id !== assignmentId)
      .map((b) => ({ start: Date.parse(b.starts_at as string), end: Date.parse(b.starts_at as string) + Number(b.minutes) * 60_000 })),
  ];
  if (!slotIsFree(slot, busy, now)) return 'busy';
  const { error } = await supabase.from('planned_blocks').insert({
    user_id: userId,
    assignment_id: assignmentId,
    starts_at: slot.starts_at,
    minutes: slot.minutes,
    state: 'planned',
    pinned: true,
    reason: 'Practice exam, at the time of day the real one starts',
  });
  return error ? 'busy' : 'pinned';
}
