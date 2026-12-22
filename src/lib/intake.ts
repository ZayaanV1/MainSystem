import type { ParsedEvent } from '../../supabase/functions/_shared/icsparse';
import { MAX_CLASSES, classDays, clockMinutes, type ClassPattern } from '../../supabase/functions/_shared/classes';
import { parseBulk, type CourseRef } from './bulk';
import { isoWeekday, todayKey, type DayKey } from './time';

/**
 * What the one paste box on Courses was given, and what can be worked out
 * from it without a model: which of the three readers it needs, which line of
 * a syllabus an item came from, and which entries of a calendar file are a
 * class that meets every week.
 */

export type PasteKind = 'timetable' | 'syllabus' | 'list';

/**
 * A calendar file says so. A list is short, or mostly lines with a date on
 * them, and never states a percentage: it is read here, offline, for nothing.
 * Everything else is a syllabus, which costs a model call. The guess is shown
 * under the box and can be switched there.
 */
export function pasteKind(text: string, courses: CourseRef[] = [], today: DayKey = todayKey()): PasteKind | null {
  if (!text.trim()) return null;
  if (/BEGIN:VCALENDAR/i.test(text)) return 'timetable';
  if (/\d\s*%/.test(text)) return 'syllabus';
  const rows = parseBulk(text, courses, today);
  const dated = rows.filter((r) => r.dueDay).length;
  return rows.length <= 3 && text.length < 400 ? 'list' : dated * 2 >= rows.length ? 'list' : 'syllabus';
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The line of the pasted syllabus an item was read from, or -1.
 *
 * The reader quotes the line, and the quote is only believed if it is really
 * in the text. Without one it falls back to the last line that starts with
 * the title, then the last that contains it: a marking scheme names an item
 * first and the schedule dates it later.
 */
export function sourceIndex(lines: string[], item: { title: string; source_line?: string | null }): number {
  const all = lines.map(plain);
  const quote = plain(item.source_line ?? '');
  if (quote) {
    const exact = all.lastIndexOf(quote);
    if (exact >= 0) return exact;
    const inside = all.findLastIndex((l) => l.includes(quote));
    if (inside >= 0) return inside;
  }
  const title = plain(item.title);
  if (!title) return -1;
  const starts = all.findLastIndex((l) => `${l} `.startsWith(`${title} `));
  return starts >= 0 ? starts : all.findLastIndex((l) => ` ${l} `.includes(` ${title} `));
}

/** The course a text names by its code, however the code is spaced. */
export function courseIn(text: string, courses: CourseRef[]): string | null {
  const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const hay = squash(text);
  const found = courses
    .filter((c) => c.code && squash(c.code).length > 2 && hay.includes(squash(c.code)))
    .sort((a, b) => hay.indexOf(squash(a.code as string)) - hay.indexOf(squash(b.code as string)));
  return found[0]?.id ?? null;
}

export interface FoundClass {
  title: string;
  location: string | null;
  pattern: ClassPattern;
  days: DayKey[];
}

/**
 * A calendar file's entries, as the classes they describe.
 *
 * Schools export a lecture either as one repeating entry or as thirteen
 * separate ones, and Monday's and Wednesday's as two. Entries with the same
 * name, room and times are one class. Whatever does not hold a steady weekly
 * shape (a one-off exam, an entry with no end, a time that moves with the
 * clocks) is left as the plain events it already was, never bent into one.
 */
export function weeklyClasses(events: ParsedEvent[]): { classes: FoundClass[]; others: ParsedEvent[] } {
  const groups = new Map<string, ParsedEvent[]>();
  const others: ParsedEvent[] = [];
  for (const e of events) {
    const steady = e.time && e.endTime && e.occurrences.every((o) => o.time === e.time);
    if (!steady || (clockMinutes(e.endTime as string) ?? 0) <= (clockMinutes(e.time as string) ?? 0)) {
      others.push(e);
      continue;
    }
    const key = JSON.stringify([e.summary, e.location, e.time, e.endTime]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }

  const classes: FoundClass[] = [];
  for (const group of groups.values()) {
    const days = [...new Set(group.flatMap((e) => e.days))].sort();
    const base: ClassPattern = {
      weekdays: [...new Set(days.map(isoWeekday))].sort((a, b) => a - b),
      start_time: group[0].time as string,
      end_time: group[0].endTime as string,
      first_day: days[0],
      last_day: days[days.length - 1],
      skip_days: [],
    };
    const have = new Set(days);
    const all = classDays(base);
    const skip_days = all.filter((d) => !have.has(d));
    // Up to every second week off is still a class; sparser than that is a
    // handful of dates, and so is a run longer than one class may hold.
    if (days.length < 2 || skip_days.length > days.length || all.length >= MAX_CLASSES) {
      others.push(...group);
      continue;
    }
    classes.push({ title: group[0].summary, location: group[0].location, pattern: { ...base, skip_days }, days });
  }
  return { classes, others };
}
