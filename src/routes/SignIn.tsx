import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '../components/Button';
import { KnotStrand } from '../components/KnotStrand';
import { KnotWordmark } from '../components/KnotWordmark';
import { Field } from '../components/Field';
import { SheetPresence, useSheetPresence } from '../components/Sheet';
import { useAuth } from '../lib/auth';
import { useMagnetic } from '../lib/useMagnetic';
import { NotchLoop } from './NotchPage';
import { Features, ProductWindow, PublicBar, PublicFooter, motionless } from './WelcomeScreens';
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
 * it: the Today screen, four things the app does, Notch, short answers and the
 * downloads. The drawn screens live in WelcomeScreens. Headings are plain
 * sentences in one face: no accent words, small capitals or numbered steps,
 * which read as machine-made (Dec 2026).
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
 * Fixed names on one rolling release of the public Knott repo, so these links
 * never need to know a version number. .github/workflows/desktop.yml builds the
 * files and scripts/publish-desktop.sh puts them there.
 */
const DOWNLOADS = [
  {
    os: 'mac',
    label: 'Download for Mac',
    note: 'Apple silicon and Intel, as a .dmg',
    href: 'https://github.com/ZayaanV1/Knott/releases/download/desktop/Knott-mac.dmg',
  },
  {
    os: 'win',
    label: 'Download for Windows',
    note: 'Installer, as an .msi',
    href: 'https://github.com/ZayaanV1/Knott/releases/download/desktop/Knott-windows.msi',
  },
] as const;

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
  {
    q: 'What happens if I miss a day?',
    a: 'Nothing. Knott keeps no streaks, and a missed day can be filled in later if you want the record.',
  },
  {
    q: 'Does it work offline?',
    a: 'Yes. What you add offline is kept on your device and sent when you reconnect. If a sync fails, Knott says so and keeps your copy.',
  },
];

export function SignIn() {
  const { linkError, dismissLinkError } = useAuth();
  // Opened straight away when an expired reset link brought them here.
  const [glass, setGlass] = useState<Mode | null>(linkError ? 'in' : null);
  const startRef = useRef<HTMLButtonElement>(null);
  const magnet = useMagnetic();

  const open = (m: Mode) => {
    // The glass is made to sit over the knot.
    window.scrollTo({ top: 0, behavior: motionless() ? 'auto' : 'smooth' });
    setGlass(m);
  };

  return (
    <main className="welcome sc" data-glass={glass ? '' : undefined}>
      <PublicBar home="#top">
        <a href="#features">Features</a>
        <a href="/notch">Notch</a>
        <a href="#faq">Questions</a>
        <a href="#download">Download</a>
        <button type="button" className="wl-in" onClick={() => open('in')}>
          Sign in
        </button>
      </PublicBar>

      <section id="top" className="wl-hero" aria-label="Knott">
        <div className="signin-wash" aria-hidden />
        <KnotStrand syncRef={startRef}>
          <h1 className="signin-grand-word" aria-label="Knott">
            <KnotWordmark />
          </h1>
        </KnotStrand>
        <div className="wl-hero-foot">
          <p className="wl-tag">A planner for your courses, deadlines and exams.</p>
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

      <section id="product" className="sc-sec">
        <div className="sc-wrap sc-split sc-lead">
          <h2 className="sc-h2">Paste a course outline and get your week.</h2>
          <p className="sc-lede">
            Knott reads the dates, asks you to check them, and finds time for the work around your classes.
          </p>
        </div>
        <ProductWindow />
      </section>

      <Features />

      <section id="notch" className="sc-sec">
        <div className="sc-wrap sc-split sc-lead">
          <h2 className="sc-h2">On a Mac, your day can sit in the notch.</h2>
          <div>
            <p className="sc-lede">
              Notch is a separate Mac app that pairs with Knott. Point at the camera to see what is due and what is next, or
              click to tick off your checklist.
            </p>
            <a className="sc-btn" href="/notch">
              See Notch
            </a>
          </div>
        </div>
        <NotchLoop />
      </section>

      <section id="faq" className="sc-sec">
        <div className="sc-wrap">
          <h2 className="sc-h2">Questions</h2>
          <dl className="sc-qa">
            {FAQ.map((f) => (
              <div key={f.q}>
                <dt>{f.q}</dt>
                <dd>{f.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="download" className="sc-sec">
        <div className="sc-wrap">
          <h2 className="sc-h2">Get Knott</h2>
          <div className="sc-dl-row">
            {downloads().map((d) => (
              <a key={d.os} href={d.href}>
                <b>{d.label}</b>
                <span>{d.note}</span>
              </a>
            ))}
            <button type="button" onClick={() => open('up')}>
              <b>Use it in the browser</b>
              <span>Make an account, and add it to your phone&rsquo;s home screen</span>
            </button>
          </div>
        </div>
      </section>

      <PublicFooter />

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

/** Both downloads, the visitor's own system first. */
function downloads() {
  const mine = (navigator.platform || '').toLowerCase().includes('win') ? 'win' : 'mac';
  return [...DOWNLOADS].sort((a, b) => Number(b.os === mine) - Number(a.os === mine));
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
    stage === 'sent' || stage === 'reset-sent'
      ? 'Check your email'
      : stage === 'reset'
        ? 'Reset your password'
        : mode === 'in'
          ? 'Welcome back'
          : 'Start your term';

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
                  {mode === 'in' ? 'Sign in with the email you study with.' : 'You only need an email and a password.'}{' '}
                  {/* Before the address is asked for, so anyone can read what is kept first. */}
                  <a className="wl-link" href="/privacy.html" target="_blank" rel="noopener">
                    How your data is kept
                  </a>
                  {' · '}
                  <a className="wl-link" href="/terms.html" target="_blank" rel="noopener">
                    Terms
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
 * A sign-in link held for a yes (see authLink.ts).
 *
 * Shown when a link answers no sign-in started on this device, or would
 * replace the account already signed in. It names the account the link
 * belongs to, so a link someone else made for their own account cannot
 * quietly become the planner this person keeps writing into.
 */
export function ConfirmLink() {
  const { pendingLink, acceptLink, declineLink } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!pendingLink) return null;
  const who = pendingLink.email ?? 'another account';

  return (
    <main className="signin">
      <Tickets />
      <div className="signin-brand">
        <h1 className="signin-word">Check this link</h1>
        <p className="signin-line">
          {pendingLink.current
            ? `You are signed in as ${pendingLink.current}. This link would switch you to ${who}.`
            : `This link signs you in as ${who}.`}{' '}
          Continue only if you asked for it.
        </p>
      </div>
      <div className="mat mat-raised signin-card">
        <Button
          type="button"
          variant="primary"
          full
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void acceptLink();
          }}
        >
          {busy ? 'Signing in' : `Continue as ${who}`}
        </Button>
        <button type="button" className="signin-forgot" onClick={declineLink}>
          {pendingLink.current ? `Stay as ${pendingLink.current}` : 'Not now'}
        </button>
      </div>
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
