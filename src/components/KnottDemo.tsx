import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/**
 * The product demo on the welcome page: real screens, captured from the app
 * with a sample student's courses (public/demo.json), played by a pointer.
 *
 * Every frame is a function of time alone, so any step can be jumped to and a
 * still frame can stand in for motion. The screens sit in a frame
 * with their own styles, so neither page can disturb the other.
 *
 * Playback model adapted from html-demo by Meng To
 * (github.com/MengTo/skills), Copyright (c) Meng To, MIT licence.
 */

type Point = [number, number];
type Scene = { html: Record<string, string>; bodyAttrs: Record<string, string>; body: string; scrollY: number };
type Data = { css: string; scenes: Record<string, Scene> };
interface Step {
  label: string;
  dur: number;
  /** Which screen shows from when. */
  cuts: [number, string][];
  start: string | Point;
  /** The pointer glides from..to a named target. */
  moves: [number, number, string | Point][];
  clicks: number[];
  /** What a phone looks at, as the crop's centre x. */
  cam: [number, number][];
  /** Whatever moves inside a screen. */
  fx?: (t: number, d: Document) => void;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (t: number, a: number, b: number) => {
  const x = clamp((t - a) / (b - a));
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};
const easeOut = (t: number, a: number, b: number) => 1 - (1 - clamp((t - a) / (b - a))) ** 3;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const typed = (s: string, t: number, a: number, b: number) => s.slice(0, Math.round(s.length * clamp((t - a) / (b - a))));

function panel(d: Document, k: number) {
  const s = d.querySelector<HTMLElement>('.sheet-panel');
  if (s) s.style.transform = `translateX(${(1 - k) * 100}%)`;
  const veil = d.querySelector<HTMLElement>('.sheet-scrim');
  if (veil) veil.style.opacity = String(k);
}
function scroll(d: Document, k: number) {
  const s = d.querySelector<HTMLElement>('[data-scroll]');
  if (s) s.scrollTop = (s.scrollHeight - s.clientHeight) * k;
}
function type(d: Document, text: string) {
  const i = d.querySelector<HTMLInputElement>('[data-t=topic]');
  if (i) i.value = text;
}

const STEPS: Step[] = [
  {
    label: 'Paste the outline',
    dur: 4.4,
    cuts: [[0, 'ready'], [1.7, 'pasted']],
    start: [1000, 420],
    moves: [[0.35, 1.05, 'box'], [2.9, 3.55, 'read']],
    clicks: [1.2],
    cam: [[0, 340]],
  },
  {
    label: 'Check the dates',
    dur: 6,
    cuts: [[0, 'pasted'], [0.3, 'reading'], [1.25, 'check']],
    start: 'read',
    moves: [[1.9, 2.7, 'row'], [4.3, 5.1, 'go']],
    clicks: [0.25],
    cam: [[0, 340], [1.6, 760], [4.1, 1100]],
  },
  {
    label: 'Plan the midterm',
    dur: 9.6,
    cuts: [[0, 'check'], [0.3, 'imported'], [2.05, 'coen'], [3.45, 'exam'], [5.2, 'topic1'], [6.3, 'topic2']],
    start: 'go',
    moves: [[0.95, 1.65, 'folder'], [2.5, 3.15, 'details'], [3.85, 4.4, 'topic'], [7.9, 8.5, 'add']],
    clicks: [0.25, 2, 3.4, 4.55],
    cam: [[0, 1100], [0.4, 640], [1.9, 320], [3.4, 960]],
    fx(t, d) {
      if (t < 3.45) return;
      panel(d, easeOut(t, 3.45, 3.8));
      if (t < 5.2) type(d, typed('Addressing modes', t, 4.65, 5.1));
      else if (t < 6.3) type(d, typed('Interrupts', t, 5.55, 6.1));
      else scroll(d, ease(t, 6.9, 7.8));
    },
  },
  {
    label: 'See your week',
    dur: 7.4,
    cuts: [[0, 'topic2'], [0.3, 'planned'], [1.85, 'coen2'], [3.05, 'week']],
    start: 'add',
    moves: [[0.9, 1.5, 'close'], [1.8, 2.5, 'sched'], [3.6, 4.5, [1120, 700]]],
    clicks: [0.25, 1.8, 3],
    cam: [[0, 960], [1.7, 320], [3.7, 320], [4.9, 960]],
    fx(t, d) {
      if (t < 0.3) scroll(d, 1);
      if (t >= 3.05) d.defaultView?.scrollTo(0, 205 * ease(t, 3.7, 4.9));
    },
  },
];

/** When each target is on screen, to measure it there: a target never drifts from its button. */
const SEEN_AT: Record<string, [number, number]> = {
  box: [0, 0.1], read: [0, 3.5], row: [1, 2.6], go: [1, 5.1], folder: [2, 1.6],
  details: [2, 3], topic: [2, 4.3], add: [2, 8.6], close: [3, 1.4], sched: [3, 2.6],
};

interface Player {
  draw: (i: number, t: number) => void;
}

function createPlayer(view: HTMLElement, frame: HTMLIFrameElement, scenes: Record<string, Scene>): Player {
  const stage = view.querySelector<HTMLElement>('.kd-stage')!;
  const pointer = view.querySelector<SVGElement>('.kd-pointer')!;
  const targets: Record<string, Point> = {};
  let shown = '';

  function show(name: string): Document {
    const d = frame.contentDocument!;
    const s = scenes[name];
    if (shown !== name) {
      for (const [el, attrs] of [[d.documentElement, s.html], [d.body, s.bodyAttrs]] as const) {
        for (const a of [...el.attributes]) el.removeAttribute(a.name);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      }
      d.body.innerHTML = s.body;
      shown = name;
    }
    d.defaultView?.scrollTo(0, s.scrollY);
    d.querySelectorAll<HTMLElement>('[data-st]').forEach((e) => (e.scrollTop = Number(e.dataset.st)));
    return d;
  }
  const paint = (s: Step, t: number) => {
    const d = show(s.cuts.reduce((n, c) => (t >= c[0] ? c[1] : n), s.cuts[0][1]));
    s.fx?.(t, d);
    return d;
  };
  for (const [k, [i, t]] of Object.entries(SEEN_AT)) {
    const r = paint(STEPS[i], t).querySelector(`[data-t=${k}]`)?.getBoundingClientRect();
    targets[k] = r ? [r.left + Math.min(r.width * 0.8, 240), r.top + r.height * 0.68] : [640, 400];
  }
  const at = (p: string | Point) => (typeof p === 'string' ? targets[p] : p);

  return {
    draw(i, t) {
      const s = STEPS[i];
      paint(s, t);
      let pos = at(s.start);
      for (const [a, b, to] of s.moves) {
        if (t <= a) continue;
        const k = ease(t, a, b);
        const q = at(to);
        pos = [mix(pos[0], q[0], k), mix(pos[1], q[1], k)];
      }
      const press = s.clicks.reduce((m, c) => Math.max(m, 1 - Math.abs(t - c) / 0.12), 0);
      pointer.style.transform = `translate(${pos[0]}px,${pos[1]}px) scale(${1 - 0.16 * press})`;
      // A wide window shows the app whole; a phone gets a readable crop that follows the work.
      const w = view.clientWidth;
      const narrow = w < 640;
      const k = narrow ? view.clientHeight / 800 : w / 1280;
      let cx = s.cam[0][1];
      for (const [a, x] of s.cam.slice(1)) cx = mix(cx, x, ease(t, a, a + 0.6));
      const x = narrow ? clamp(clamp(cx * k - w / 2, pos[0] * k - w + 36, pos[0] * k - 20), 0, 1280 * k - w) : 0;
      stage.style.transform = `translate(${-x}px,0) scale(${k})`;
    },
  };
}

/** Fetches the screens as the window nears, and says when they can be drawn. */
function usePlayer(viewRef: RefObject<HTMLDivElement | null>, frameRef: RefObject<HTMLIFrameElement | null>) {
  const [player, setPlayer] = useState<Player | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const view = viewRef.current;
    const frame = frameRef.current;
    if (!view || !frame) return;
    let live = true;
    async function load() {
      try {
        const res = await fetch('/demo.json');
        if (!res.ok) throw new Error(`demo.json ${res.status}`);
        const { css, scenes } = (await res.json()) as Data;
        await new Promise((done) => {
          frame!.addEventListener('load', done, { once: true });
          frame!.srcdoc = `<!doctype html><meta charset="utf-8"><style>${css}
*,*::before,*::after{animation:none!important;transition:none!important;scrollbar-width:none}</style><body>`;
        });
        await Promise.all([...frame!.contentDocument!.fonts].map((f) => f.load().catch(() => undefined)));
        if (live) setPlayer(createPlayer(view!, frame!, scenes));
      } catch {
        if (live) setFailed(true);
      }
    }
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        void load();
      },
      { rootMargin: '600px' },
    );
    near.observe(view);
    return () => {
      live = false;
      near.disconnect();
    };
  }, [viewRef, frameRef]);
  return { player, failed };
}

