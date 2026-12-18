import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '../components/Button';
import { KnotStrand, STRAND_SPEED } from '../components/KnotStrand';
import { KNOT_O, KNOT_STROKES, KNOT_VIEWBOX, KnotWordmark } from '../components/KnotWordmark';
import { Field } from '../components/Field';
import { SheetPresence, useSheetPresence } from '../components/Sheet';
import { useAuth } from '../lib/auth';
import { useMagnetic } from '../lib/useMagnetic';
import '../styles/welcome.css';

/**
 * The welcome page, which is also sign in.
 *
 * Whoever is signed out lands here, so it is both the front door for someone
 * who has never heard of Knott and the way back in for someone whose session
 * lapsed. Sign in is therefore one tap from anywhere on it (the bar, the hero,
 * the footer), and the rest is there for whoever scrolls.
 *
 * The first screen is the name, tied through with the trefoil in dust. Below
 * it: how it works, as a sticky section the scroll walks through (after
 * 21st.dev's Taxiing Jet Steps), what the app promises, short answers, the
 * desktop downloads, and the wordmark again as a field of dust cropped by the
 * page edge (after the Halden footer). Every section is type and hairlines;
 * no cards, no bubbles.
 *
 * Sign in is a pane of glass over the live knot (after 3D Vesper Auth) that
 * asks for one thing at a time: the email, then the password. Being asked
 * for one thing is less to take in than a form, and the typed address breaks
 * into the knot's dust as the password arrives, so the step reads as moving
 * forward rather than as a page change.
 *
 * The error is whatever the server said, shown plainly. It does not apologise
 * and it does not translate a real cause into a friendly non-answer.
 *
 * This file and welcome.css are a lazy chunk: signed-in people never load
 * any of it.
 */

type Mode = 'in' | 'up';

/**
 * Supabase's own floor. Checked here so the failure arrives while the cursor
 * is still in the box, rather than after a round trip.
 */
const MIN_PASSWORD = 6;

/**
 * Fixed names on one rolling release, which .github/workflows/desktop.yml
 * rebuilds, so these links never need to know a version number.
 */
const DOWNLOADS = [
  {
    os: 'mac',
    label: 'Download for macOS',
    ext: '.dmg',
    href: 'https://github.com/ZayaanV1/MainSystem/releases/download/desktop/Knot-mac.dmg',
  },
  {
    os: 'win',
    label: 'Download for Windows',
    ext: '.msi',
    href: 'https://github.com/ZayaanV1/MainSystem/releases/download/desktop/Knot-windows.msi',
  },
] as const;

const STEPS = [
  {
    k: 'Paste',
    p: 'Drop in a syllabus. Every deadline and exam comes out, and waits for your yes.',
  },
  {
    k: 'Plan',
    p: 'Work blocks find the gaps between your classes, and make room when one moves.',
  },
  {
    k: 'Open',
    p: 'The first screen answers one question: what do I do right now.',
  },
  {
    k: 'Ask',
    p: 'Text Abood what is due or what to start. It only knows what you gave it.',
  },
];

const PROMISES = [
  {
    n: 'I',
    a: 'No ',
    em: 'streaks,',
    b: ' ever.',
    p: 'No counters, no broken chains, no "you missed 3 days". A missed day is a day you can fill in later.',
  },
  {
    n: 'II',
    a: 'Nothing saved without your ',
    em: 'yes.',
    b: '',
    p: 'Whatever the AI reads from a syllabus or suggests in a chat is shown to you first.',
  },
  {
    n: 'III',
    a: 'Yours, and only ',
    em: 'yours.',
    b: '',
    p: 'Every row is locked to your account. Delete it, and everything in it goes too.',
  },
  {
    n: 'IV',
    a: 'Works without a ',
    em: 'signal.',
    b: '',
    p: 'Add things offline and they sync when you are back. A failed sync says so and keeps your copy.',
  },
];

