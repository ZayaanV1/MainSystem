import { useEffect, useState } from 'react';
import { KnotWordmark } from '../components/KnotWordmark';
import { PublicBar, PublicFooter, motionless } from './WelcomeScreens';
import '../styles/welcome.css';
import '../styles/showcase.css';

/**
 * Notch, Knott's companion app for the Mac, at /notch.
 *
 * A separate app that lives in the strip around the MacBook camera. It pairs
 * with a Knott account through the consent page (Supabase OAuth, client
 * "Notch") and then reads the planner live. This page is public, signed in or
 * out, and linked from the welcome page.
 *
 * The notch is drawn from the app's own three states: at rest it shows only
 * music or a running focus timer, pointing at it shows the widget board, and a
 * click opens the Today tab.
 */

type Mode = 'rest' | 'hover' | 'open';

const ORDER: Mode[] = ['rest', 'hover', 'open', 'hover'];

const STATES: { mode: Mode; k: string; p: string }[] = [
  { mode: 'rest', k: 'At rest', p: 'Only the camera, unless a focus timer is running or music is playing.' },
  { mode: 'hover', k: 'When you point at it', p: 'A board of small widgets. You choose which ones show and how big they are.' },
  { mode: 'open', k: 'When you click', p: 'Your next deadline counting down, today’s classes, and a checklist you can tick.' },
];

const MORE = [
  { k: 'Music and lyrics', p: 'Controls for Spotify or Music, with lyrics in time with the song.' },
  { k: 'Focus timer', p: 'Counts down beside the camera and starts your break for you.' },
  { k: 'Clipboard history', p: 'What you copied, sorted by kind, with nine paste slots. Anything a password manager marks as private is never kept.' },
  { k: 'File shelf', p: 'Drop files on the notch to carry them between windows and Spaces. Removing one never touches the file.' },
  { k: 'Workspaces', p: 'Save the apps you have open under a name and reopen them together.' },
  { k: 'Mac stats', p: 'Battery, memory and processor. It can also show volume and brightness in place of the system pop-up.' },
  { k: 'More than one screen', p: 'Pick which displays show it. Screens without a notch get a floating island.' },
  { k: 'Your Knott theme', p: 'It follows the theme and colour scheme you picked in Knott, until you choose its own.' },
];

