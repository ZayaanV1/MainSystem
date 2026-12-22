import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { CourseFolders } from '../components/CourseFolder';
import { EmptyState } from '../components/EmptyState';
import { Field } from '../components/Field';
import { SheetPresence } from '../components/Sheet';
import { ClassSheet } from './ClassSheet';
import { CoursePage } from './CoursePage';
import { DeadlineCheck, type Draft } from './DeadlineCheck';
import { EveryWeek } from './EveryWeek';
import { RepeatingWork } from './RepeatingWork';
import { SeriesSheet } from './SeriesSheet';
import { TimetableCheck } from './TimetableCheck';
import { useAuth } from '../lib/auth';
import { readFile, readSyllabus } from '../lib/assist';
import { parseBulk } from '../lib/bulk';
import { loadClasses, type ClassSummary } from '../lib/classes';
import { courseGrades, gradeSummary } from '../lib/grades';
import { popEntry } from '../lib/history';
import { courseIn, pasteKind, type PasteKind } from '../lib/intake';
import { EASE } from '../lib/motion';
import { moduleOn, usePreferences } from '../lib/preferences';
import { currentRoute, formatRoute } from '../lib/route';
import {
  addCourse,
  courseVar,
  loadAllCourses,
  loadSeries,
  loadWeightedWork,
  setCourseArchived,
  type Assignment,
  type Course,
  type SeriesSummary,
} from '../lib/planner';
import { activeTimezone, localDayKey } from '../lib/time';
import { parseIcs, type ParseResult } from '../../supabase/functions/_shared/icsparse';
import '../styles/plan.css';

/** What was read, waiting to be checked. Nothing in here has been written. */
type Review =
  | { kind: 'syllabus' | 'list'; drafts: Draft[]; text: string; warnings: string[]; courseId: string | null }
  | { kind: 'timetable'; parsed: ParseResult }
  | { kind: 'repeat' };

/** The last "Course outline" answered, so coming back to the screen does not answer it again. */
let answered = 0;

/** The reader is given this much of a paste (MAX_TEXT_LENGTH in functions/assist). */
const READ_LIMIT = 8_000;

const SAYS: Record<PasteKind, string> = {
  timetable: 'This is a calendar file. It becomes your weekly classes.',
  syllabus: 'This looks like a syllabus. You check every date before it is added.',
  list: 'One deadline per line. You check them before they are added.',
};

/**
 * Courses, and where a semester gets loaded in one go.
 *
 * Manual entry of a semester's deadlines never gets done. An incomplete
 * calendar is an untrusted calendar, and an untrusted calendar stops being
 * opened. So there is one box for whatever the school gave you, and each kind
 * of paste opens its own page to check it.
 *
 * That page is not optional and not a convenience. Rule 6: nothing parsed is
 * written until it has been shown.
 */