const FAQ = [
  {
    q: 'Is it free?',
    a: 'Yes. The AI features share a daily allowance across everyone. Add your own Gemini key in Settings and they stop counting against it.',
  },
  {
    q: 'Where does my data go?',
    a: 'Into your account, readable only by you. The optional calendar feed shares titles and times only, through a private link you can replace at any time.',
  },
  {
    q: 'Can I use my own AI key?',
    a: 'Yes, in Settings. It is write-only: the app can tell a key is set but never shows it back.',
  },
  {
    q: 'How do I put it on my phone?',
    a: 'Open Knott in Safari or Chrome and choose Add to Home Screen. It then opens like an app and can send your morning digest as a notification.',
  },
  {
    q: 'Does it work with my calendar?',
    a: 'Both ways. Subscribe to the Knott feed so deadlines show in your calendar app, or bring a calendar in so classes show in Knott.',
  },
  {
    q: 'How do I delete my account?',
    a: 'Settings, then Delete account. Everything goes with it. You can export your data first.',
  },
];

function motionless() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'none';
}

export function SignIn() {
  const { linkError, dismissLinkError } = useAuth();
  // Opened straight away when an expired reset link brought them here.
  const [glass, setGlass] = useState<Mode | null>(linkError ? 'in' : null);
  const [solid, setSolid] = useState(false);
  const page = useRef<HTMLElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const magnet = useMagnetic();

  const open = (m: Mode) => {
    // The glass is made to sit over the knot.
    window.scrollTo({ top: 0, behavior: motionless() ? 'auto' : 'smooth' });
    setGlass(m);
  };

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 40);
    window.addEventListener('scroll', onScroll, { passive: true });
    const seen = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            seen.unobserve(e.target);
          }
        }),
      { threshold: 0.12 },
    );
    page.current?.querySelectorAll('.rv').forEach((el) => seen.observe(el));
    return () => {
      window.removeEventListener('scroll', onScroll);
      seen.disconnect();
    };
  }, []);

  return (
    <main ref={page} className="welcome" data-glass={glass ? '' : undefined}>
      <header className="wl-bar" data-solid={solid || undefined}>
        <a href="#top" aria-label="Knott, back to top">
          <KnotWordmark className="wl-bar-mark" weight={9} />
        </a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#promises">Promises</a>
          <a href="#faq">FAQ</a>
          <a href="#download">Download</a>
          <button type="button" className="wl-in" onClick={() => open('in')}>
            Sign in
          </button>
        </nav>
      </header>

      <section id="top" className="wl-hero" aria-label="Knott">
        <div className="signin-wash" aria-hidden />
        <KnotStrand syncRef={startRef}>
          <h1 className="signin-grand-word" aria-label="Knott">
            <KnotWordmark />
          </h1>
        </KnotStrand>
        <div className="wl-hero-foot">
          <p className="wl-tag">Your term, in order.</p>
          <button ref={startRef} type="button" className="strand-btn" onClick={() => open('up')} {...magnet}>
            Start your term{' '}
            <span className="strand-btn-arrow" aria-hidden>
              &rarr;
            </span>
          </button>
          <button type="button" className="wl-quiet" onClick={() => open('in')}>
            I already have an account
          </button>
        </div>
      </section>

      <HowItWorks />

      <section id="promises" className="wl-pad">
        <div className="wl-wrap">
          <p className="wl-eyebrow rv">Promises</p>
          <h2 className="wl-h2 rv" style={{ maxWidth: '14ch' }}>
            Built to still get opened in a <em>bad week.</em>
          </h2>
          <div className="wl-cols rv">
            {PROMISES.map((x) => (
              <div key={x.n}>
                <p className="wl-eyebrow">{x.n}</p>
                <h3>
                  {x.a}
                  <em>{x.em}</em>
                  {x.b}
                </h3>
                <p>{x.p}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="wl-pad wl-faq-band">
        <div className="wl-wrap wl-faq">
          <div>
            <p className="wl-eyebrow rv">FAQ</p>
            <h2 className="wl-h2 rv">
              Short <em>answers.</em>
            </h2>
            <p className="wl-lede rv">Anything else is in Help once you are in.</p>
          </div>
          <div className="rv">
            {FAQ.map((f, i) => (
              <details key={f.q}>
                <summary>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {f.q}
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="download" className="wl-pad wl-close">
        <h2 className="wl-h2 rv">
          Your term, <em>in order.</em>
        </h2>
        <button type="button" className="strand-btn strand-btn-free rv" onClick={() => open('up')}>
          Start your term{' '}
          <span className="strand-btn-arrow" aria-hidden>
            &rarr;
          </span>
        </button>
        <Downloads />
        <p className="wl-alt rv">Or keep it in the browser, and add it to your phone&rsquo;s home screen.</p>
      </section>

      <footer className="wl-foot">
        <div className="wl-fcols">
          <div>
            <KnotWordmark className="wl-bar-mark" weight={9} />
            <p>A student planner that opens on the one thing to do next.</p>
          </div>
          <div>
            <h6>Product</h6>
            <a href="#how">How it works</a>
            <a href="#promises">Promises</a>
            <a href="#download">Download</a>
          </div>
          <div>
            <h6>Help</h6>
            <a href="#faq">FAQ</a>
            <button type="button" onClick={() => open('in')}>
              Sign in
            </button>
          </div>
        </div>
        <DustWordmark />
      </footer>

      <SheetPresence>
        {glass && (
          <GlassSignIn
            initialMode={glass}
            linkError={linkError}
            onClose={() => {
              setGlass(null);
              dismissLinkError();
            }}
          />
        )}
      </SheetPresence>
    </main>
  );
}

/**
 * How it works. The section is four screens tall and its inner frame sticks,
 * so scrolling walks a point of light down a strand while the steps light in
 * turn and the screen beside them changes. The screens are drawn in the app's
 * own grammar (type, hairlines, course dots), from sample coursework.
 */
function HowItWorks() {
  const box = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const [p, setP] = useState(0);
  useEffect(() => {
    // Below 54rem the steps stack above one screen, so scroll can never show
    // each in turn; the screen cycles instead.
    // shortcut: decided once on mount, a rotated tablet keeps the first mode until reload.
    if (window.matchMedia('(max-width: 54rem)').matches) {
      const t = window.setInterval(() => setStep((s) => (s + 1) % 4), 3500);
      return () => window.clearInterval(t);
    }
    const onScroll = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const span = r.height - window.innerHeight;
      const v = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      setP(v);
      setStep(Math.min(3, Math.floor(v * 4)));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <section id="how" ref={box} className="wl-how">
      <div className="wl-stick">
        <div>
          <p className="wl-eyebrow">How it works</p>
          <h2 className="wl-h2">
            From a syllabus <br />
            to <em>tonight.</em>
          </h2>
          <ol className="wl-steps">
            {STEPS.map((s, i) => (
              <li key={s.k} data-on={i === step || undefined}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                <b>{s.k}</b>
                <p>{s.p}</p>
              </li>
            ))}
          </ol>
        </div>
        <div className="wl-runway" style={{ '--p': `${(p * 100).toFixed(1)}%` } as CSSProperties} aria-hidden>
          <i />
        </div>
        <div className="wl-screen" aria-hidden>
          <div className="wl-frame" data-on={step === 0 || undefined}>
            <p className="wl-eyebrow">COEN 311 · syllabus.pdf</p>
            <p className="wl-src">
              <mark>Midterm exam</mark> .... Oct 22, in class
              <br />
              <mark>Lab reports</mark> due Thursdays 23:59
              <br />
              <mark>Final project demo</mark>: week 13 (TBA)
            </p>
            <Row c={3} title="Midterm exam" meta="Wed Oct 22" />
            <Row c={3} title="Lab 5 report" meta="Thu Oct 23 · 23:59" />
            <Row c={3} title="Final project demo" meta="No date yet" />
            <div className="wl-confirm">
              <span className="wl-yes">Add 9 items</span>
              <span>Review each</span>
            </div>
          </div>
          <div className="wl-frame" data-on={step === 1 || undefined}>
            <p className="wl-eyebrow">Week of Oct 13</p>
            <div className="wl-cal">
              {[
                [
                  'Mon',
                  [
                    ['COEN 311 lecture', 9, 16],
                    ['Lab 4 · 45 min', 52, 18, 1],
                  ],
                ],
                ['Tue', [['ENGR 213', 30, 20]]],
                [
                  'Wed',
                  [
                    ['COEN 311 lecture', 9, 16],
                    ['Chapter 6 · 30 min', 62, 16, 1],
                  ],
                ],
                [
                  'Thu',
                  [
                    ['COEN 311 lab', 14, 24],
                    ['Lab 4 report', 56, 20, 1],
                  ],
                ],
                ['Fri', [['ENGR 213', 30, 20]]],
              ].map(([d, evs]) => (
                <div key={d as string}>
                  <h6>{d as string}</h6>
                  {d === 'Thu' && <i className="wl-now" />}
                  {(evs as [string, number, number, number?][]).map(([t, top, h, plan]) => (
                    <span key={t} className="wl-ev" data-plan={plan ? '' : undefined} style={{ top: `${top}%`, height: `${h}%` }}>
                      {t}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="wl-frame" data-on={step === 2 || undefined}>
            <p className="wl-day">
              Thursday, <em>the 16th</em>
            </p>
            <p className="wl-eyebrow wl-gap">3 things left today</p>
            <p className="wl-eyebrow wl-due">Due tonight · 23:59</p>
            <p className="wl-lead">Lab 4: logic analyser report</p>
            <p className="wl-meta">COEN 311 · about 45 minutes</p>
            <Row c={1} title="Morning medication" meta="Done" done />
            <Row c={1} title="Read chapter 6" meta="ENGR 213" />
            <Row c={2} title="Email lab partner about the demo" meta="COEN 311" />
          </div>
          <div className="wl-frame" data-on={step === 3 || undefined}>
            <p className="wl-eyebrow wl-gap">Abood · by text</p>
            <div className="wl-thread">
              <p>
                <b>You</b>
                <span>what&rsquo;s due before friday?</span>
              </p>
              <p data-ab="">
                <b>Abood</b>
                <span>Two things: the Lab 4 report tonight at 23:59, and Webwork 8 on Friday at noon.</span>
              </p>
              <p data-ab="" className="wl-ask">
                <b>Abood</b>
                <span>Want me to move &ldquo;Read chapter 6&rdquo; to Friday morning, so tonight stays on the lab?</span>
              </p>
            </div>
            <div className="wl-confirm wl-indent">
              <span className="wl-yes">Move it</span>
              <span>Not now</span>
            </div>
          </div>
          <p className="wl-sample">Sample coursework</p>
        </div>
      </div>
    </section>
  );
}

function Row({ c, title, meta, done }: { c: number; title: string; meta: string; done?: boolean }) {
  return (
    <div className="wl-row" data-done={done || undefined}>
      <i style={{ background: `var(--c-${c})` }} />
      <span>{title}</span>
      <small>{meta}</small>
    </div>
  );
}

/** Both downloads, the visitor's own system first and marked. */
function Downloads() {
  const plat = (navigator.platform || '').toLowerCase();
  const mine = plat.includes('win') ? 'win' : plat.includes('mac') ? 'mac' : '';
  const list = [...DOWNLOADS].sort((a, b) => Number(b.os === mine) - Number(a.os === mine));
  return (
    <div className="wl-dls rv">
      {list.map((d) => (
        <a key={d.os} href={d.href} data-mine={d.os === mine || undefined}>
          <svg viewBox="0 0 24 24" aria-hidden>
            {d.os === 'mac' ? (
              <>
                <rect x="3" y="4" width="18" height="12" rx="2" />
                <path d="M1.5 19.5h21" />
              </>
            ) : (
              <>
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M3 9h18" />
              </>
            )}
          </svg>
          {d.label} <small>{d.ext}</small>
        </a>
      ))}
    </div>
  );
}

/**
 * The wordmark again, sampled into a grid of dots and cropped by the bottom
 * of the page. A pulse crosses it at the strand's speed and the dots under
 * the pointer brighten. Its colour is read from CSS, like the knot's.
 */
function DustWordmark() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    let pts: [number, number][] = [];
    let w = 0;
    let h = 0;
    let raf = 0;
    let onScreen = false;
    const fm = { x: -1e4, y: -1e4 };
    const still = motionless();

    const build = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = w * d;
      c.height = h * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      const off = document.createElement('canvas');
      const ow = Math.round(w);
      // The wordmark's drawn width, from its viewBox, so a change to the letters
      // (the second T of Knott) is sampled whole.
      const vw = Number(KNOT_VIEWBOX.split(' ')[2]);
      const oh = Math.round((w * 100) / vw);
      off.width = ow;
      off.height = oh;
      const o = off.getContext('2d');
      if (!o) return;
      const s = ow / vw;
      o.setTransform(s, 0, 0, s, 6 * s, 0);
      o.lineWidth = 7;
      o.lineCap = 'round';
      o.lineJoin = 'round';
      o.stroke(new Path2D(KNOT_STROKES.join(' ')));
      o.beginPath();
      o.ellipse(KNOT_O[0], KNOT_O[1], KNOT_O[2], KNOT_O[3], 0, 0, Math.PI * 2);
      o.stroke();
      const data = o.getImageData(0, 0, ow, oh).data;
      const gap = Math.max(5, Math.round(ow / 190));
      pts = [];
      for (let y = 0; y < oh; y += gap) for (let x = 0; x < ow; x += gap) if (data[(y * ow + x) * 4 + 3] > 120) pts.push([x, y + 8]);
    };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = getComputedStyle(c).color;
      for (const [x, y] of pts) {
        const run = Math.pow(0.5 + 0.5 * Math.sin((x / w) * Math.PI * 3 - t * STRAND_SPEED), 12);
        const near = Math.exp(-((x - fm.x) ** 2 + (y - fm.y) ** 2) / 9000);
        ctx.globalAlpha = Math.min(1, 0.16 + 0.5 * run + 0.7 * near);
        ctx.beginPath();
        ctx.arc(x, y, 1.2 + 1.2 * near + 0.5 * run, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const loop = (now: number) => {
      draw(now / 1000);
      raf = onScreen && !document.hidden ? requestAnimationFrame(loop) : 0;
    };
    const go = () => {
      if (!still && !raf && onScreen && !document.hidden) raf = requestAnimationFrame(loop);
    };
    const size = new ResizeObserver(() => {
      build();
      draw(0);
    });
    size.observe(c);
    const seen = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      go();
    });
    seen.observe(c);
    const onMove = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      fm.x = e.clientX - r.left;
      fm.y = e.clientY - r.top;
    };
    const onLeave = () => {
      fm.x = fm.y = -1e4;
    };
    c.addEventListener('pointermove', onMove);
    c.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', go);
    return () => {
      cancelAnimationFrame(raf);
      size.disconnect();
      seen.disconnect();
      c.removeEventListener('pointermove', onMove);
      c.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', go);
    };
  }, []);
  return <canvas ref={ref} className="wl-dots" aria-hidden />;
}

/**
 * Sign in as a pane of glass that asks one thing at a time. Continue checks
 * the address is shaped like one, breaks it into dust and brings in the
 * password; the address stays visible as the subtitle with a way back to
 * change it. The pane tilts a little toward the pointer, and the glare
 * follows it.
 */
function GlassSignIn({ initialMode, linkError, onClose }: { initialMode: Mode; linkError: string | null; onClose: () => void }) {
  const { signIn, signUp, signInWithGoogle } = useAuth();
  const [mode, setMode] = useState<Mode>(initialMode);
  const { requestReset } = useAuth();
  // An expired reset link lands on the reset step, with the reason.
  const [stage, setStage] = useState<'email' | 'password' | 'sent' | 'reset' | 'reset-sent'>(linkError ? 'reset' : 'email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(linkError);
  const pane = useRef<HTMLFormElement>(null);
  const emailBox = useRef<HTMLDivElement>(null);
  // Fades out before SheetPresence lets it go, rather than vanishing.
  const presence = useSheetPresence();
  const closing = presence?.closing ?? false;
  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(() => presence?.done(), motionless() ? 0 : 320);
    return () => window.clearTimeout(t);
  }, [closing, presence]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = pane.current?.querySelector<HTMLInputElement>(stage === 'email' || stage === 'reset' ? 'input[type=email]' : 'input:not([type=email])');
    const t = window.setTimeout(() => el?.focus(), 350);
    return () => window.clearTimeout(t);
  }, [stage]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  function tilt(e: ReactPointerEvent) {
    const el = pane.current;
    if (!el || e.pointerType !== 'mouse' || motionless()) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--ry', `${((x - 0.5) * 10).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${((0.5 - y) * 8).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
  }
  function untilt() {
    pane.current?.style.setProperty('--rx', '0deg');
    pane.current?.style.setProperty('--ry', '0deg');
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (stage === 'reset') {
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        setError('Enter the address the account uses.');
        return;
      }
      setBusy(true);
      const result = await requestReset(email);
      setBusy(false);
      if (result.error) setError(result.error);
      else setStage('reset-sent');
      return;
    }

    if (stage === 'email') {
      // Said here rather than by a greyed-out button, which gives no reason.
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        setError(email.trim() ? 'That does not look like an email address yet.' : 'Enter your email address.');
        return;
      }
      const input = emailBox.current?.querySelector('input');
      if (input && !motionless()) dissolve(input);
      setStage('password');
      return;
    }

    if (!password) {
      setError('Enter your password.');
      return;
    }
    if (mode === 'up' && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }

    setBusy(true);
    if (mode === 'in') {
      const result = await signIn(email, password);
      setBusy(false);
      if (result.error) setError(result.error);
      return;
    }

    const result = await signUp(email, password);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    // Reported rather than hidden. Being told to check an inbox for an account
    // you already have would leave you waiting for an email that never comes.
    if (result.alreadyExists) {
      setError('That address already has an account. Sign in instead.');
      setMode('in');
      return;
    }
    if (result.confirmationSent) setStage('sent');
  }

  const heading =
    stage === 'sent' || stage === 'reset-sent' ? (
      <>
        Check your <em>email</em>
      </>
    ) : stage === 'reset' ? (
      <>
        Reset your <em>password</em>
      </>
    ) : mode === 'in' ? (
      <>
        Welcome <em>back</em>
      </>
    ) : (
      <>
        Start your <em>term</em>
      </>
    );

  return (
    <div
      className="wl-scrim"
      data-closing={closing || undefined}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wl-glass-h"
      onPointerMove={tilt}
      onPointerLeave={untilt}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form ref={pane} className="wl-glass" onSubmit={onSubmit} noValidate data-step={stage}>
        <span className="wl-glare" aria-hidden />
        <button type="button" className="wl-x" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <KnotWordmark className="wl-glass-mark" weight={9} />
        <h2 id="wl-glass-h">{heading}</h2>

        {stage === 'sent' || stage === 'reset-sent' ? (
          <>
            <p className="wl-glass-sub">
              {stage === 'sent'
                ? `A confirmation link is on its way to ${email}. Open it on this device and you are in.`
                : `If ${email.trim()} has an account, a link is on its way. It works once, for an hour.`}
            </p>
            <button
              type="button"
              className="wl-go"
              onClick={() => {
                setStage('email');
                setMode('in');
                setPassword('');
                setError(null);
              }}
            >
              Back to sign in
            </button>
          </>
        ) : (
          <>
            <p className="wl-glass-sub">
              {stage === 'password' ? (
                <>
                  {email}{' '}
                  <button
                    type="button"
                    className="wl-link"
                    onClick={() => {
                      setStage('email');
                      setError(null);
                    }}
                  >
                    Change
                  </button>
                </>
              ) : stage === 'reset' ? (
                'An email with a link to set a new one.'
              ) : (
                <>
                  {mode === 'in' ? 'Sign in with the email you study with.' : 'An email and a password. Nothing else.'}{' '}
                  {/* Before the address is asked for, so anyone can read what is kept first. */}
                  <a className="wl-link" href="/privacy.html" target="_blank" rel="noopener">
                    How your data is kept
                  </a>
                </>
              )}
            </p>

            <div ref={emailBox} className="wl-step" data-on={stage === 'email' || stage === 'reset' || undefined}>
              <Field
                label="Email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@school.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={stage === 'email' || stage === 'reset' ? error : null}
                tabIndex={stage === 'email' || stage === 'reset' ? 0 : -1}
              />
            </div>
            <div className="wl-step" data-on={stage === 'password' || undefined}>
              <div>
                <PasswordField
                  // Tells a password manager which of the two this is, so it offers to
                  // save a new one rather than autofilling an old one over the top.
                  autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={setPassword}
                  hint={mode === 'up' ? `At least ${MIN_PASSWORD} characters.` : undefined}
                  error={stage === 'password' ? error : null}
                />
              </div>
            </div>

            <button type="submit" className="wl-go" data-busy={busy || undefined} disabled={busy}>
              {stage === 'reset' ? (busy ? 'Sending' : 'Send the link') : stage === 'email' ? 'Continue' : busy ? 'Working' : mode === 'in' ? 'Sign in' : 'Create account'}
            </button>

            {stage === 'email' && (
              <button
                type="button"
                className="wl-go wl-google"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  const result = await signInWithGoogle();
                  // On success the page leaves (or, on desktop, the browser opens), so only a failure lands here.
                  setBusy(false);
                  if (result.error) setError(result.error);
                }}
              >
                Continue with Google
              </button>
            )}

            {mode === 'in' && stage === 'password' && (
              <button type="button" className="wl-link wl-forgot" onClick={() => {
                  setStage('reset');
                  setError(null);
                }}
              >
                Forgot your password?
              </button>
            )}
            {stage === 'reset' ? (
              <p className="wl-swap">
                <button
                  type="button"
                  className="wl-link"
                  onClick={() => {
                    setStage(email ? 'password' : 'email');
                    setError(null);
                  }}
                >
                  Back to sign in
                </button>
              </p>
            ) : (
              <p className="wl-swap">
                {mode === 'in' ? 'New here? ' : 'Have an account? '}
                <button type="button" className="wl-link" onClick={() => switchMode(mode === 'in' ? 'up' : 'in')}>
                  {mode === 'in' ? 'Start your term' : 'Sign in'}
                </button>
              </p>
            )}
          </>
        )}
      </form>
    </div>
  );
}

/**
 * The typed address breaks into dust, left to right, drawn on a canvas laid
 * over the input for the second it takes. The input's own text is hidden
 * meanwhile and restored after, so nothing about the value changes.
 */
function dissolve(input: HTMLInputElement) {
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  const d = Math.min(window.devicePixelRatio || 1, 2);
  const c = document.createElement('canvas');
  c.className = 'wl-dust';
  Object.assign(c.style, {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  });
  c.width = r.width * d;
  c.height = r.height * d;
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  if (!ctx) return c.remove();
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  ctx.fillStyle = cs.color;
  ctx.textBaseline = 'middle';
  ctx.fillText(input.value, parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), r.height / 2);
  const img = ctx.getImageData(0, 0, c.width, c.height).data;
  const grains: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    a: number;
    wait: number;
  }[] = [];
  for (let y = 0; y < c.height; y += 2)
    for (let x = 0; x < c.width; x += 2)
      if (img[(y * c.width + x) * 4 + 3] > 110)
        grains.push({
          x: x / d,
          y: y / d,
          vx: Math.random() * 2 + 0.4,
          vy: (Math.random() - 0.5) * 1.3,
          a: 1,
          wait: (x / c.width) * 22,
        });
  input.style.color = 'transparent';
  const step = () => {
    ctx.clearRect(0, 0, r.width, r.height);
    let live = 0;
    for (const g of grains) {
      if (g.wait-- > 0) {
        ctx.globalAlpha = 1;
        ctx.fillRect(g.x, g.y, 1.3, 1.3);
        live++;
        continue;
      }
      g.x += g.vx;
      g.y += g.vy - 0.35;
      g.a -= 0.024;
      if (g.a > 0) {
        live++;
        ctx.globalAlpha = g.a;
        ctx.fillRect(g.x, g.y, 1.3, 1.3);
      }
    }
    if (live) requestAnimationFrame(step);
    else {
      c.remove();
      input.style.color = '';
    }
  };
  step();
}

