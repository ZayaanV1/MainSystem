import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { KnotWordmark } from '../components/KnotWordmark';
import '../styles/welcome.css';
import '../styles/showcase.css';

/**
 * What the two public pages share (the welcome page and /notch): the bar, the
 * footer, and the drawn product screens.
 *
 * The screens are drawn rather than photographed, so they stay sharp at any
 * density, follow light and dark, and can only ever show sample coursework.
 * Each one draws something the app really does; change it when the app does.
 *
 * The window that tilts flat is after Aceternity's Container Scroll
 * Animation, the feature list after a 21st.dev tab switcher.
 */

export function motionless() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'none';
}

export function PublicBar({ home, children }: { home: string; children: ReactNode }) {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 40);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <header className="wl-bar" data-solid={solid || undefined}>
      <a href={home} aria-label="Knott home">
        <KnotWordmark className="wl-bar-mark" weight={9} />
      </a>
      <nav>{children}</nav>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="sc-foot">
      <div className="sc-wrap sc-foot-row">
        <a href="/">Knott</a>
        <a href="/notch">Notch</a>
        <a href="/privacy.html">Privacy</a>
        <a href="/terms.html">Terms</a>
      </div>
      <KnotWordmark className="sc-foot-mark" weight={5} />
    </footer>
  );
}

/** 0 when the element's top meets the bottom of the screen, 1 when it is centred. */
function useRise<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [p, setP] = useState(motionless() ? 1 : 0);
  useEffect(() => {
    if (motionless()) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const vh = window.innerHeight;
      setP(Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.75))));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    tick();
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      window.removeEventListener('scroll', on);
      cancelAnimationFrame(raf);
    };
  }, []);
  return [ref, p] as const;
}

const LOAD = [
  { d: 'Today', m: 150, on: true },
  { d: 'Fri', m: 60 },
  { d: 'Sat', m: 0 },
  { d: 'Sun', m: 45 },
  { d: 'Mon', m: 120 },
  { d: 'Tue', m: 90 },
  { d: 'Wed', m: 0 },
];

