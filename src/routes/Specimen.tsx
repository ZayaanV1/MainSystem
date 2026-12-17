import { useRef, useState } from 'react';
import { AssignmentRow } from '../components/AssignmentRow';
import { CaptureBox } from '../components/CaptureBox';
import { NowNext } from '../components/NowNext';
import { EventRow, EventSlip, HopRow } from '../components/EventSlip';
import { CompactBar } from '../components/CompactBar';
import { useAppearance } from '../lib/appearance';
import { CachedNotice, LoadFailure } from '../components/LoadFailure';
import { Pressable } from '../components/Pressable';
import { SkeletonList } from '../components/Skeleton';
import { UndoBar } from '../components/UndoBar';
import { WeekStrip } from '../components/WeekStrip';
import { DotClock } from '../components/DotClock';
import { FlapClock } from '../components/FlapClock';
import { KnotStrand } from '../components/KnotStrand';
import { KnotWordmark } from '../components/KnotWordmark';
import { groupWeek } from '../lib/week';
import { todayKey } from '../lib/time';
import type { PlannerEvent } from '../lib/planner';
import { SectionHead } from '../components/SectionHead';
import { usePresence } from '../lib/usePresence';
import type { Assignment } from '../lib/planner';
import { Button } from '../components/Button';
import { LessonView } from './LessonSheet';
import type { Lesson } from '../../supabase/functions/_shared/lesson';
import { Card } from '../components/Card';
import { CheckRow } from '../components/CheckRow';
import { TickPills } from '../components/TickPills';
import type { ChecklistItem } from '../lib/checklist';
import { Chip } from '../components/Chip';
import { EmptyState } from '../components/EmptyState';
import { Field } from '../components/Field';
import { Sheet, SheetPresence } from '../components/Sheet';
import { PromptInput } from '../components/kit/PromptInput';
import { ThinkingText } from '../components/kit/ThinkingText';
import { Mentioned } from '../components/Mentioned';
import { ThemePicker } from '../components/ThemePicker';
import { ArrangeToday } from '../components/ArrangeToday';
import { Segmented } from '../components/Segmented';
import { OptionGroup, OptionRow, PictureCards, SwitchRow } from '../components/SettingsCard';
import { CommandPalette } from '../components/CommandPalette';
import { Check, PopMenu } from '../components/PopMenu';
import { CourseFolders } from '../components/CourseFolder';

/**
 * The design system specimen. Development only — reached at /?specimen.
 *
 * Kept because a design system without a page showing every primitive in every
 * state drifts within two phases. This is where you check that a new component
 * belongs before it lands in a screen, and where the colour law is verifiable
 * by eye: urgency colours only on edges and labels, course colours only as
 * marks.
 */

