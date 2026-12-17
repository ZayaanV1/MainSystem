import { useEffect, useState } from 'react';
import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';
import { loadImportPlan, runImport, type FoundDeadline, type NewCourse } from '../lib/courseImport';
import type { Course } from '../lib/planner';
import { formatDay, localDayKey } from '../lib/time';

/**
 * The courses and deadlines the subscribed calendars hold, offered as one
 * list to trim before any of it exists. See lib/courseImport.ts.
 */
export function CourseImport({
  userId,
  feedIds,
  onClose,
  onAdded,
}: {
  userId: string;
  feedIds: string[];
  onClose: () => void;
  onAdded: (courses: number, deadlines: number) => void;
}) {
  const [courses, setCourses] = useState<(NewCourse & { keep: boolean })[] | null>(null);
  const [deadlines, setDeadlines] = useState<(FoundDeadline & { keep: boolean })[]>([]);
  const [known, setKnown] = useState<Course[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    loadImportPlan()
      .then((p) => {
        if (!live) return;
        setKnown(p.known);
        setCourses(p.courses.map((c) => ({ ...c, keep: true })));
        setDeadlines(p.deadlines.map((d) => ({ ...d, keep: true })));
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const keptCourses = (courses ?? []).filter((c) => c.keep);
  const keptDeadlines = deadlines.filter((d) => d.keep);
  const total = keptCourses.length + keptDeadlines.length;

  async function add() {
    setBusy(true);
    try {
      await runImport(userId, { courses: keptCourses.map((c) => c.code), deadlines: keptDeadlines }, known, feedIds);
      onAdded(keptCourses.length, keptDeadlines.length);
      onClose();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  const label = [
    keptCourses.length ? `${keptCourses.length} ${keptCourses.length === 1 ? 'course' : 'courses'}` : '',
    keptDeadlines.length ? `${keptDeadlines.length} ${keptDeadlines.length === 1 ? 'deadline' : 'deadlines'}` : '',
  ]
    .filter(Boolean)
    .join(' and ');

  return (
    <Sheet open title="Courses and deadlines from your calendars" onClose={onClose}>
      {failed ? (
        <div className="enter-fade flex flex-col gap-4">
          <p className="type-body text-text-mid" role="alert">
            Couldn’t read your calendars. Try again in a moment.
          </p>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : courses === null ? (
        <p className="type-body text-text-low">Reading your calendars</p>
      ) : courses.length + deadlines.length === 0 ? (
        <div className="enter-fade flex flex-col gap-4">
          <p className="type-body text-text-mid">
            Nothing new. Every course and deadline your calendars name is already in the planner.
          </p>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : (
        <div className="enter-fade flex flex-col gap-5">
          <p className="type-body text-text-mid">
            Found in your calendars and not in the planner yet. Untick anything that isn’t yours; nothing is added until you say.
          </p>
          {courses.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="type-caption text-text-low">Courses</p>
              <div className="mat flex flex-col">
                {courses.map((c, i) => (
                  <label key={c.code} className="mat-row prep-row" data-dropped={!c.keep || undefined}>
                    <input
                      type="checkbox"
                      className="settings-switch"
                      checked={c.keep}
                      onChange={(e) => setCourses((list) => (list ?? []).map((x, n) => (n === i ? { ...x, keep: e.target.checked } : x)))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block type-label">{c.code}</span>
                      <span className="block type-caption text-text-low">
                        {c.events} upcoming {c.events === 1 ? 'event' : 'events'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {deadlines.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="type-caption text-text-low">Deadlines</p>
              <div className="mat flex flex-col">
                {deadlines.map((d, i) => (
                  <label key={d.event.id} className="mat-row prep-row" data-dropped={!d.keep || undefined}>
                    <input
                      type="checkbox"
                      className="settings-switch"
                      checked={d.keep}
                      onChange={(e) => setDeadlines((list) => list.map((x, n) => (n === i ? { ...x, keep: e.target.checked } : x)))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block type-label">{d.event.title}</span>
                      <span className="block type-caption text-text-low">Due {formatDay(localDayKey(new Date(d.event.starts_at)))}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" disabled={busy || total === 0} onClick={() => void add()}>
              {busy ? 'Adding' : total ? `Add ${label}` : 'Nothing kept'}
            </Button>
            <Button variant="quiet" onClick={onClose}>
              Not now
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
