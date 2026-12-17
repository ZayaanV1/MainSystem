import { describe, expect, it } from 'vitest';
import { prepSessions } from '../../supabase/functions/_shared/examPrep';

describe('prepSessions', () => {
  it('spaces sessions 10, 7, 4, 2 and 1 days out when there is time', () => {
    expect(prepSessions('2026-10-30', '2026-10-12').map((s) => s.day)).toEqual([
      '2026-10-20',
      '2026-10-23',
      '2026-10-26',
      '2026-10-28',
      '2026-10-29',
    ]);
  });

  it('offers only the sessions still ahead', () => {
    // Thursday's exam, planned on Monday: 2 and 1 days out.
    const s = prepSessions('2026-10-15', '2026-10-12');
    expect(s.map((x) => x.title)).toEqual(['A practice exam, timed', 'Light review of the summary sheet']);
  });

  it('never schedules a session in the past or on the exam day', () => {
    for (const s of prepSessions('2026-10-20', '2026-10-12')) {
      expect(s.day >= '2026-10-12' && s.day < '2026-10-20').toBe(true);
    }
  });

  it('has nothing to offer once the exam is today or past', () => {
    expect(prepSessions('2026-10-12', '2026-10-12')).toEqual([]);
    expect(prepSessions('2026-10-01', '2026-10-12')).toEqual([]);
  });

  it('gives each session a size', () => {
    expect(prepSessions('2026-10-30', '2026-10-12').every((s) => s.effort_minutes > 0)).toBe(true);
  });
});

import { examMinutes, mockSlot, prepDue, prepFor, sessionTitle, slotIsFree, weightScale } from '../../supabase/functions/_shared/examPrep';

const TZ = 'America/Toronto';
// COEN 212 final, Thu 17 Dec 2026, 2:00-5:00 p.m. in Montreal.
const FINAL = { title: 'COEN 212 Final', starts_at: '2026-12-17T19:00:00Z', ends_at: '2026-12-17T22:00:00Z', all_day: false };

describe('study time that grows toward the exam', () => {
  it('ramps up session by session, apart from the light review the day before', () => {
    const m = prepSessions('2026-10-30', '2026-10-12').map((s) => s.effort_minutes);
    expect(m.slice(0, 3)).toEqual([45, 60, 75]);
    expect(m[4]).toBeLessThan(m[2]);
  });

  it('gives an exam worth more of the grade more time, and the practice exam its real length', () => {
    expect(weightScale(40)).toBe(1.5);
    expect(weightScale(10)).toBe(0.75);
    expect(weightScale(null)).toBe(1);
    const heavy = prepSessions('2026-10-30', '2026-10-12', { weightPercent: 40, examMinutes: 180 });
    expect(heavy.map((s) => s.effort_minutes)).toEqual([70, 90, 115, 180, 45]);
    expect(heavy.filter((s) => s.mock).map((s) => s.title)).toEqual(['A practice exam, timed']);
  });

  it('keeps the practice exam between half an hour and three hours', () => {
    expect(prepSessions('2026-10-30', '2026-10-12', { examMinutes: 20 }).find((s) => s.mock)?.effort_minutes).toBe(30);
    expect(prepSessions('2026-10-30', '2026-10-12', { examMinutes: 300 }).find((s) => s.mock)?.effort_minutes).toBe(180);
  });

  it('reads the exam’s length from its times, and none from an all-day exam', () => {
    expect(examMinutes(FINAL)).toBe(180);
    expect(examMinutes({ ...FINAL, all_day: true })).toBeNull();
    expect(examMinutes({ ...FINAL, ends_at: null })).toBeNull();
  });
});

describe('prep that is booked again when missed', () => {
  it('is due when the exam starts, so a missed session still has a deadline', () => {
    expect(prepDue(FINAL, TZ)).toEqual({ due_at: FINAL.starts_at, due_has_time: true });
    expect(prepDue({ ...FINAL, all_day: true, starts_at: '2026-12-17T05:00:00Z' }, TZ)).toEqual({ due_at: '2026-12-17T05:00:00.000Z', due_has_time: false });
  });

  it('plans from the account’s own day and names each session after the exam', () => {
    const s = prepFor(FINAL, new Date('2026-12-07T14:00:00Z'), TZ);
    expect(s.map((x) => x.day)).toEqual(['2026-12-07', '2026-12-10', '2026-12-13', '2026-12-15', '2026-12-16']);
    expect(sessionTitle(FINAL.title, s[3])).toBe('COEN 212 Final: a practice exam, timed');
  });
});

describe('the practice exam at the real exam’s time', () => {
  const sessions = prepFor(FINAL, new Date('2026-12-07T14:00:00Z'), TZ);
  const mock = sessions.find((s) => s.mock)!;

  it('sits on its own day at the time the exam starts, for the exam’s length', () => {
    expect(mockSlot(FINAL, mock, TZ)).toEqual({ starts_at: '2026-12-15T19:00:00.000Z', minutes: 180 });
  });

  it('is not pinned for an all-day exam, or for a session that is not the practice exam', () => {
    expect(mockSlot({ ...FINAL, all_day: true }, mock, TZ)).toBeNull();
    expect(mockSlot(FINAL, sessions[0], TZ)).toBeNull();
  });

  it('is pinned only when the slot, with a buffer, is clear and still ahead', () => {
    const slot = { starts_at: '2026-12-15T19:00:00.000Z', minutes: 180 };
    const now = new Date('2026-12-07T14:00:00Z');
    const at = (iso: string, mins: number) => ({ start: Date.parse(iso), end: Date.parse(iso) + mins * 60_000 });
    expect(slotIsFree(slot, [], now)).toBe(true);
    expect(slotIsFree(slot, [at('2026-12-15T20:00:00Z', 60)], now)).toBe(false);
    // A class ending five minutes before is inside the ten-minute buffer.
    expect(slotIsFree(slot, [at('2026-12-15T18:00:00Z', 55)], now)).toBe(false);
    expect(slotIsFree(slot, [at('2026-12-15T17:00:00Z', 60)], now)).toBe(true);
    expect(slotIsFree(slot, [], new Date('2026-12-16T00:00:00Z'))).toBe(false);
  });
});