/** Sample work for the slips, dated from now so every urgency reads true. */
function sampleWork(): Assignment[] {
  const at = (days: number, h: number, m: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const base = {
    course_id: null, due_has_time: true, effort_minutes: null, actual_minutes: null, status: 'todo' as const,
    notes: null, start_by_override: null, remind_at: null, weight_percent: null, grade_percent: null, link: null,
  };
  return [
    { ...base, id: 's1', title: 'Lab report 3: RC circuits', due_at: at(0, 23, 59) },
    { ...base, id: 's2', title: 'WeBWorK set 6', due_at: at(1, 10, 0) },
    { ...base, id: 's3', title: 'Essay outline: the rhetoric of public apology', due_at: at(4, 10, 15) },
    { ...base, id: 's4', title: 'Reading response 4', due_at: at(17, 23, 59) },
  ] as unknown as Assignment[];
}

/** Two classes today, the first starting soon, for the timetable strip. */
function sampleClasses(): PlannerEvent[] {
  const at = (mins: number) => new Date(Date.now() + mins * 60_000).toISOString();
  const base = { all_day: false, course_id: null, notes: null, kind: 'lecture', feed_id: null, source: null };
  return [
    { ...base, id: 'e1', title: 'COEN 231 Lecture', starts_at: at(38), ends_at: at(113), location: 'H-937' },
    { ...base, id: 'e2', title: 'PHYS 205 Lab', starts_at: at(150), ends_at: at(330), location: 'EV 3.150' },
  ] as unknown as PlannerEvent[];
}

const URGENCY = [
  { label: 'Overdue', v: '--t-overdue', window: 'past due' },
  { label: 'Critical', v: '--t-critical', window: 'under 48h' },
  { label: 'Urgent', v: '--t-urgent', window: '3-5 days' },
  { label: 'Approaching', v: '--t-approaching', window: '6-14 days' },
  { label: 'Distant', v: '--t-distant', window: '15+ days' },
  { label: 'Done', v: '--t-done', window: 'complete' },
];

const pillItem = (id: string, title: string, doses: number | null = null): ChecklistItem => ({
  id,
  title,
  recurrence: 'daily',
  weekdays: null,
  interval_days: null,
  anchor_day: null,
  active: true,
  sort_order: 0,
  essential: false,
  remind_at: null,
  tracks_doses: doses !== null,
  doses_remaining: doses,
  doses_per_completion: 1,
  refill_warning_days: 5,
});

const SPECIMEN_PILLS: ChecklistItem[] = [
  pillItem('meds', 'Medication', 12),
  pillItem('creatine', 'Creatine', 3),
  pillItem('read', 'Read one chapter'),
];

export function Specimen() {
  const [light, setLight] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({ meds: true });
  const [prompt, setPrompt] = useState('');

  const root = document.documentElement;
  root.setAttribute('data-theme', light ? 'light' : 'dark');

  const toggle = (k: string) => setChecked((c) => ({ ...c, [k]: !c[k] }));

  // A live work list on the same presence as Today, so finishing and
  // deferring can be watched here without an account.
  const [work, setWork] = useState(sampleWork);
  const shown = usePresence(work, (a) => a.id);
  const [opened, setOpened] = useState<Assignment | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const listRows = useAppearance().slip === 'list';
  const drop = (id: string, kind: 'done' | 'defer') => {
    shown.hint(id, kind);
    setWork((w) => w.filter((a) => a.id !== id));
  };

  return (
    <main className="mx-auto max-w-160 px-4 py-8">
      <h1 ref={title} className="type-h1 mb-6 px-4 text-text-hi">Specimen</h1>
      {/* Scroll the page: the title folds into the compact bar. */}
      <CompactBar title="Specimen" watch={title} />

      <div className="mb-8 flex flex-wrap gap-3 px-4">
        <Button onClick={() => setLight((v) => !v)}>{light ? 'Dark' : 'Light'}</Button>
      </div>

      <Section title="CommandPalette — cmd/ctrl+K on a laptop">
        <PaletteDemo />
      </Section>

      <Section title="PopMenu — Today's and Schedule's ⋯ pull-down">
        <PopMenuDemo />
      </Section>

      <Section title="Segmented — one capsule sliding between two to four options">
        <SegmentedDemo />
      </Section>

      <Section title="Settings cards — a group of rows, a switch row, picture cards">
        <SettingsCardDemo />
      </Section>

      <Section title="ThemePicker — real miniatures, tap to preview">
        <ThemePicker userId="specimen" />
      </Section>

      <Section title="ArrangeToday — order, hide, switch modules off">
        <ArrangeToday userId="specimen" />
      </Section>

      <Section title="Capture">
        <CaptureBox send={async () => undefined} />
      </Section>

      <Section title="Lesson">
        <div className="px-4">
          <LessonView lesson={SAMPLE_LESSON} warnings={['A curve the app cannot draw was left out: window.x.']} onAgain={() => {}} onClose={() => {}} />
        </div>
      </Section>

      <Section title="Timetable">
        <NowNext events={sampleClasses()} today={todayKey()} courseFor={() => undefined} />
      </Section>

      <section className="mb-10">
        <SectionHead
          title="Work"
          count={work.length || null}
          aside={
            <Button variant="quiet" onClick={() => setWork(sampleWork())}>
              Put them back
            </Button>
          }
        />
        <div ref={shown.containerRef} className={listRows ? 'lgroup' : 'flex flex-col gap-2.5'}>
          {shown.list.map(({ item: a, key, leaving }) => (
            <div key={key} data-presence={key} inert={leaving || undefined}>
              <AssignmentRow
                assignment={leaving && shown.hintOf(key) === 'done' ? { ...a, status: 'done' } : a}
                onToggleDone={() => drop(a.id, 'done')}
                onDefer={() => drop(a.id, 'defer')}
                onOpen={() => setOpened(a)}
              />
            </div>
          ))}
        </div>
      </section>

      <Section title="Event slip">
        <div className="flex flex-col gap-2.5 px-4">
          {sampleClasses().map((e) => (
            <EventSlip key={e.id} event={e} />
          ))}
        </div>
      </Section>

      <Section title="EventRow — an event among list rows, its time where work has its circle">
        <div className="lgroup">
          {sampleClasses().map((e) => (
            <EventRow key={e.id} rail event={e} />
          ))}
          {/* A commute: the rail goes dotted across it. */}
          <HopRow event={{ id: 'hop', course_id: null, title: 'Travel', kind: 'other', starts_at: '2026-10-14T14:00:00Z', ends_at: '2026-10-14T14:30:00Z', all_day: false, location: null }} />
        </div>
      </Section>

      <Section title="DotClock — the account's time on a dot matrix (Today, in the Dot matrix theme)">
        <div className="masthead-matrix flex items-end justify-between gap-3 px-4">
          <p aria-hidden className="type-masthead text-text-hi">Thursday</p>
          <DotClock />
        </div>
      </Section>

      <Section title="FlapClock — the account's time on split flaps (Today, in the Split-flap theme, which draws the flaps)">
        <div className="masthead-matrix flex items-end justify-between gap-3 px-4">
          <p aria-hidden className="type-masthead text-text-hi">Thursday</p>
          <FlapClock />
        </div>
      </Section>

      <Section title="KnotStrand — the trefoil in rim-lit dust, tied through the wordmark (Sign in)">
        <div className="relative h-80 overflow-hidden">
          <KnotStrand>
            <p aria-hidden className="signin-grand-word w-64">
              <KnotWordmark />
            </p>
          </KnotStrand>
        </div>
      </Section>

      <Section title="WeekStrip — the week's shape, and the way through it">
        <div className="px-4">
          <WeekStrip
            days={groupWeek(work.map((a, i) => ({ ...a, effort_minutes: 45 + i * 30 })), [], todayKey(), 7).days}
            today={todayKey()}
            onJump={() => {}}
          />
        </div>
      </Section>

      <Section title="Loading, after a 150 ms grace">
        <div className="flex flex-col gap-6">
          <SkeletonList rows={2} kind="work" />
          <SkeletonList rows={2} />
        </div>
      </Section>

      <Section title="Failure and offline">
        <LoadFailure failed={['work', 'the checklist']} onRetry={() => undefined} />
        <CachedNotice at={Date.now() - 42 * 60_000} onRetry={() => undefined} />
      </Section>

      <Section title="Pressable row and undo">
        <Card>
          <Pressable className="mat-row gap-3 px-4 py-3" onClick={() => setUndo('“Lab report 3” marked done')}>
            <span className="type-quote text-text-hi">Tap to show the undo bar</span>
          </Pressable>
        </Card>
        <UndoBar message={undo} onUndo={() => setUndo(null)} onDismiss={() => setUndo(null)} />
      </Section>

      <Section title="Time / urgency — edges and labels only">
        <Card>
          {URGENCY.map((u) => (
            <div
              key={u.label}
              className="flex items-center gap-3 border-b border-ink-600 px-4 py-3 last:border-b-0"
            >
              <span
                aria-hidden
                className="h-8 w-[3px] shrink-0 rounded-pill"
                style={{ backgroundColor: `var(${u.v})` }}
              />
              <span className="type-label flex-1 text-text-hi">{u.label}</span>
              <span className="tag type-caption">{u.window}</span>
            </div>
          ))}
        </Card>
      </Section>

      <Section title="CheckRow">
        <Card>
          <CheckRow
            label="Medication"
            done={!!checked.meds}
            onToggle={() => toggle('meds')}
            meta="12 left"
          />
          <CheckRow label="Creatine" done={!!checked.creatine} onToggle={() => toggle('creatine')} />
          <CheckRow
            label="Read one chapter"
            done={!!checked.read}
            onToggle={() => toggle('read')}
            courseVar="--c-2"
          />
        </Card>
      </Section>

      <Section title="TickPills — Today's checklist in one row">
        <div className="px-4">
          <TickPills
            items={SPECIMEN_PILLS}
            isDone={(id) => !!checked[id]}
            onToggle={toggle}
            onOpenList={() => {}}
            onAdd={() => {}}
          />
        </div>
        <div className="mt-3 px-4">
          <TickPills items={[]} isDone={() => false} onToggle={() => {}} onOpenList={() => {}} onAdd={() => {}} />
        </div>
      </Section>

      <Section title="Chip — course marks, never fills">
        <div className="flex flex-wrap gap-2 px-4">
          {['--c-1', '--c-2', '--c-3', '--c-4', '--c-5', '--c-6', '--c-7', '--c-8'].map((c, i) => (
            <Chip key={c} courseVar={c}>
              Course {i + 1}
            </Chip>
          ))}
          <Chip selected onClick={() => {}}>
            Selected
          </Chip>
          <Chip onClick={() => {}}>Tappable</Chip>
        </div>
      </Section>

      <Section title="CourseFolders — Courses: point or tap to fan the work out, again to open">
        <CourseFolders
          courses={[
            { id: 'f1', name: 'Waves and Optics', code: 'PHYS 205', colour_index: 2, archived: false },
            { id: 'f2', name: 'Professional Practice', code: 'ENGR 201', colour_index: 5, archived: false },
            { id: 'f3', name: 'Reading', code: null, colour_index: 7, archived: false },
          ]}
          assignments={sampleWork().map((a, i) => ({ ...a, course_id: i < 3 ? 'f1' : 'f2' }))}
          onOpen={() => {}}
          onAdd={() => {}}
        />
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap gap-3 px-4">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="quiet">Quiet</Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
          <Button onClick={() => setSheetOpen(true)}>Open sheet</Button>
        </div>
      </Section>

      <Section title="Field">
        <div className="flex flex-col gap-6 px-4">
          <Field label="Title" placeholder="Chem lab report" />
          <Field label="Doses left" type="number" defaultValue={12} hint="Warns at 7 days left" />
          <Field label="Email" defaultValue="not-an-email" error="That isn't an email address." />
        </div>
      </Section>

      <Section title="Empty states">
        <Card>
          <EmptyState>Nothing due this week.</EmptyState>
        </Card>
        <div className="h-3" />
        <Card>
          <EmptyState>Capture anything here. Sort it later.</EmptyState>
        </Card>
      </Section>

      {/*
        The two model-facing controls.

        They were built, styled — their CSS is in index.css — and then wired
        into nothing for weeks, which is precisely the drift this page exists
        to catch. A primitive that never appears here is one nobody checks.
      */}
      <Section title="PromptInput — the composer">
        <div className="flex flex-col gap-4 px-4">
          <PromptInput
            value={prompt}
            onChange={setPrompt}
            onSubmit={() => setPrompt('')}
            label="Specimen composer"
          />
          <PromptInput
            value="A question already being answered"
            onChange={() => {}}
            onSubmit={() => {}}
            busy
            label="Specimen composer, busy"
          />
          <PromptInput
            value=""
            onChange={() => {}}
            onSubmit={() => {}}
            disabledReason="That is enough questions for today. It resets tomorrow, and everything else works as usual."
            label="Specimen composer, spent"
          />
        </div>
      </Section>

      <Section title="Mentioned — names inside a sentence">
        <p className="type-body px-4 text-text-mid">
          <Mentioned
            text="Your Lab report 2 is due Thursday, and the Midterm is on Friday."
            mentions={[
              { title: 'Lab report 2', href: '/work/3f2a9c1e-7b44-4d2e-9a10-5c6d7e8f9a0b', kind: 'work' },
              { title: 'Midterm', href: '/month?day=2026-10-30', kind: 'event' },
            ]}
          />
        </p>
      </Section>

      <Section title="ThinkingText — waiting on a model">
        <div className="px-4">
          <ThinkingText />
        </div>
      </Section>

      <Section title="Type scale">
        <Card className="p-4">
          <p className="type-display text-text-hi">2,940</p>
          <p className="type-h1 mt-2 text-text-hi">Screen title</p>
          <p className="type-h2 mt-2 text-text-hi">Section header</p>
          <p className="type-body mt-2 text-text-hi">Body copy at sixteen pixels.</p>
          <p className="type-label mt-2 text-text-mid">Card title and button label</p>
          <p className="type-caption mt-2 text-text-low">Metadata and urgency labels</p>
        </Card>
      </Section>

      <SheetPresence>
        {opened && (
          <Sheet
            open
            dock
            onClose={() => setOpened(null)}
            title={opened.title}
            flightFrom={`[data-row="${opened.id}"] .slip-title`}
          >
            <p className="type-body mb-6 text-text-mid">
              The page recedes, the title flies in from the slip, and closing sends it back.
            </p>
            <Button variant="primary" full onClick={() => setOpened(null)}>
              Done
            </Button>
          </Sheet>
        )}
      </SheetPresence>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="A sheet">
        <p className="type-body mb-6 text-text-mid">
          Enters from the bottom. Closes on Escape, on the backdrop, and on Close.
        </p>
        <Button variant="primary" full onClick={() => setSheetOpen(false)}>
          Done
        </Button>
      </Sheet>
    </main>
  );
}

/** One lesson using every figure type, so each draws here without a model call. */
const SAMPLE_LESSON: Lesson = {
  title: 'The derivative as a slope',
  steps: [
    {
      say: 'Start with the curve y = x^2 and a point on it, P = (1, 1).',
      source: 'lecture 4, slide 12',
      figure: { type: 'plot', x: [-2, 2.5], y: [-1, 4], items: [{ kind: 'curve', expr: 'x^2', label: 'y = x^2', role: 'given' }, { kind: 'point', x: 1, y: 1, label: 'P', role: 'given' }] },
    },
    {
      say: 'The tangent at P touches the curve there and nowhere nearby. Its slope is the derivative, 2x, which is 2 at P.',
      figure: {
        type: 'plot',
        x: [-2, 2.5],
        y: [-1, 4],
        items: [
          { kind: 'curve', expr: 'x^2', role: 'given' },
          { kind: 'point', x: 1, y: 1, label: 'P', role: 'given' },
          { kind: 'curve', expr: '2x - 1', label: 'slope 2', role: 'new' },
        ],
      },
    },
    {
      say: 'Getting there by limits takes three moves.',
      figure: {
        type: 'steps',
        lines: [
          { text: 'slope of a secant = ((1+h)^2 - 1) / h', status: 'given' },
          { text: '= (2h + h^2) / h = 2 + h', status: 'derived', why: 'expand and cancel h' },
          { text: 'as h goes to 0, the slope goes to 2', status: 'goal' },
        ],
      },
    },
    {
      say: 'The same idea runs through every derivative rule.',
      figure: {
        type: 'flow',
        nodes: [
          { id: 'f', label: 'Function f(x)', role: 'given' },
          { id: 's', label: 'Secant slope', role: 'given' },
          { id: 'l', label: 'Limit as h to 0', role: 'new' },
          { id: 'd', label: "Derivative f'(x)", role: 'new' },
        ],
        edges: [
          { from: 'f', to: 's', label: 'two points' },
          { from: 's', to: 'l' },
          { from: 'l', to: 'd' },
        ],
      },
    },
    {
      say: 'Two slopes students mix up.',
      figure: {
        type: 'compare',
        left: { title: 'Secant', points: ['Through two points', 'Average rate of change'] },
        right: { title: 'Tangent', points: ['Touches at one point', 'Instant rate of change'] },
      },
    },
  ],
  check: { question: 'What is the slope of y = x^2 at x = 3?', options: ['3', '6', '9'], answer: 1, why: 'The derivative is 2x, and 2 times 3 is 6.' },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="type-h2 mb-3 px-4 text-text-hi">{title}</h2>
      {children}
    </section>
  );
}