/** A password well with Show, because typing one blind on a phone is the commonest failure. */
function PasswordField({
  label = 'Password',
  autoComplete,
  value,
  onChange,
  hint,
  error,
}: {
  label?: string;
  autoComplete: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  error?: string | null;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      label={label}
      type={shown ? 'text' : 'password'}
      autoComplete={autoComplete}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required
      hint={hint}
      error={error}
      trailing={
        <button
          type="button"
          className="signin-show"
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      }
    />
  );
}

/**
 * Opened from a reset email: already signed in by the link, and asked for
 * the new password before anything else. Nothing behind it renders until
 * this is done or abandoned, because "signed in without knowing your
 * password" is a state worth leaving quickly.
 */
export function NewPassword() {
  const { setNewPassword, signOut, session } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await setNewPassword(password);
    setBusy(false);
    if (result.error) setError(result.error);
  }

  return (
    <main className="signin">
      <Tickets />
      <div className="signin-brand">
        <h1 className="signin-word">New password</h1>
        <p className="signin-line">For {session?.user.email ?? 'your account'}. Choose one and you are back in.</p>
      </div>
      <form onSubmit={save} className="mat mat-raised signin-card" noValidate>
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          hint={`At least ${MIN_PASSWORD} characters.`}
          error={error}
        />
        <Button type="submit" variant="primary" full disabled={busy}>
          {busy ? 'Saving' : 'Save and open the planner'}
        </Button>
        <button type="button" className="signin-forgot" onClick={() => void signOut()}>
          Not now, sign out
        </button>
      </form>
    </main>
  );
}

