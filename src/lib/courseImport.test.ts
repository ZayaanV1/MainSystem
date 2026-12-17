import { describe, expect, it } from 'vitest';
import { importPlan } from './courseImport';
import type { PlannerEvent } from './planner';

const NOW = new Date('2026-12-01T12:00:00Z');
let n = 0;
const ev = (title: string, starts_at: string, feed_id: string | null = 'moodle'): PlannerEvent => ({
  id: `e${++n}`,
  course_id: null,
  title,
  kind: 'other',
  starts_at,
  ends_at: null,
  all_day: false,
  location: null,
  feed_id,
});

describe('courses and deadlines from the subscribed calendars', () => {
  const events = [
    ev('H435 - MATH 205-J - LEC', '2026-12-02T15:00:00Z'),
    ev('H435 - MATH 205-J - LEC', '2026-12-04T15:00:00Z'),
    ev('MATH 205 - Assignment 3 is due', '2026-12-05T04:59:00Z'),
    ev('COEN212 Lab report due', '2026-12-08T04:59:00Z'),
    ev('PHYS 205 - Quiz #3 is due', '2026-12-09T04:59:00Z'),
    // Already over, typed by hand, or with no code: none of these name a new course.
    ev('ENGR 201 - Quiz 1 is due', '2026-11-20T04:59:00Z'),
    ev('SOEN 287 study group', '2026-12-03T20:00:00Z', null),
    ev('Dentist', '2026-12-03T14:00:00Z'),
  ];
  const courses = [
    { name: 'Digital systems', code: 'COEN 212' },
    { name: 'PHYS 205 Mechanics', code: null },
  ];

  it('offers each course the planner does not have, once, with how often it comes up', () => {
    expect(importPlan(events, courses, [], NOW).courses).toEqual([{ code: 'MATH 205', events: 3 }]);
  });

  it('knows a course by its code field or by a code in its name, however it is spaced', () => {
    const codes = importPlan(events, [], [], NOW).courses.map((c) => c.code);
    expect(codes).toEqual(['COEN 212', 'MATH 205', 'PHYS 205']);
  });

  it('never makes last term’s course again from an old deadline', () => {
    const old = [ev('ENGR 201 - Quiz 2 is due', '2026-12-10T04:59:00Z')];
    expect(importPlan(old, [{ name: 'ENGR 201', code: null }], [], NOW).courses).toEqual([]);
  });

  it('lists only upcoming calendar deadlines no piece of work stands for, with the course they name', () => {
    const work = [{ title: 'PHYS 205 - Quiz #3 is due', due_at: '2026-12-09T04:59:00Z' }];
    const d = importPlan(events, courses, work, NOW).deadlines;
    expect(d.map((x) => [x.event.title, x.code])).toEqual([
      ['MATH 205 - Assignment 3 is due', 'MATH 205'],
      ['COEN212 Lab report due', 'COEN 212'],
    ]);
  });
});