export function KnottDemo({ still, windowStyle }: { still: boolean; windowStyle: CSSProperties }) {
  const view = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const steps = useRef<HTMLDivElement>(null);
  const { player, failed } = usePlayer(view, frame);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(!still);
  const time = useRef(still ? STEPS[0].dur : 0);

  useEffect(() => {
    const el = view.current;
    if (!player || !el) return;
    let i = step;
    const draw = () => {
      player.draw(i, time.current);
      steps.current?.querySelectorAll<HTMLElement>('.kd-step').forEach((b, n) => {
        b.style.setProperty('--p', String(still ? Number(n === i) : n < i ? 1 : n === i ? time.current / STEPS[i].dur : 0));
      });
    };
    draw();
    const resized = new ResizeObserver(draw);
    resized.observe(el);
    // The clock only runs while the window is on screen; a hidden tab stops it by itself.
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      time.current += Math.min(0.25, (now - last) / 1000);
      last = now;
      if (time.current >= STEPS[i].dur) {
        i = (i + 1) % STEPS.length;
        time.current = 0;
        setStep(i);
      }
      draw();
      raf = requestAnimationFrame(tick);
    };
    const seen = new IntersectionObserver(
      ([e]) => {
        cancelAnimationFrame(raf);
        if (!e.isIntersecting || !playing) return;
        last = performance.now();
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.3 },
    );
    seen.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      resized.disconnect();
    };
  }, [player, step, playing, still]);

  return (
    <>
      <div className="sc-window" style={windowStyle}>
        <div className="sc-chrome" aria-hidden>
          <i />
          <i />
          <i />
          <span>Knott</span>
        </div>
        <div
          ref={view}
          className="kd-view"
          role="img"
          aria-label="Knott in use: a COEN 311 outline is pasted in, four dates are checked and added, a study plan is made for the midterm, and the sessions appear in the week."
        >
          <div className="kd-stage" aria-hidden data-ready={player ? '' : undefined}>
            <iframe ref={frame} tabIndex={-1} title="Knott demo" />
            <svg className="kd-pointer" viewBox="0 0 26 26">
              <path d="M4 2v18.2l4.7-4.4 3 7 3.3-1.4-3-6.9h6.6z" />
            </svg>
          </div>
        </div>
      </div>
      {failed ? (
        <p className="kd-note">The demo didn’t load. Reload the page to try again.</p>
      ) : (
        <div ref={steps} className="kd-steps" role="group" aria-label="Demo steps">
          {STEPS.map((s, n) => (
            <button
              key={s.label}
              type="button"
              className="kd-step"
              aria-current={n === step ? 'step' : undefined}
              onClick={() => {
                time.current = still ? s.dur : 0;
                if (n === step) player?.draw(n, time.current);
                setStep(n);
              }}
            >
              {s.label}
            </button>
          ))}
          {!still && (
            <button type="button" className="kd-play" onClick={() => setPlaying((p) => !p)}>
              {playing ? 'Pause' : 'Play'}
            </button>
          )}
        </div>
      )}
      <p className="kd-note">Shown with a sample student’s courses.</p>
    </>
  );
}

/*
 * Licence of the playback model named above:
 *
 * MIT License
 *
 * Copyright (c) 2026 Meng To
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
