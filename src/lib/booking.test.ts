import { describe, it, expect } from 'vitest';
import { bookingLines, estimateFrom, readSteps, timeRange } from '../../supabase/functions/_shared/booking';
import { outcomeText } from '../../supabase/functions/_shared/aboodtools';
import { CONNECTOR_TOOLS } from '../../supabase/functions/_shared/connector';

const TZ = 'America/Toronto';
const NOW = new Date('2026-12-14T15:00:00Z'); // Mon 10:00 a.m. in Montreal

describe('steps sent with add_work', () => {
  it('keeps steps in order, trims them and drops empties and repeats', () => {
    const r = readSteps([
      { title: ' Read the question sheet ', minutes: 15 },
      { title: '' },
      { title: 'Solve questions 1 to 3', minutes: 60 },
      { title: 'read the question sheet', minutes: 10 },
      'Write up the answers',
    ]);
    expect(r.problem).toBeNull();
    expect(r.steps).toEqual([
      { title: 'Read the question sheet', minutes: 15 },
      { title: 'Solve questions 1 to 3', minutes: 60 },
      { title: 'Write up the answers', minutes: null },
    ]);
  });

  it('refuses minutes it would otherwise have to invent or clamp', () => {
    expect(readSteps([{ title: 'x', minutes: 2 }]).problem).toMatch(/between 5 and 240/);
    expect(readSteps([{ title: 'x', minutes: 600 }]).problem).toMatch(/between 5 and 240/);
    expect(readSteps('do it all').problem).toMatch(/must be a list/);
    expect(readSteps(Array.from({ length: 9 }, (_, i) => ({ title: `s${i}` }))).problem).toMatch(/At most 8/);
    expect(readSteps(undefined)).toEqual({ steps: [], problem: null });
  });
});

describe('the estimate a new piece of work gets', () => {
  const steps = [
    { title: 'a', minutes: 30 },
    { title: 'b', minutes: 45 },
  ];
  it('is their own when they gave one', () => {
    expect(estimateFrom(120, steps)).toEqual({ minutes: 120, fromSteps: false });
  });
  it('is the sum of the steps when every step is sized', () => {
    expect(estimateFrom(null, steps)).toEqual({ minutes: 75, fromSteps: true });
  });
  it('is nothing when any step is unsized, rather than a guess', () => {
    expect(estimateFrom(null, [...steps, { title: 'c', minutes: null }])).toEqual({ minutes: null, fromSteps: false });
    expect(estimateFrom(null, [])).toEqual({ minutes: null, fromSteps: false });
  });
});