export function Plan({ courses, assignments, outlineAsk = 0, onChanged, onOpenWork, onAddWork }: {
  courses: Course[];
  /** Open work, shown as the cards inside each course's folder. */
  assignments?: Assignment[];
  /** Goes up each time "Course outline" is chosen elsewhere, to bring the box into view. */
  outlineAsk?: number;
  onChanged: () => void;
  onOpenWork?: (id: string) => void;
  /** New work, already filed under the course. */
  onAddWork?: (courseId: string) => void;
}) {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const prefs = usePreferences();

  /*
   * A course's page is an address under Courses (/plan/<id>), so Back
   * returns to the list and a reload stays on the page. It slides in from
   * the right and back out to the left, as Settings' pages do (rule 12).
   */
  const [courseId, setCourseId] = useState<string | null>(() => currentRoute().course ?? null);
  const stage = useRef<HTMLDivElement>(null);
  const direction = useRef<1 | -1>(1);
  const [review, setReview] = useState<Review | null>(null);
  useEffect(() => {
    const onPop = () => {
      const r = currentRoute();
      if (r.screen !== 'plan') return;
      if (!window.history.state?.review) setReview(null);
      direction.current = r.course ? 1 : -1;
      setCourseId(r.course ?? null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    const el = stage.current;
    if (!el || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ opacity: 0, transform: `translateX(${direction.current * 28}px)` }, { opacity: 1, transform: 'none' }], {
      duration: 320,
      easing: EASE.glide,
    });
  }, [courseId, review]);
  const openCourse = (id: string) => {
    direction.current = 1;
    window.history.pushState(null, '', formatRoute({ screen: 'plan', course: id }));
    setCourseId(id);
  };
  const closeCourse = () => {
    direction.current = -1;
    if (currentRoute().course) window.history.back();
    setCourseId(null);
  };

  /*
   * A check takes a history entry at the same address, so Back returns to
   * Courses instead of leaving it, and what was pasted is still in the box.
   */
  const openReview = (r: Review) => {
    direction.current = 1;
    window.history.pushState({ ...(window.history.state ?? {}), review: true }, '');
    setReview(r);
  };
  const closeReview = () => {
    direction.current = -1;
    if (window.history.state?.review) popEntry();
    setReview(null);
  };

  const [text, setText] = useState('');
  const [added, setAdded] = useState<string | null>(null);

  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [series, setSeries] = useState<SeriesSummary[]>([]);
  const [weekFailed, setWeekFailed] = useState(false);
  const [classSheet, setClassSheet] = useState<{ key: number; open: boolean; editing: ClassSummary | null }>({
    key: 0,
    open: false,
    editing: null,
  });
  const [openSeries, setOpenSeries] = useState<SeriesSummary | null>(null);
  const seriesOn = moduleOn('series', prefs);
  const reloadWeek = useCallback(async () => {
    const [c, s] = await Promise.all([loadClasses(), seriesOn ? loadSeries(userId) : { items: [], error: null }]);
    setWeekFailed(Boolean(c.error || s.error));
    // A failed read keeps what is on screen rather than emptying the week.
    if (!c.error) setClasses(c.items);
    if (!s.error) setSeries(s.items);
  }, [userId, seriesOn]);
  useEffect(() => {
    void reloadWeek();
  }, [reloadWeek]);
  const openClass = (editing: ClassSummary | null) =>
    setClassSheet((s) => ({ key: s.key + 1, open: true, editing }));
  // A new class starts with the term of one already running, so five courses
  // means typing a term once.
  const lastClass = useMemo(
    () => classes.filter((c) => c.series.last_day >= localDayKey()).at(0)?.series ?? null,
    [classes],
  );

  const gradesOn = moduleOn('grades', prefs);
  const [weighted, setWeighted] = useState<Awaited<ReturnType<typeof loadWeightedWork>> | null>(null);
  useEffect(() => {
    // Read again on returning from a course's page, where marks are entered.
    if (gradesOn && !courseId) void loadWeightedWork().then(setWeighted);
  }, [gradesOn, courseId, assignments]);

  // Asked for from a course's page or from a check: back to the box first.
  useEffect(() => {
    if (outlineAsk === answered) return;
    if (review) closeReview();
    if (courseId) closeCourse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outlineAsk]);

  function done(message: string) {
    setText('');
    setAdded(message);
    closeReview();
    void reloadWeek();
    onChanged();
  }

  if (courseId) {
    const course = courses.find((c) => c.id === courseId);
    return (
      <div ref={stage} key={courseId}>
        {course ? (
          <CoursePage course={course} userId={userId} onBack={closeCourse} onOpenWork={onOpenWork} onChanged={onChanged} />
        ) : (
          <main className="page-frame">
            <button type="button" className="settings-back" onClick={closeCourse}>
              Courses
            </button>
            <EmptyState>That course isn’t on your list. It may be archived; restore it from Archive under Courses.</EmptyState>
          </main>
        )}
      </div>
    );
  }

  if (review) {
    return (
      <div ref={stage} key={review.kind}>
        <main className="page-frame plan-page">
          {review.kind === 'timetable' ? (
            <TimetableCheck parsed={review.parsed} courses={courses} classes={classes} userId={userId} onBack={closeReview} onAdded={done} />
          ) : review.kind === 'repeat' ? (
            <RepeatingWork userId={userId} courses={courses} onBack={closeReview} onCreated={done} />
          ) : (
            <DeadlineCheck
              from={review.kind}
              drafts={review.drafts}
              text={review.text}
              warnings={review.warnings}
              courses={courses}
              courseId={review.courseId}
              userId={userId}
              onBack={closeReview}
              onAdded={done}
            />
          )}
        </main>
      </div>
    );
  }

  return (
    <div ref={stage} key="list">
      <main className="page-frame plan-page">
        <div className="plan-grid">
          <CourseEditor
            userId={userId}
            courses={courses}
            assignments={assignments}
            onChanged={onChanged}
            onOpen={openCourse}
            onOpenWork={onOpenWork}
            onAddWork={onAddWork}
            under={(c) => gradesOn && weighted && !weighted.failed && <GradeLine course={c} weighted={weighted} />}
          />
          {gradesOn && weighted?.failed && (
            <p className="type-note text-text-mid" role="alert">
              Couldn&rsquo;t load what your work is worth. Nothing has been lost.
            </p>
          )}
          <Intake
            text={text}
            onText={(t) => {
              setText(t);
              setAdded(null);
            }}
            courses={courses}
            added={added}
            ask={outlineAsk}
            onRead={openReview}
          />
          <EveryWeek
            classes={classes}
            series={series}
            failed={weekFailed}
            courses={courses}
            onRetry={() => void reloadWeek()}
            onOpenClass={openClass}
            onOpenSeries={setOpenSeries}
            onAddClass={() => openClass(null)}
            onAddRepeating={seriesOn ? () => openReview({ kind: 'repeat' }) : undefined}
          />
        </div>

        <ClassSheet
          key={classSheet.key}
          open={classSheet.open}
          onClose={() => setClassSheet((s) => ({ ...s, open: false }))}
          courses={courses}
          editing={classSheet.editing}
          term={lastClass}
          onSaved={() => {
            void reloadWeek();
            onChanged();
          }}
        />
        <SheetPresence>
          {openSeries && (
            <SeriesSheet
              item={openSeries}
              course={courses.find((c) => c.id === openSeries.series.course_id)}
              userId={userId}
              onClose={() => setOpenSeries(null)}
              onChanged={() => {
                void reloadWeek();
                onChanged();
              }}
            />
          )}
        </SheetPresence>
      </main>
    </div>
  );
}