export function NotchPage() {
  useEffect(() => {
    document.title = 'Notch for Mac · Knott';
    return () => {
      document.title = 'Knott';
    };
  }, []);

  return (
    <main className="welcome sc">
      <PublicBar home="/">
        <a href="#features">Features</a>
        <a href="#pair">Pairing</a>
        <a href="#download">Download</a>
        <a className="wl-in" href="/">
          Open Knott
        </a>
      </PublicBar>

      <section id="top" className="nh">
        <NotchLoop />
        <div className="sc-wrap nh-copy">
          <h1 className="nh-title">Notch</h1>
          <div>
            <p className="sc-lede">
              A Mac app that turns the notch into a small view of your day. It pairs with your Knott account and shows what is
              due, today&rsquo;s classes and your checklist.
            </p>
            <p className="sc-fine">Not ready to download yet. It will be free, for macOS 14 or later on Apple silicon.</p>
          </div>
        </div>
      </section>

      <section id="features" className="sc-sec">
        <div className="sc-wrap">
          <h2 className="sc-h2">It stays small until you reach for it.</h2>
          <div className="nst">
            {STATES.map((s) => (
              <figure key={s.mode}>
                <MacScreen mode={s.mode} className="scr-tile" />
                <figcaption>
                  <b>{s.k}</b>
                  {s.p}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section id="more" className="sc-sec">
        <div className="sc-wrap">
          <h2 className="sc-h2">What else it does</h2>
          <dl className="sc-qa">
            {MORE.map((x) => (
              <div key={x.k}>
                <dt>{x.k}</dt>
                <dd>{x.p}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="pair" className="sc-sec">
        <div className="sc-wrap sc-split sc-mid">
          <div>
            <h2 className="sc-h2">Pair it with Knott from your browser.</h2>
            <p className="sc-lede">
              Choose Pair with Knott in Notch. Your browser opens and shows what Notch will be able to do. Choose Allow and
              your day appears in the notch. It works however you sign in to Knott, Google included.
            </p>
            <p className="sc-fine">It stays paired on that Mac until you disconnect it in Settings, under Connected apps.</p>
          </div>
          <div className="cs" aria-hidden>
            <KnotWordmark className="cs-mark" weight={9} />
            <strong>Connect Notch</strong>
            <p>It will be able to</p>
            <ul>
              <li>Show your day in the Mac notch: what is due, today&rsquo;s events and the checklist</li>
              <li>Tick off the checklist and add work from the notch</li>
              <li>Read and change your planner the way Knott itself can, from this Mac</li>
            </ul>
            <div className="cs-actions">
              <span className="sc-btn">Don&rsquo;t allow</span>
              <span className="sc-btn sc-btn-solid">Allow</span>
            </div>
          </div>
        </div>
      </section>

      <section id="download" className="sc-sec">
        <div className="sc-wrap">
          <h2 className="sc-h2">Get Notch</h2>
          <div className="sc-dl-row">
            <p className="nh-soon">
              <b>Download for Mac</b>
              <span>Not ready yet. It will need macOS 14 or later on Apple silicon.</span>
            </p>
            <a href="/">
              <b>Make a Knott account</b>
              <span>Needed for your day. Music, the clipboard and the shelf work without one.</span>
            </a>
          </div>
        </div>
      </section>

      <PublicFooter />
    </main>
  );
}

/** The top of a Mac screen, the notch going through its states. Holds on the board when motion is off. */
export function NotchLoop() {
  const [i, setI] = useState(1);
  useEffect(() => {
    if (motionless()) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % ORDER.length), 2800);
    return () => window.clearInterval(t);
  }, []);
  return <MacScreen mode={ORDER[i]} className="scr-wide" />;
}

function MacScreen({ mode, className }: { mode: Mode; className: string }) {
  return (
    <div className={`scr ${className}`} aria-hidden>
      <div className="mb">
        <b>Pages</b>
        <span>File</span>
        <span>Edit</span>
        <span>View</span>
        <span className="mb-r">Thu Oct 16 2:05 PM</span>
      </div>
      <div className="win">
        <div className="win-bar">
          <i />
          <i />
          <i />
          <span>Lab 5 report</span>
        </div>
        <div className="win-doc">
          <b>Lab 5: Sequential circuits</b>
          <small>COEN 311 · Thursday section</small>
          <p>
            The objective of this lab was to design a 4-bit synchronous counter using D flip-flops and verify its timing on the
            FPGA board. The counter increments on each rising edge of the clock and resets when the clear input is held low.
          </p>
          <p>
            Figure 2 shows the measured waveform at 1 kHz. The propagation delay between the clock edge and the change on Q3
            was 11.4 ns, within the 15 ns limit given in the datasheet.
          </p>
        </div>
      </div>
      <div className="nx" data-mode={mode}>
        <div className="nx-rest">
          <span>18:42</span>
          <Bars />
        </div>
        <div className="nx-board">
          <div className="nx-song">
            <i className="nx-art" />
            <b>Last Stop Glow</b>
            <span>Night Bus Choir</span>
          </div>
          <div>
            <small>Next due</small>
            <b>Lab 5 report</b>
            <span className="nx-due">9h 54m</span>
          </div>
          <div>
            <small>Today</small>
            <b>ENGR 213</b>
            <span>3:00 PM</span>
          </div>
          <div>
            <small>Checklist</small>
            <b>2 left</b>
            <span>2 of 4 done</span>
          </div>
        </div>
        <div className="nx-open">
          <div>
            <small>Next</small>
            <b>Lab 5 report</b>
            <span>COEN 311 · Thu 11:59 PM</span>
            <strong className="nx-due">9h 54m</strong>
            <span className="nx-go">Start focus</span>
          </div>
          <div>
            <small>Today</small>
            <p className="nx-past">
              <time>10:15 AM</time>COEN 311
            </p>
            <i className="nx-now" />
            <p>
              <time>3:00 PM</time>ENGR 213
            </p>
            <p>
              <time>6:30 PM</time>Study group
            </p>
          </div>
          <div className="nx-ticks">
            <small>Checklist</small>
            <p data-done="">Review lecture 9</p>
            <p data-done="">Email the TA</p>
            <p>Pack calculator</p>
            <p>Practice problems</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The equalizer that shows while music plays. */
function Bars() {
  return (
    <span className="nx-eq">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
