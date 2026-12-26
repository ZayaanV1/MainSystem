import { describe, expect, it } from 'vitest';
import { isExamEvent, prepSessions } from './examPrep';
import {
  busyFrom,
  examMinutes,
  mockSlot,
  prepDue,
  prepFor,
  sessionDay,
  sessionTitle,
  slotIsFree,
  weightScale,
} from '../../supabase/functions/_shared/examPrep';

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

  it('spreads topics over the study sessions, in order, none dropped', () => {
    const s = prepSessions('2026-10-30', '2026-10-12', ['Limits', 'Derivatives', 'Chain rule', 'Integrals']);
    expect(s.map((x) => x.title)).toEqual([
      'Summary sheet for Limits, Derivatives',
      'Work through Chain rule',
      'Practice problems on Integrals',
      'A practice exam, timed',
      'Light review of the summary sheet',
    ]);
  });

  it('leaves a study session generic when there are fewer topics than sessions', () => {
    const s = prepSessions('2026-10-30', '2026-10-12', ['Limits']);
    expect(s[0].title).toBe('Summary sheet for Limits');
    expect(s[1].title).toBe('Work through the weakest topics');
  });

  it('puts every topic in the light review when no study session is left', () => {
    const s = prepSessions('2026-10-15', '2026-10-12', ['Limits', ' ', 'Integrals']);
    expect(s.map((x) => x.title)).toEqual(['A practice exam, timed', 'Light review: Limits, Integrals']);
  });
});

describe('isExamEvent', () => {
  it.each([
    [{ kind: 'exam', title: 'Anything' }, true],
    [{ kind: 'presentation', title: 'Pitch' }, true],
    // Mirrored before the sync classified titles: still an exam by name.
    [{ kind: 'other', title: 'COEN 212-F Final Exam – Digital Systems Design I' }, true],
    [{ kind: 'other', title: 'Deadline to submit documentation for exam accommodations' }, false],
    [{ kind: 'class', title: 'Exam review lecture' }, false],
    [{ kind: 'other', title: 'Gym' }, false],
  ] as const)('%o is %s', (e, want) => {
    expect(isExamEvent(e)).toBe(want);
  });
});

describe('session length follows the exam', () => {
  it('keeps the plain lengths when the exam has no weight', () => {
    expect(prepSessions('2026-10-30', '2026-10-12').map((s) => s.effort_minutes)).toEqual([60, 75, 60, 90, 30]);
    expect(weightScale(null)).toBe(1);
    expect(weightScale(undefined)).toBe(1);
    expect(weightScale('')).toBe(1);
    expect(weightScale('not a number')).toBe(1);
    expect(weightScale(0)).toBe(1);
  });

  it('gives more time to an exam worth more of the grade, and less to a small quiz', () => {
    const at = (w: number | string) => prepSessions('2026-10-30', '2026-10-12', [], { weightPercent: w }).map((s) => s.effort_minutes);
    expect(at(40)).toEqual([90, 115, 90, 90, 45]);
    expect(at('25.00')).toEqual([75, 95, 75, 90, 40]);
    expect(at(20)).toEqual([60, 75, 60, 90, 30]);
    expect(at(10)).toEqual([45, 55, 45, 90, 25]);
  });

  it('makes the practice exam as long as the real one, within sensible bounds', () => {
    const mock = (m: number | null) => prepSessions('2026-10-30', '2026-10-12', [], { examMinutes: m }).find((s) => s.mock)!;
    expect(mock(180).effort_minutes).toBe(180);
    expect(mock(50).effort_minutes).toBe(50);
    expect(mock(10).effort_minutes).toBe(30);
    expect(mock(300).effort_minutes).toBe(180);
    expect(mock(null).effort_minutes).toBe(90);
  });

  it('reads the exam’s length from its times, and none from an all-day or open-ended one', () => {
    expect(examMinutes({ starts_at: '2026-10-30T14:00:00Z', ends_at: '2026-10-30T16:30:00Z', all_day: false })).toBe(150);
    expect(examMinutes({ starts_at: '2026-10-30T14:00:00Z', ends_at: null, all_day: false })).toBeNull();
    expect(examMinutes({ starts_at: '2026-10-30T00:00:00Z', ends_at: '2026-10-31T00:00:00Z', all_day: true })).toBeNull();
    expect(examMinutes({ starts_at: '2026-10-30T14:00:00Z', ends_at: '2026-10-30T13:00:00Z', all_day: false })).toBeNull();
  });

  it('builds the plan for an event in the account’s zone', () => {
    // 01:00 UTC on the 30th is still the 29th in Montreal.
    const s = prepFor({ title: 'Final', starts_at: '2026-10-30T01:00:00Z', ends_at: '2026-10-30T03:00:00Z', all_day: false }, new Date('2026-10-12T15:00:00Z'), 'America/Toronto');
    expect(s.at(-1)!.day).toBe('2026-10-28');
    expect(s.find((x) => x.mock)!.effort_minutes).toBe(120);
  });
});