function TodayScreen() {
  return (
    <div className="ts">
      <div className="ts-top">
        <span className="ts-pill">Thu, Oct 16 · 2:05 p.m.</span>
        <span className="ts-search">
          <i>/</i> Search work, classes, courses <kbd>⌘</kbd>
          <kbd>K</kbd>
        </span>
        <span className="ts-avatar">A</span>
      </div>
      <div className="ts-rail" aria-hidden>
        <b />
        <i />
        <i data-on />
        <i />
        <i />
        <i />
      </div>
      <div className="ts-main">
        <p className="ts-hi">Good afternoon</p>
        <p className="ts-sub">Thursday, October 16 · 5 things due this week</p>
        <div className="ts-tiles">
          <div className="ts-tile ts-tile-due">
            <small>Next due · 9 h left</small>
            <strong>Lab 5 report</strong>
            <span>
              <em className="ts-dot" style={{ '--c': 'var(--c-1)' } as CSSProperties} />
              COEN 311 <span className="ts-r">Today 23:59</span>
            </span>
          </div>
          <div className="ts-tile">
            <small>Up next · starts in</small>
            <strong>
              55<sub>m</sub>
            </strong>
            <span>
              ENGR 213 tutorial <span className="ts-r">3:00 – 3:50 p.m.</span>
            </span>
          </div>
          <div className="ts-tile">
            <small>Open work</small>
            <strong>6</strong>
            <span>
              5 due this week <span className="ts-r ts-ok">None late</span>
            </span>
          </div>
          <div className="ts-tile">
            <small>Checklist today</small>
            <strong>
              2<sub>of 4</sub>
            </strong>
            <span className="ts-seg">
              <i data-on />
              <i data-on />
              <i />
              <i />
            </span>
          </div>
        </div>
        <div className="ts-mid">
          <div className="ts-card ts-load">
            <b>This week’s load</b>
            <small>5 due in seven days · 7.8 h estimated</small>
            <div className="ts-bars">
              {LOAD.map((l) => (
                <div key={l.d} data-on={l.on || undefined}>
                  <span style={{ height: `${(l.m / 150) * 100}%` }} />
                  <em>{l.d}</em>
                </div>
              ))}
            </div>
          </div>
          <div className="ts-card ts-day">
            <b>Today</b>
            <small>Thursday, Oct 16</small>
            <ul>
              <li>
                <time>10:15</time>
                <span style={{ '--c': 'var(--c-1)' } as CSSProperties}>
                  COEN 311 lecture<small>H-937 · 10:15 – 11:30</small>
                </span>
              </li>
              <li>
                <time>3:00</time>
                <span style={{ '--c': 'var(--c-3)' } as CSSProperties}>
                  ENGR 213 tutorial<small>FG-B055 · 3:00 – 3:50</small>
                </span>
              </li>
              <li>
                <time>5:30</time>
                <span className="ts-plan">
                  Lab 5 report<small>Planned · 90 min</small>
                </span>
              </li>
              <li>
                <time>8:00</time>
                <span className="ts-plan">
                  Chapter 6 reading<small>Planned · 40 min</small>
                </span>
              </li>
            </ul>
          </div>
        </div>
        <div className="ts-low">
          <div className="ts-card ts-work">
            <b>
              Assignments <span className="ts-r">6 open</span>
            </b>
            <ul>
              <li>
                <em className="ts-dot" style={{ '--c': 'var(--c-1)' } as CSSProperties} />
                Lab 5 report<span className="ts-due ts-crit">Today 23:59</span>
              </li>
              <li>
                <em className="ts-dot" style={{ '--c': 'var(--c-3)' } as CSSProperties} />
                Webwork 8<span className="ts-due ts-crit">Tomorrow 11:59 a.m.</span>
              </li>
              <li>
                <em className="ts-dot" style={{ '--c': 'var(--c-3)' } as CSSProperties} />
                Problem set 4<span className="ts-due ts-urg">Mon 11:59 a.m.</span>
              </li>
              <li>
                <em className="ts-dot" style={{ '--c': 'var(--c-6)' } as CSSProperties} />
                Essay outline<span className="ts-due ts-far">Oct 29</span>
              </li>
            </ul>
          </div>
          <div className="ts-card ts-check">
            <b>Checklist</b>
            <ul>
              <li data-done>Review lecture 9 notes</li>
              <li data-done>Email TA about lab marks</li>
              <li>Pack calculator for Wednesday</li>
              <li>30 minutes of practice problems</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProductWindow() {
  const [ref, p] = useRise<HTMLDivElement>();
  const tilt = (1 - p) * 18;
  const scale = 0.94 + p * 0.06;
  return (
    <div ref={ref} className="sc-window-wrap">
      <div className="sc-window" aria-hidden style={{ transform: `perspective(1600px) rotateX(${tilt}deg) scale(${scale})` }}>
        <div className="sc-chrome">
          <i />
          <i />
          <i />
          <span>Knott</span>
        </div>
        <TodayScreen />
      </div>
    </div>
  );
}

function SyllabusPanel() {
  return (
    <div className="fp fp-syl">
      <div className="fp-src">
        <small>COEN 311 · Fall 2025 outline.pdf</small>
        <p>
          <mark>Midterm examination</mark> will be held on November 5 during the regular lecture period. Laboratory
          reports are due <mark>each Thursday by 23:59</mark> following the session. The{' '}
          <mark>final project demonstration</mark> takes place in week 13; the exact date will be announced.
        </p>
        <p>Assessment: labs 25%, midterm 25%, project 20%, final exam 30%.</p>
      </div>
      <div className="fp-out">
        <div className="fp-head">
          Found 9 items <span>Nothing is added until you confirm</span>
        </div>
        <ul>
          <li>
            <i className="fp-tick" />
            Midterm <small>Exam · 25%</small>
            <time>Wed, Nov 5</time>
          </li>
          <li>
            <i className="fp-tick" />
            Lab 5 report <small>Lab · 25% across 7</small>
            <time>Thu, Oct 16 · 23:59</time>
          </li>
          <li>
            <i className="fp-tick" />
            Lab 6 report <small>Lab</small>
            <time>Thu, Oct 23 · 23:59</time>
          </li>
          <li>
            <i className="fp-tick" />
            Final project demo <small>Project · 20%</small>
            <time className="fp-nodate">No date yet</time>
          </li>
        </ul>
        <div className="fp-actions">
          <span className="sc-btn sc-btn-solid">Add 9 items</span>
          <span className="sc-btn">Review each</span>
        </div>
      </div>
    </div>
  );
}

const WEEK = ['Mon 13', 'Tue 14', 'Wed 15', 'Thu 16', 'Fri 17'];
const BLOCKS: { d: number; t: number; h: number; k: string; s: string; c?: string; plan?: boolean }[] = [
  { d: 0, t: 1.25, h: 1.25, k: 'COEN 311', s: 'Lecture', c: 'var(--c-1)' },
  { d: 2, t: 1.25, h: 1.25, k: 'COEN 311', s: 'Lecture', c: 'var(--c-1)' },
  { d: 3, t: 1.25, h: 1.25, k: 'COEN 311', s: 'Lecture', c: 'var(--c-1)' },
  { d: 1, t: 2.75, h: 1.5, k: 'ENGR 213', s: 'Lecture', c: 'var(--c-3)' },
  { d: 4, t: 2.75, h: 1.5, k: 'ENGR 213', s: 'Lecture', c: 'var(--c-3)' },
  { d: 1, t: 5.5, h: 2.75, k: 'COEN 311', s: 'Lab', c: 'var(--c-1)' },
  { d: 3, t: 6, h: 1.1, k: 'ENGR 213', s: 'Tutorial', c: 'var(--c-3)' },
  { d: 0, t: 4, h: 1.5, k: 'Problem set 4', s: '90 min', plan: true },
  { d: 2, t: 4.5, h: 1, k: 'Chapter 6', s: '60 min', plan: true },
  { d: 3, t: 8.5, h: 1.5, k: 'Lab 5 report', s: '90 min', plan: true },
  { d: 4, t: 5.25, h: 1, k: 'Problem set 4', s: '60 min', plan: true },
];

function PlanPanel() {
  return (
    <div className="fp fp-week">
      <div className="fp-cols">
        <div className="fp-hours" aria-hidden>
          {['9', '10', '11', '12', '1', '2', '3', '4', '5', '6', '7'].map((h) => (
            <span key={h}>{h}</span>
          ))}
        </div>
        {WEEK.map((d, i) => (
          <div key={d} className="fp-col" data-today={i === 3 || undefined}>
            <b>{d}</b>
            {BLOCKS.filter((b) => b.d === i).map((b) => (
              <span
                key={b.k + b.t}
                className="fp-blk"
                data-plan={b.plan || undefined}
                style={{ top: `${b.t * 2.6 + 2}rem`, height: `${b.h * 2.6}rem`, '--c': b.c } as CSSProperties}
              >
                {b.k}
                <small>{b.s}</small>
              </span>
            ))}
            {i === 3 && <i className="fp-now" style={{ top: `${5.1 * 2.6 + 2}rem` }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function ExamPanel() {
  return (
    <div className="fp fp-exam">
      <div className="fp-exam-head">
        <em className="ts-dot" style={{ '--c': 'var(--c-3)' } as CSSProperties} />
        <div>
          <small>ENGR 213 · Applied ordinary differential equations</small>
          <strong className="fp-title">Midterm</strong>
        </div>
        <div className="fp-count">
          <strong>6</strong>
          <span>days</span>
        </div>
      </div>
      <dl>
        <div>
          <dt>When</dt>
          <dd>Wed, Oct 22 · 6:00 p.m.</dd>
        </div>
        <div>
          <dt>Where</dt>
          <dd>H-110</dd>
        </div>
        <div>
          <dt>Worth</dt>
          <dd>25% of the course</dd>
        </div>
      </dl>
      <div className="fp-rows">
        <b>Topics</b>
        <ul>
          <li>First-order linear equations</li>
          <li>Undetermined coefficients</li>
          <li>Variation of parameters</li>
        </ul>
      </div>
      <div className="fp-rows">
        <b>Study plan</b>
        <ul>
          <li>
            Practice problems on your topics <small>Sat, Oct 18 · 60 min</small>
          </li>
          <li>
            A practice exam, timed <small>Mon, Oct 20 · 90 min</small>
          </li>
          <li>
            Light review of the summary sheet <small>Tue, Oct 21 · 30 min</small>
          </li>
        </ul>
      </div>
    </div>
  );
}

function CalendarPanel() {
  const days = Array.from({ length: 35 }, (_, i) => i - 2);
  const marks: Record<number, { k: string; c: string }[]> = {
    16: [{ k: 'Lab 5 report', c: 'var(--c-1)' }],
    17: [{ k: 'Webwork 8', c: 'var(--c-3)' }],
    20: [{ k: 'Problem set 4', c: 'var(--c-3)' }],
    22: [{ k: 'ENGR 213 midterm', c: 'var(--c-3)' }],
    23: [{ k: 'Lab 6 report', c: 'var(--c-1)' }],
    29: [{ k: 'Essay outline', c: 'var(--c-6)' }],
    30: [{ k: 'Lab 7 report', c: 'var(--c-1)' }],
  };
  return (
    <div className="fp fp-cal">
      <div className="fp-cal-head">
        <b>October 2025</b>
        <span>
          <i /> Knott deadlines
        </span>
      </div>
      <div className="fp-cal-grid">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <b key={d}>{d}</b>
        ))}
        {days.map((n) => (
          <div key={n} data-out={n < 1 || n > 31 || undefined} data-today={n === 16 || undefined}>
            <span>{n < 1 ? 28 + n + 2 : n > 31 ? n - 31 : n}</span>
            {(marks[n] ?? []).map((m) => (
              <em key={m.k} style={{ '--c': m.c } as CSSProperties}>
                {m.k}
              </em>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const FEATURES = [
  {
    k: 'Paste a syllabus',
    p: 'Drop in a course outline and Knott pulls out the exams, labs and projects with their dates and weights. A date it cannot pin down, like “week 13”, comes in undated rather than guessed. Nothing is added until you confirm it.',
    panel: <SyllabusPanel />,
  },
  {
    k: 'Let it plan your week',
    p: 'Give a piece of work a time estimate and Knott finds room for it between your classes, before it is due. When a class moves, the plan is redrawn around it.',
    panel: <PlanPanel />,
  },
  {
    k: 'Get ready for an exam',
    p: 'Open an exam to see when and where it is, what it is worth and the topics it covers. Knott suggests study sessions spread over the days before, and you keep the ones you want.',
    panel: <ExamPanel />,
  },
  {
    k: 'See it in your calendar',
    p: 'Subscribe once and your deadlines appear in Apple Calendar, Google Calendar or Outlook. Only titles and times are shared.',
    panel: <CalendarPanel />,
  },
];

export function Features() {
  const [on, setOn] = useState(0);
  return (
    <section id="features" className="sc-sec">
      <div className="sc-wrap">
        <h2 className="sc-h2">Set up a course once and Knott keeps track of it all term.</h2>
        <div className="sc-feat-grid">
          <ul className="sc-tabs">
            {FEATURES.map((f, i) => (
              <li key={f.k}>
                <button type="button" aria-expanded={i === on} onClick={() => setOn(i)} data-on={i === on || undefined}>
                  {f.k}
                </button>
                <div className="sc-tab-body" data-on={i === on || undefined} aria-hidden={i !== on}>
                  <p>{f.p}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="sc-panel" aria-hidden>
            {FEATURES.map((f, i) => (
              <div key={f.k} className="sc-panel-frame" data-on={i === on || undefined}>
                {f.panel}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
