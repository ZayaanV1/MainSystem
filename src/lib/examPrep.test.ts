import { describe, expect, it } from 'vitest';
import { isExamEvent, prepSessions } from './examPrep';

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