function SettingsCardDemo() {
  const [on, setOn] = useState(true);
  const [pick, setPick] = useState<'a' | 'b'>('a');
  return (
    <>
      <OptionGroup title="A group" aside="An aside">
        <OptionRow label="A row" note="With a note under it">
          <Button size="sm">Action</Button>
        </OptionRow>
        <SwitchRow label="A switch row" note="The whole row is the tap target" checked={on} onChange={setOn} />
      </OptionGroup>
      <PictureCards
        label="Picture cards"
        value={pick}
        onChange={setPick}
        options={[
          { value: 'a', name: 'First', line: 'A drawn preview', art: <span className="pick-plus">A</span> },
          { value: 'b', name: 'Second', line: 'Chosen by looking', art: <span className="pick-plus">B</span> },
        ]}
      />
    </>
  );
}

function SegmentedDemo() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  return (
    <div className="max-w-sm">
      <Segmented
        label="Sign in or start"
        options={[
          { value: 'in', label: 'Sign in' },
          { value: 'up', label: 'New account' },
        ]}
        value={mode}
        onChange={setMode}
        fill
      />
    </div>
  );
}

function PaletteDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Open the palette
      </Button>
      {open && (
        <CommandPalette
          onClose={() => setOpen(false)}
          commands={[
            { id: 'do', group: 'Do', label: 'Capture a thought', run: () => {} },
            { id: 'go', group: 'Go to', label: 'Week', run: () => {} },
            { id: 'w', group: 'Work', label: 'Problem set 4: interference', hint: 'PHYS 205 · Thu', run: () => {} },
            { id: 'c', group: 'Courses', label: 'PHYS 205', hint: 'Waves and Optics', run: () => {} },
          ]}
        />
      )}
    </>
  );
}

function PopMenuDemo() {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const [picked, setPicked] = useState('List');
  return (
    <div className="px-4">
      <button type="button" className="bar-round" aria-label="Options" aria-haspopup="menu" aria-expanded={at !== null} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="1.9" />
          <circle cx="12" cy="12" r="1.9" />
          <circle cx="19" cy="12" r="1.9" />
        </svg>
      </button>
      {at && (
        <PopMenu label="Options" anchor={at} onClose={() => setAt(null)}>
          {(choose) => (
            <>
              <button type="button" role="menuitem" className="pop-item" onClick={() => choose(() => {})}>
                Edit widgets
              </button>
              <div role="separator" className="pop-sep" />
              <p className="pop-label" role="presentation">Style</p>
              {['List', 'Rail'].map((v) => (
                <button key={v} type="button" role="menuitemradio" aria-checked={picked === v} className="pop-item" onClick={() => choose(() => setPicked(v))}>
                  <span className="pop-text">{v}</span>
                  <Check on={picked === v} />
                </button>
              ))}
            </>
          )}
        </PopMenu>
      )}
    </div>
  );
}
