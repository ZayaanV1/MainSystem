import { describe, expect, it } from 'vitest';
import { meetingDays } from '../../supabase/functions/_shared/classes';
import { parseIcs } from '../../supabase/functions/_shared/icsparse';
import { courseIn, pasteKind, sourceIndex, weeklyClasses } from './intake';

const COURSES = [
  { id: 'a', name: 'Digital Systems', code: 'COEN 212' },
  { id: 'b', name: 'Organization', code: 'COEN 311' },
];
const today = '2026-10-14';

describe('what was pasted', () => {
  it('tells the three apart', () => {
    expect(pasteKind('', COURSES, today)).toBeNull();
    expect(pasteKind('begin:vcalendar\nVERSION:2.0', COURSES, today)).toBe('timetable');
    expect(pasteKind('COEN 311: Lab report, Oct 20, 3h', COURSES, today)).toBe('list');
    expect(pasteKind('Email the TA', COURSES, today)).toBe('list');
    expect(pasteKind(Array.from({ length: 12 }, (_, i) => `Lab ${i + 1}, Nov ${i + 1}`).join('\n'), COURSES, today)).toBe('list');
    expect(pasteKind('Evaluation\nProblem set 1 (5%) due Oct 16\nMidterm 25% Oct 30', COURSES, today)).toBe('syllabus');
    expect(pasteKind('Course outline\nInstructor\nOffice hours\nTextbook\nMidterm, Oct 21', COURSES, today)).toBe('syllabus');
  });
});

describe('where an item came from', () => {
  const lines = ['Midterm 25%, project 5%', '', 'Lab 1 report, Oct 6', 'Midterm: October 21 at 18:00', 'Lab 10 report, Dec 1'];
  it('believes a quote only when it is in the text', () => {
    expect(sourceIndex(lines, { title: 'Midterm exam', source_line: 'Midterm: October 21 at 18:00' })).toBe(3);
    expect(sourceIndex(lines, { title: 'Quiz', source_line: 'Quiz, October 9' })).toBe(-1);
  });
  it('falls back to the title, on whole words', () => {
    expect(sourceIndex(lines, { title: 'Midterm' })).toBe(3);
    expect(sourceIndex(lines, { title: 'Lab 1' })).toBe(2);
    expect(sourceIndex(lines, { title: 'project' })).toBe(0);
  });
});

it('finds the course a text names, however its code is spaced', () => {
  expect(courseIn('H 937 - COEN212-U - LEC', COURSES)).toBe('a');
  expect(courseIn('COEN-311 outline. Prerequisite: COEN 212', COURSES)).toBe('b');
  expect(courseIn('Yoga', COURSES)).toBeNull();
});

describe('a calendar file as classes', () => {
  const ev = (uid: string, name: string, start: string, end: string, extra = '') =>
    `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${name}\r\nDTSTART;TZID=America/Toronto:${start}\r\nDTEND;TZID=America/Toronto:${end}\r\n${extra}END:VEVENT\r\n`;
  const read = (body: string) => weeklyClasses(parseIcs(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`, 'America/Toronto').events);

  it('joins the days of one class and keeps every date it had', () => {
    const { classes, others } = read(
      ev('1', 'COEN 311 LEC', '20261005T101500', '20261005T113000', 'RRULE:FREQ=WEEKLY;COUNT=6\r\n') +
        ev('2', 'COEN 311 LEC', '20261007T101500', '20261007T113000') +
        ev('4', 'COEN 311 LEC', '20261021T101500', '20261021T113000', 'RRULE:FREQ=WEEKLY;COUNT=3\r\n') +
        ev('3', 'Final exam', '20261210T090000', '20261210T120000'),
    );
    expect(classes).toHaveLength(1);
    expect(classes[0].pattern.weekdays).toEqual([1, 3]);
    expect(classes[0].pattern.skip_days).toEqual(['2026-10-14']);
    expect(meetingDays(classes[0].pattern)).toEqual(classes[0].days);
    expect(others.map((e) => e.summary)).toEqual(['Final exam']);
  });

  it('reads separate entries for each session as one class', () => {
    const { classes, others } = read(
      ['20261006', '20261013', '20261020'].map((d, i) => ev(String(i), 'Lab', `${d}T090000`, `${d}T114500`)).join(''),
    );
    expect(classes[0].days).toEqual(['2026-10-06', '2026-10-13', '2026-10-20']);
    expect(others).toEqual([]);
  });

  it('leaves a few scattered dates as events', () => {
    const { classes, others } = read(
      ev('1', 'Review', '20261001T090000', '20261001T100000') + ev('2', 'Review', '20261203T090000', '20261203T100000'),
    );
    expect(classes).toEqual([]);
    expect(others).toHaveLength(2);
  });
});