describe('when prep sessions are due', () => {
  it('is the moment a timed exam starts', () => {
    expect(prepDue({ starts_at: '2026-10-30T18:00:00Z', all_day: false }, 'America/Toronto')).toEqual({ due_at: '2026-10-30T18:00:00.000Z', due_has_time: true });
  });

  it('is the start of the day for an all-day exam', () => {
    expect(prepDue({ starts_at: '2026-10-30T04:00:00Z', all_day: true }, 'America/Toronto')).toEqual({ due_at: '2026-10-30T04:00:00.000Z', due_has_time: false });
  });

  it('lists a session by its own day, and an older one by its due day', () => {
    expect(sessionDay({ start_after: '2026-10-20', due_at: '2026-10-30T18:00:00Z' }, 'UTC')).toBe('2026-10-20');
    expect(sessionDay({ start_after: null, due_at: '2026-10-20T23:59:00Z' }, 'UTC')).toBe('2026-10-20');
    expect(sessionDay({ start_after: null, due_at: null }, 'UTC')).toBeNull();
  });

  it('titles a session after its exam, so the overlay finds it', () => {
    expect(sessionTitle('COEN 212 Final', 'A practice exam, timed')).toBe('COEN 212 Final: a practice exam, timed');
  });
});

describe('the practice exam’s slot', () => {
  const exam = { starts_at: '2026-10-30T14:00:00Z', all_day: false };
  const mock = { day: '2026-10-28', title: 'A practice exam, timed', effort_minutes: 120, mock: true };

  it('is the exam’s time of day, on the practice day', () => {
    expect(mockSlot(exam, mock, 'America/Toronto')).toEqual({ starts_at: '2026-10-28T14:00:00.000Z', minutes: 120 });
  });

  it('keeps the clock time across a change to winter time', () => {
    // 10:00 in Montreal on Nov 2 (the clocks went back on Nov 1) is 15:00 UTC;
    // 10:00 on Oct 31, still summer time, is 14:00 UTC.
    const s = mockSlot({ starts_at: '2026-11-02T15:00:00Z', all_day: false }, { ...mock, day: '2026-10-31' }, 'America/Toronto');
    expect(s?.starts_at).toBe('2026-10-31T14:00:00.000Z');
  });

  it('is none for an all-day exam, or a session that is not the practice exam', () => {
    expect(mockSlot({ ...exam, all_day: true }, mock, 'UTC')).toBeNull();
    expect(mockSlot(exam, { ...mock, mock: undefined }, 'UTC')).toBeNull();
  });

  it('is none when the practice would run into the exam itself', () => {
    expect(mockSlot(exam, { ...mock, day: '2026-10-30' }, 'UTC')).toBeNull();
  });

  it('is free only when it is ahead and nothing sits within the buffer', () => {
    const slot = { starts_at: '2026-10-28T14:00:00Z', minutes: 120 };
    const now = new Date('2026-10-20T12:00:00Z');
    expect(slotIsFree(slot, [], now)).toBe(true);
    expect(slotIsFree(slot, [], new Date('2026-10-28T15:00:00Z'))).toBe(false);
    const lab = busyFrom([{ starts_at: '2026-10-28T16:05:00Z', ends_at: '2026-10-28T17:00:00Z' }], [], 'a1');
    expect(slotIsFree(slot, lab, now)).toBe(false);
    const later = busyFrom([{ starts_at: '2026-10-28T16:15:00Z', ends_at: null }], [], 'a1');
    expect(slotIsFree(slot, later, now)).toBe(true);
  });

  it('does not count the practice exam’s own blocks as busy', () => {
    const own = busyFrom([], [{ starts_at: '2026-10-28T14:30:00Z', minutes: 60, assignment_id: 'a1' }], 'a1');
    const other = busyFrom([], [{ starts_at: '2026-10-28T14:30:00Z', minutes: 60, assignment_id: 'a2' }], 'a1');
    expect(own).toEqual([]);
    expect(other).toHaveLength(1);
  });
});