/**
 * Three tickets, drifting: the app's own slips in miniature, so the screen
 * says what this is before the words do. Decorative, and hidden from screen
 * readers, which get the heading instead.
 */
export function Tickets() {
  const tickets: {
    n: string;
    u: string;
    title: string;
    meta: string;
    tone: string;
    c: number;
  }[] = [
    {
      n: '11:59',
      u: 'p.m.',
      title: 'Lab 3 report',
      meta: 'COEN 212 · 5%',
      tone: '--t-critical',
      c: 1,
    },
    {
      n: '3',
      u: 'days',
      title: 'Problem set 4',
      meta: 'PHYS 205 · Wed',
      tone: '--t-urgent',
      c: 5,
    },
    {
      n: '9',
      u: 'days',
      title: 'Midterm',
      meta: 'COEN 231 · exam',
      tone: '--t-approaching',
      c: 3,
    },
  ];
  return (
    <div className="signin-hero" aria-hidden>
      {tickets.map((t, i) => (
        <div key={t.title} className={`mat signin-tk signin-tk-${i + 1}`} data-block style={{ '--b': `var(--c-${t.c}-rgb)` } as CSSProperties}>
          <span className="signin-stub" style={{ color: `var(${t.tone})` }}>
            <b>{t.n}</b>
            <i>{t.u}</i>
          </span>
          <span className="signin-tk-body">
            <b>{t.title}</b>
            <i>{t.meta}</i>
          </span>
          <span className="signin-ring" />
        </div>
      ))}
    </div>
  );
}
