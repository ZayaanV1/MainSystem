import { describe, it, expect } from 'vitest';
import { ALL_TOOLS } from '../../supabase/functions/_shared/tools';
import type { ConnectorCtx } from '../../supabase/functions/_shared/connector';

/*
 * plan_exam_prep, run against a small in-memory stand-in for the database.
 * Only what the tool asks of a supabase-js client is here; the replan it
 * runs afterwards meets a table it cannot read and says so, which the tool
 * reports rather than throws (replanAfter), so these tests see the writes.
 */

type Row = Record<string, unknown>;

function fakeDb(tables: Record<string, Row[]>) {
  let n = 0;
  return {
    tables,
    from(table: string) {
      const rows = (tables[table] ??= []);
      const filters: ((r: Row) => boolean)[] = [];
      let inserted: Row[] | null = null;
      let limit = Infinity;
      const result = () => {
        if (inserted) return inserted;
        return rows.filter((r) => filters.every((f) => f(r))).slice(0, limit);
      };
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), b),
        is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), b),
        gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), b),
        lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), b),
        limit: (x: number) => ((limit = x), b),
        insert: (row: Row | Row[]) => {
          inserted = (Array.isArray(row) ? row : [row]).map((r) => ({ id: `${table}-${++n}`, ...r }));
          rows.push(...inserted);
          return b;
        },
        delete: () => {
          // Applied when awaited, after the filters are known.
          const del = {
            eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), del),
            then: (ok: (v: { error: null }) => unknown) => {
              for (const r of rows.filter((x) => filters.every((f) => f(x)))) rows.splice(rows.indexOf(r), 1);
              return Promise.resolve({ error: null }).then(ok);
            },
          };
          return del;
        },
        maybeSingle: () => Promise.resolve({ data: result()[0] ?? null, error: null }),
        single: () => Promise.resolve({ data: result()[0] ?? null, error: null }),
        then: (ok: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: result(), error: null }).then(ok),
      };
      return b;
    },
  };
}

const EXAM = '11111111-2222-4333-8444-555555555555';
const tool = ALL_TOOLS.find((t) => t.name === 'plan_exam_prep')!;
const NOW = new Date('2026-11-01T12:00:00Z');

function setup(event: Row, extra: Record<string, Row[]> = {}) {
  const db = fakeDb({
    events: [{ id: EXAM, user_id: 'me', kind: 'exam', course_id: 'c1', all_day: false, weight_percent: null, topics: [], ...event }],
    assignments: [],
    planned_blocks: [],
    connector_changes: [],
    ...extra,
  });
  const ctx: ConnectorCtx = { db, userId: 'me', clientId: 'abood', tz: 'UTC', now: NOW };
  return { db, ctx };
}

const FINAL = { title: 'COEN 212 Final', starts_at: '2026-11-15T14:00:00.000Z', ends_at: '2026-11-15T17:00:00.000Z' };