describe('the line that says when work is booked', () => {
  const work = { id: 'w1', title: 'MATH 205 assignment 9', effort_minutes: 150, due_at: '2026-12-19T04:59:00Z', status: 'open' };
  const block = (starts_at: string, minutes: number, state = 'planned') => ({ assignment_id: 'w1', starts_at, minutes, state });

  it('names each block in the account’s zone, from the plan’s rows', () => {
    const lines = bookingLines(
      [work],
      [block('2026-12-15T19:00:00Z', 90), block('2026-12-14T19:00:00Z', 60), block('2026-12-13T19:00:00Z', 60)],
      TZ,
      NOW,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe('Booked for “MATH 205 assignment 9”: Mon, Dec 14, 2:00 – 3:00 p.m.; Tue, Dec 15, 2:00 – 3:30 p.m.');
  });

  it('says how much did not fit before the due date', () => {
    const [line] = bookingLines([work], [block('2026-12-15T19:00:00Z', 90)], TZ, NOW);
    expect(line).toMatch(/That is 1 h 30 of 2 h 30; the rest does not fit before it is due\.$/);
  });

  it('counts finished blocks as progress, and scales by the calibration', () => {
    const done = { ...block('2026-12-12T19:00:00Z', 60, 'done'), done_minutes: 60 };
    expect(bookingLines([work], [done, block('2026-12-15T19:00:00Z', 90)], TZ, NOW)[0]).not.toMatch(/does not fit/);
    expect(bookingLines([work], [done, block('2026-12-15T19:00:00Z', 90)], TZ, NOW, 2)[0]).toMatch(/With what is done, that is 2 h 30 of 5 h/);
  });

  it('asks once for an estimate instead of inventing one', () => {
    expect(bookingLines([{ ...work, effort_minutes: null }], [], TZ, NOW)).toEqual([
      '“MATH 205 assignment 9” has no estimate, so no study time is booked. Say roughly how long it will take and I will book it.',
    ]);
  });

  it('says nothing for finished work or unsized work with no date ahead', () => {
    expect(bookingLines([{ ...work, status: 'done' }], [block('2026-12-15T19:00:00Z', 90)], TZ, NOW)).toEqual([]);
    expect(bookingLines([{ ...work, effort_minutes: null, due_at: null }], [], TZ, NOW)).toEqual([]);
  });

  it('counts the rest after four blocks', () => {
    const many = [15, 16, 17, 18, 19, 20].map((d) => block(`2026-12-${d}T14:00:00Z`, 30));
    expect(bookingLines([{ ...work, effort_minutes: 180, due_at: null }], many, TZ, NOW)[0]).toMatch(/; 2 more\.$/);
  });

  it('writes both periods only across noon', () => {
    expect(timeRange(new Date('2026-12-15T16:30:00Z'), new Date('2026-12-15T18:00:00Z'), TZ)).toBe('11:30 a.m. – 1:00 p.m.');
  });

  it('follows the Changed line in the reply', () => {
    const text = outcomeText({ done: ['Added “Lab 4”'], failed: [], booked: ['Booked for “Lab 4”: Tue, Dec 15, 2:00 – 3:30 p.m.'] });
    expect(text.split('\n\n')).toEqual([
      'Changed: Added “Lab 4”. Say "undo" to take it back, or use Settings, Connected apps.',
      'Booked for “Lab 4”: Tue, Dec 15, 2:00 – 3:30 p.m.',
    ]);
  });
});

describe('add_work with steps, against a recording database', () => {
  function fakeDb() {
    const writes: { table: string; op: string; rows: unknown }[] = [];
    const result = (data: unknown) => {
      const chain: Record<string, unknown> = {};
      for (const k of ['eq', 'in', 'is', 'order', 'limit', 'select', 'ilike', 'not', 'gte', 'lt', 'neq', 'maybeSingle']) chain[k] = () => chain;
      chain.single = () => Promise.resolve({ data, error: null });
      chain.then = (ok: (v: { data: unknown; error: null }) => void) => ok({ data, error: null });
      return chain;
    };
    const db = {
      from: (table: string) => ({
        select: () => result(table === 'courses' ? [] : []),
        insert: (rows: unknown) => {
          writes.push({ table, op: 'insert', rows });
          const row = Array.isArray(rows) ? rows : { id: '00000000-0000-0000-0000-000000000001', status: 'open', grade_percent: null, ...(rows as object) };
          return result(row);
        },
        delete: () => (writes.push({ table, op: 'delete', rows: null }), result(null)),
      }),
    };
    return { db, writes };
  }

  it('saves the steps with the work and takes its estimate from them', async () => {
    const { db, writes } = fakeDb();
    // The unwrapped tool: the wrapped one also replans, which this fake cannot answer.
    const plain = CONNECTOR_TOOLS.find((t) => t.name === 'add_work')!;
    await plain.run(
      {
        title: 'Assignment 9',
        due_date: '2026-12-18',
        steps: [
          { title: 'Read questions 1 to 6', minutes: 20 },
          { title: 'Solve questions 1 to 3', minutes: 60 },
        ],
      },
      { db, userId: 'me', clientId: 'abood', tz: TZ, now: NOW },
    );
    const work = writes.find((w) => w.table === 'assignments')!.rows as Record<string, unknown>;
    expect(work.effort_minutes).toBe(80);
    const steps = writes.find((w) => w.table === 'subtasks')!.rows as Record<string, unknown>[];
    expect(steps.map((r) => [r.title, r.position, r.user_id])).toEqual([
      ['Read questions 1 to 6', 0, 'me'],
      ['Solve questions 1 to 3', 1, 'me'],
    ]);
    const change = writes.find((w) => w.table === 'connector_changes')!.rows as Record<string, unknown>;
    expect(change.summary).toBe('Added “Assignment 9” (2 steps, about 1 h 20, from its steps)');
  });
});