/**
 * The one box: a syllabus, a school's calendar file, or a list typed by hand.
 *
 * Which one it is gets said under the box before anything is read. A list and
 * a calendar file are read here, offline and for nothing; only a syllabus
 * goes to the model, so a wrong guess between the two can be switched.
 */
function Intake({
  text,
  onText,
  courses,
  added,
  ask,
  onRead,
}: {
  text: string;
  onText: (text: string) => void;
  courses: Course[];
  /** What the last check added, said once. */
  added: string | null;
  ask: number;
  onRead: (review: Review) => void;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [switched, setSwitched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (ask === answered) return;
    answered = ask;
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: 'center' });
  }, [ask]);

  const guess = useMemo(() => pasteKind(text, courses), [text, courses]);
  const other: PasteKind = guess === 'list' ? 'syllabus' : 'list';
  const kind = switched && guess && guess !== 'timetable' ? other : guess;

  function change(t: string) {
    setProblem(null);
    if (!t.trim()) setSwitched(false);
    onText(t);
  }

  function readTimetable(ics: string) {
    // The account's zone, for stamps that carry a Z, applied on each one's
    // own date.
    const parsed = parseIcs(ics, activeTimezone());
    if (parsed.events.length === 0) {
      setProblem(['No classes were found in that file.', ...parsed.skipped].join(' '));
      return;
    }
    onRead({ kind: 'timetable', parsed });
  }

  async function readOutline(input: Parameters<typeof readSyllabus>[0]) {
    setBusy(true);
    const r = await readSyllabus(input);
    setBusy(false);
    if (!r.ok) {
      setProblem(r.reason);
      return;
    }
    if (r.items.length === 0) {
      setProblem('No deadlines were found. Paste the part that lists the assignments and exams.');
      return;
    }
    const source = input.text ?? '';
    const long = source.length > READ_LIMIT;
    onRead({
      kind: 'syllabus',
      text: source,
      warnings: long ? [...r.warnings, 'Only the first part of a paste this long was read. Read the rest separately.'] : r.warnings,
      courseId: courseIn(source, courses),
      drafts: r.items.map((i) => ({
        title: i.title,
        kind: i.kind,
        day: i.due_date,
        time: i.due_time,
        course_id: null,
        weight: i.weight_percent,
        minutes: null,
        line: i.source_line ?? null,
        notes: [],
        keep: true,
      })),
    });
  }

  function read() {
    setProblem(null);
    if (kind === 'timetable') readTimetable(text);
    else if (kind === 'syllabus') void readOutline({ text: text.trim() });
    else if (kind === 'list')
      onRead({
        kind: 'list',
        text: '',
        warnings: [],
        courseId: null,
        drafts: parseBulk(text, courses).map((r) => ({
          title: r.usable ? r.title : r.raw,
          kind: r.kind === 'event' ? r.eventKind : 'assignment',
          day: r.dueDay,
          time: r.dueTime,
          course_id: r.courseId,
          weight: null,
          minutes: r.effortMinutes,
          line: r.raw === r.title ? null : r.raw,
          notes: r.warnings,
          // A line the parser did not understand starts unticked, so the
          // default action can never write it.
          keep: r.usable,
        })),
      });
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setProblem(null);
    if (/\.ics$/i.test(f.name) || f.type === 'text/calendar') {
      readTimetable(await f.text());
      return;
    }
    setBusy(true);
    const pdf = await readFile(f);
    setBusy(false);
    if (pdf) await readOutline({ pdf });
    else setProblem("Couldn't read that file. Paste the text instead.");
  }

  return (
    <section className="intake" aria-labelledby={`${id}h`}>
      <h2 id={`${id}h`} className="plan-h2">
        Add deadlines or classes
      </h2>
      <p id={`${id}n`} className="mt-1 type-body text-text-mid">
        Paste a syllabus, a calendar file from your school, or your own list.
      </p>
      <textarea
        ref={box}
        className="well intake-box"
        aria-labelledby={`${id}h`}
        aria-describedby={`${id}n`}
        value={text}
        placeholder={'COEN 311: Lab report, Oct 20, 3h\nEssay draft, Nov 6 at 11:59pm'}
        onChange={(e) => change(e.target.value)}
      />
      <div className="intake-foot">
        <Button variant="primary" disabled={!kind || busy} onClick={read}>
          {busy ? 'Reading' : 'Read it'}
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/pdf,image/*,.ics,text/calendar"
          aria-label="Syllabus or calendar file"
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            // So choosing the same file again after a problem reads it again.
            e.target.value = '';
          }}
        />
        <Button variant="secondary" disabled={busy} onClick={() => file.current?.click()}>
          Choose a file
        </Button>
        <p className="type-note text-text-mid" role="status">
          {added ?? (kind && SAYS[kind])}
        </p>
      </div>
      {guess && guess !== 'timetable' && !busy && (
        <button type="button" className="intake-switch type-note text-text-mid" onClick={() => setSwitched((v) => !v)}>
          {kind === 'list' ? 'Read it as a syllabus instead' : 'Read it as a list instead'}
        </button>
      )}
      {problem && (
        <p role="alert" className="mt-3 type-note text-t-overdue">
          {problem}
        </p>
      )}
    </section>
  );
}

/**
 * What a course is made of, under its folder: points decided and what is
 * still outstanding. Subtraction only. No projection and no average, because
 * a scoreboard is a reason to stop opening the app after a bad first mark.
 * Nothing at all for a course with no weights yet.
 */
function GradeLine({ course, weighted }: { course: Course; weighted: Awaited<ReturnType<typeof loadWeightedWork>> }) {
  const g = courseGrades([...weighted.rows, ...weighted.events].filter((r) => r.course_id === course.id));
  if (g.empty) return null;
  const cv = courseVar(course.colour_index);
  const marked = Math.min(100, g.weightMarked);
  return (
    <>
      <span aria-hidden className="grade-bar" data-block={cv ? true : undefined} style={cv ? ({ '--b': `var(${cv}-rgb)` } as CSSProperties) : undefined}>
        <span className="grade-marked" style={{ width: `${marked}%` }} />
        <span className="grade-known" style={{ width: `${Math.max(0, Math.min(100, g.weightKnown) - marked)}%` }} />
      </span>
      <p className="grade-line type-note text-text-mid">{gradeSummary(g)}</p>
    </>
  );
}

/** Courses, added inline. Eight colours, chosen from the fixed palette. */
function CourseEditor({
  userId,
  courses,
  assignments,
  onChanged,
  onOpen,
  onOpenWork,
  onAddWork,
  under,
}: {
  userId: string;
  courses: Course[];
  assignments: Assignment[] | undefined;
  onChanged: () => void;
  onOpen: (id: string) => void;
  onOpenWork?: (id: string) => void;
  onAddWork?: (courseId: string) => void;
  under: (course: Course) => ReactNode;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [open, setOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  const [all, setAll] = useState<Course[]>([]);
  const [archiveNote, setArchiveNote] = useState<string | null>(null);

  // Loaded only when the archive is opened, and reloaded after each change.
  // The normal course list already excludes archived ones, so this is the
  // only place that needs the full set.
  const refreshAll = () => void loadAllCourses().then(setAll);

  const nextColour = (courses.length % 8) + 1;

  // The database refuses duplicates outright, so the point of checking here
  // is to name which course clashes, rather than surfacing a constraint
  // violation in the sync banner several seconds later.
  const norm = (v: string) => v.trim().toLowerCase();
  const clash = courses.find(
    (c) =>
      (name.trim() && norm(c.name) === norm(name)) ||
      (code.trim() && c.code && norm(c.code) === norm(code)),
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || clash) return;

    await addCourse(userId, name, nextColour, code);
    setName('');
    setCode('');
    setOpen(false);
    onChanged();
  }

  return (
    <section className="plan-courses" aria-label="Your courses">
      <header className="plan-head">
        <h1 className="page-title">Courses</h1>
        <div className="flex gap-6">
          <Button
            variant="secondary"
            onClick={() => {
              setManaging((v) => !v);
              if (!managing) refreshAll();
            }}
          >
            {managing ? 'Done' : 'Archive'}
          </Button>
          <Button variant="secondary" onClick={() => setOpen((v) => !v)}>
            {open ? 'Cancel' : 'Add a course'}
          </Button>
        </div>
      </header>

      {open && (
        <form onSubmit={submit} className="course-form">
          <Field
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Organic Chemistry"
          />
          <Field
            label="Code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="CHEM 233"
            hint="Optional. A pasted syllabus matches on this."
            error={clash ? (clash.code ?? clash.name) + ' is already on the list.' : null}
          />
          <Button type="submit" variant="primary" disabled={!name.trim() || Boolean(clash)}>
            Add course
          </Button>
        </form>
      )}

      {/*
        Archiving a course only stops it appearing in chips, filters and
        syllabus matching. Its work is untouched — last term's record is the
        one thing a planner must not quietly discard, and the copy says so
        rather than leaving "archive" to be read as "delete".
      */}
      {managing ? (
        <div className="flex flex-col">
          <p className="mb-3 type-note text-text-low">
            Archiving hides a course from the lists. Everything you logged against it stays.
          </p>
          {archiveNote && (
            <p role="alert" className="mb-3 type-note text-t-approaching">
              {archiveNote}
            </p>
          )}
          <div className="mat flex flex-col">
          {all.map((c) => (
            <div
              key={c.id}
              className="mat-row flex items-center justify-between gap-4 px-4 py-2"
            >
              <span className={`type-body ${c.archived ? 'text-text-low' : 'text-text-hi'}`}>
                {c.code ?? c.name}
                {c.archived && <span className="tag type-caption"> archived</span>}
              </span>
              <Button variant="quiet" size="sm"
                onClick={() => {
                  setArchiveNote(null);
                  // Restoring a course whose name or code another active
                  // course now uses would be refused by the database. Say so
                  // here, by name, instead of queueing a change that fails.
                  if (c.archived) {
                    const taken = courses.find(
                      (o) =>
                        o.id !== c.id &&
                        (norm(o.name) === norm(c.name) ||
                          (c.code && o.code && norm(o.code) === norm(c.code))),
                    );
                    if (taken) {
                      setArchiveNote(
                        `${taken.code ?? taken.name} is already active with that name. Archive or rename it first.`,
                      );
                      return;
                    }
                  }
                  void setCourseArchived(c.id, !c.archived).then(() => {
                    refreshAll();
                    onChanged();
                  });
                }}>
                {c.archived ? 'Restore' : 'Archive'}
              </Button>
            </div>
          ))}
          </div>
        </div>
      ) : courses.length === 0 && !open ? (
        <EmptyState>No courses yet. Adding them lets a pasted syllabus match itself up.</EmptyState>
      ) : (
        <CourseFolders courses={courses} assignments={assignments} onOpen={onOpen} onOpenWork={onOpenWork} onAdd={onAddWork} under={under} />
      )}
    </section>
  );
}