describe('plan_exam_prep', () => {
  it('adds the spaced sessions, due when the exam starts, each held to its own day', async () => {
    const { db, ctx } = setup(FINAL);
    const out = JSON.parse(await tool.run({ event_id: EXAM }, ctx));
    const work = db.tables.assignments;
    expect(work.map((w) => w.start_after)).toEqual(['2026-11-05', '2026-11-08', '2026-11-11', '2026-11-13', '2026-11-14']);
    expect(work.every((w) => w.due_at === FINAL.starts_at && w.due_has_time === true && w.course_id === 'c1')).toBe(true);
    expect(work.every((w) => String(w.title).startsWith('COEN 212 Final: '))).toBe(true);
    expect(out.sessions).toHaveLength(5);
  });

  it('makes the practice exam as long as the real one and pins it at the exam\u2019s time when free', async () => {
    const { db, ctx } = setup(FINAL);
    const out = JSON.parse(await tool.run({ event_id: EXAM }, ctx));
    const mock = db.tables.assignments.find((w) => String(w.title).includes('practice exam'))!;
    expect(mock.effort_minutes).toBe(180);
    expect(db.tables.planned_blocks).toEqual([
      expect.objectContaining({ assignment_id: mock.id, starts_at: '2026-11-13T14:00:00.000Z', minutes: 180, pinned: true, state: 'planned' }),
    ]);
    expect(out.practice_exam).toMatch(/^pinned at 2026-11-13/);
  });

  it('records every row, so Undo can take the whole plan back, and says how many', async () => {
    const { db, ctx } = setup(FINAL);
    const out = JSON.parse(await tool.run({ event_id: EXAM }, ctx));
    const changes = db.tables.connector_changes;
    expect(changes).toHaveLength(6);
    expect(changes.every((c) => c.before === null && c.tool === 'plan_exam_prep')).toBe(true);
    expect(changes.filter((c) => c.target_table === 'planned_blocks')).toHaveLength(1);
    expect(out.undo).toContain('count 6');
  });

  it('gives sessions more time when the exam is worth more', async () => {
    const { db, ctx } = setup({ ...FINAL, weight_percent: '40.00' });
    await tool.run({ event_id: EXAM }, ctx);
    const first = db.tables.assignments[0];
    expect(first.effort_minutes).toBe(90);
  });

  it('leaves the practice exam where it fits when the exam\u2019s time is taken that day', async () => {
    const { db, ctx } = setup(FINAL, {
      events: [],
    });
    db.tables.events.push(
      { id: EXAM, user_id: 'me', kind: 'exam', course_id: 'c1', all_day: false, weight_percent: null, topics: [], ...FINAL },
      { id: 'lab', user_id: 'me', kind: 'lab', all_day: false, title: 'Lab', starts_at: '2026-11-13T15:00:00.000Z', ends_at: '2026-11-13T16:00:00.000Z' },
    );
    const out = JSON.parse(await tool.run({ event_id: EXAM }, ctx));
    expect(db.tables.planned_blocks).toEqual([]);
    expect(out.practice_exam).toMatch(/wherever it fits/);
    expect(out.undo).toContain('count 5');
  });

  it('plans an all-day exam to the start of its day, with nothing to pin', async () => {
    const { db, ctx } = setup({ title: 'ENGR 213 Midterm', starts_at: '2026-11-15T00:00:00.000Z', ends_at: null, all_day: true });
    const out = JSON.parse(await tool.run({ event_id: EXAM }, ctx));
    expect(db.tables.assignments.every((w) => w.due_at === '2026-11-15T00:00:00.000Z' && w.due_has_time === false)).toBe(true);
    expect(db.tables.assignments.find((w) => String(w.title).includes('practice exam'))!.effort_minutes).toBe(90);
    expect(db.tables.planned_blocks).toEqual([]);
    expect(out.practice_exam).toMatch(/no start time/);
  });

  it('shares the exam\u2019s saved topics between the study sessions', async () => {
    const { db, ctx } = setup({ ...FINAL, topics: ['Karnaugh maps', 'Flip-flops', 'FSMs'] });
    await tool.run({ event_id: EXAM }, ctx);
    expect(db.tables.assignments[0].title).toBe('COEN 212 Final: summary sheet for Karnaugh maps');
  });

  it('refuses an event that is not an exam or presentation', async () => {
    const { ctx } = setup({ ...FINAL, title: 'Gym', kind: 'other' });
    await expect(tool.run({ event_id: EXAM }, ctx)).rejects.toThrow(/not an exam/);
  });

  it('refuses an exam that has already started', async () => {
    const { ctx } = setup({ ...FINAL, starts_at: '2026-11-01T11:00:00.000Z', ends_at: '2026-11-01T14:00:00.000Z' });
    await expect(tool.run({ event_id: EXAM }, ctx)).rejects.toThrow(/already started/);
  });

  it('refuses to plan an exam twice', async () => {
    const { ctx } = setup(FINAL, { assignments: [{ id: 'a0', user_id: 'me', course_id: 'c1', title: 'COEN 212 Final: light review of the summary sheet' }] });
    await expect(tool.run({ event_id: EXAM }, ctx)).rejects.toThrow(/already planned/);
  });

  it('refuses someone else\u2019s exam', async () => {
    const { ctx } = setup({ ...FINAL, user_id: 'someone' });
    await expect(tool.run({ event_id: EXAM }, ctx)).rejects.toThrow(/No such item/);
  });

  it('is a write tool that is not a delete, so Abood saves it with Undo rather than asking first', () => {
    expect(tool.readOnly).toBe(false);
    expect(Boolean(tool.destructive)).toBe(false);
  });
});
