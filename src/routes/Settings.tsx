import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarFeeds } from './CalendarFeeds';
import { EASE } from '../lib/motion';
import { announce } from '../lib/announce';
import { sweepFrom } from '../lib/transition';
import { ThemePicker, WallpaperAndGlass } from '../components/ThemePicker';
import { OptionGroup, OptionRow, PictureCards, SwitchRow } from '../components/SettingsCard';
import { Segmented } from '../components/Segmented';
import { StyleGlyph } from '../components/calendar/WeekStyles';
import { CALENDAR_STYLES, readCalendarStyle, writeCalendarStyle, type CalendarStyle } from '../lib/calendarStyle';
import { useMediaQuery } from '../lib/useMediaQuery';
import { ArrangeToday } from '../components/ArrangeToday';
import { badgeOn, badgeSupported, setBadgeOn } from '../lib/badge';
import { moduleOn, usePreferences } from '../lib/preferences';
import { currentRoute, formatRoute } from '../lib/route';
import { accountValue, featuresValue, lookValue, notificationsValue, textsFirstValue } from '../lib/settingsSummary';
import {
  bridgeStatus,
  forgetFact,
  isSensitive,
  loadKeepSensitive,
  saveKeepSensitive,
  imessageLink,
  issueBridgeKey,
  loadCheckins,
  saveCheckins,
  type CheckinSettings,
  loadMemory,
  loadShareAbood,
  saveShareAbood,
  telegramLink,
  telegramLinked,
  unlinkHandle,
  type BridgeStatus,
  type MemoryFact,
} from '../lib/abood';
import { SectionHead } from '../components/SectionHead';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Chip } from '../components/Chip';
import { Field } from '../components/Field';
import { loadDigestSettings, type DigestSettings as DigestSettingsRow } from '../lib/planner';
import { deleteAccount, hasOwnApiKey, hasOwnGroqKey, setOwnApiKey, setOwnGroqKey } from '../lib/account';
import { OWN_FACE, SKINS, applyTheme, readTheme, writeTheme, type ThemeChoice } from '../lib/theme';
import { setAppearance, useAppearance, type GlassLevel, type MotionLevel, type SlipStyle, type TabTransition, type TextFont, type TitleFont } from '../lib/appearance';
import { EmptyState } from '../components/EmptyState';
import { useAuth } from '../lib/auth';
import { exportCsv, exportJson } from '../lib/export';
import { connectGmail, disconnectGmail, finishGmail, gmailStatus, readGmailReturn, type GmailStatus } from '../lib/gmail';
import { fetchDeliveryLog, type DeliveryRow } from '../lib/health';
import { pushStatus, subscribeToPush, type PushStatus } from '../lib/notifications';
import { subscribeSw, type SwState } from '../lib/sw';
import { DigestSettings } from './DigestSettings';
import { Help } from './Help';
import { calendarFeedUrl } from '../lib/planner';
import { supabase } from '../lib/supabase';
import {
  activeTimezone,
  detectedTimezone,
  formatDay,
  formatTime,
  localDayKey,
  zoneAbbrev,
} from '../lib/time';
import { saveTimezone } from '../lib/planner';
import {
  disconnectApp,
  loadConnectedApps,
  loadConnectorChanges,
  undoChange,
  type ConnectedApp,
  type ConnectorChange,
} from '../lib/connections';

/**
 * Settings.
 *
 * In Phase 0 this is mostly the proof surface: is the notification pipeline
 * alive, and can I get my data out. Both questions have to be answerable
 * without opening a database console.
 */

const PUSH_COPY: Record<PushStatus, string> = {
  unsupported: 'This browser cannot receive push notifications.',
  'needs-install': 'Add the app to your home screen first. iOS requires it for push.',
  'needs-permission': 'Push is not enabled on this device.',
  denied: 'Notifications are blocked. Change this in iOS Settings, then reload.',
  'no-service-worker':
    'The service worker has not started, so push cannot be set up. Close the app fully and reopen it.',
  'device-only':
    'This device is subscribed, but the server has no record of it — so nothing would be delivered. Register it again.',
  subscribed: 'Push is enabled, and the server knows about this device.',
};

export function Settings({ onChanged = () => {} }: { onChanged?: () => void } = {}) {
  const { signOut, session } = useAuth();
  const userId = session?.user.id ?? '';

  const [log, setLog] = useState<DeliveryRow[]>([]);
  const [push, setPush] = useState<PushStatus | null>(null);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [sw, setSw] = useState<SwState>({ status: 'registering' });

  useEffect(() => subscribeSw(setSw), []);

  /*
   * Which page is open, and the slide between pages: forward comes in from
   * the right, Back from the left (rule 12), and each page opens at its top.
   */
  const [page, setPage] = useState<PageId | null>(() => pageFrom(currentRoute().page));
  const desk = useMediaQuery('(min-width: 64rem)');
  const stage = useRef<HTMLDivElement>(null);
  const direction = useRef<1 | -1>(1);
  // Each page is an address (/settings/abood), so Back returns to the list
  // and a reload stays on the page.
  const go = (next: PageId | null) => {
    direction.current = next ? 1 : -1;
    if (next) window.history.pushState(null, '', formatRoute({ screen: 'settings', page: next }));
    else if (pageFrom(currentRoute().page)) window.history.back();
    setPage(next);
  };
  useEffect(() => {
    const onPop = () => {
      const r = currentRoute();
      if (r.screen !== 'settings') return;
      const next = pageFrom(r.page);
      direction.current = next ? 1 : -1;
      setPage(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    const el = stage.current;
    if (!el || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate(
      [
        { opacity: 0, transform: `translateX(${direction.current * 28}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 320, easing: EASE.glide },
    );
  }, [page]);

  // What each row says it is set to.
  const prefs = usePreferences();
  const [digest, setDigest] = useState<DigestSettingsRow | null>(null);
  const [keys, setKeys] = useState<{ groq: boolean; gemini: boolean } | null>(null);
  const [telegram, setTelegram] = useState<boolean | null>(null);
  const [checkins, setCheckins] = useState<CheckinSettings | null>(null);
  // The list's values load whenever the list is on screen: always on a desk.
  const listShown = desk || page === null;
  useEffect(() => {
    if (!listShown) return;
    void loadDigestSettings().then(setDigest);
    void Promise.all([hasOwnGroqKey(), hasOwnApiKey()]).then(([groq, gemini]) => setKeys({ groq, gemini }));
    void telegramLinked().then(setTelegram);
    void loadCheckins().then(setCheckins);
  }, [listShown]);
  const look = useAppearance();
  const [find, setFind] = useState('');
  const [week, setWeek] = useState<CalendarStyle>(readCalendarStyle);
  const summary = {
    look: lookValue(prefs.look, SKINS.find((k) => k.id === prefs.skin)?.name ?? ''),
    glass: prefs.look !== 'glass' ? 'Glass only' : look.visionBackground === 'off' ? 'Off' : 'On',
    fonts: TEXT_FONTS.find((o) => o.value === look.text)?.name ?? null,
    layouts: `${SLIP_OPTIONS.find((o) => o.value === look.slip)?.name} · ${CALENDAR_STYLES.find((c) => c.value === week)?.label}`,
    motion: { full: 'Full', calm: 'Calm', none: 'None' }[look.motion],
    notifications: notificationsValue(digest),
    features: featuresValue(prefs),
    textsFirst: textsFirstValue(checkins),
    keys: keys ? (keys.groq || keys.gemini ? [keys.groq ? 'Groq' : null, keys.gemini ? 'Gemini' : null].filter(Boolean).join(', ') : 'Shared') : null,
    telegram: telegram === null ? null : telegram ? 'Telegram' : 'This app',
  };

  // A failed export used to vanish as an unhandled rejection: the button did
  // nothing and said nothing. It says what failed now.
  const [badge, setBadge] = useState(badgeOn);
  const [exporting, setExporting] = useState(false);
  const [exportProblem, setExportProblem] = useState<string | null>(null);
  async function runExport(run: () => Promise<void>) {
    setExporting(true);
    setExportProblem(null);
    try {
      await run();
    } catch (e) {
      setExportProblem(`${(e as Error).message} Nothing was downloaded; try again.`);
    } finally {
      setExporting(false);
    }
  }

  const reload = useCallback(async () => {
    const [rows, status] = await Promise.all([fetchDeliveryLog(), pushStatus()]);
    setLog(rows);
    setPush(status);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function sendTest() {
    setTesting(true);
    setMessage(null);

    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Not signed in.');

      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/dispatch`, {
        method: 'POST',
        headers: {
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });

      const body = await res.json();

      setMessage(
        res.ok && body.delivered
          ? `Sent via ${body.channel}. Check your phone.`
          : `Couldn't send. ${body.errors?.join('; ') ?? `HTTP ${res.status}`}`,
      );
    } catch (e) {
      // Safari reports every blocked or failed request as "Load failed", which
      // tells you nothing. The overwhelmingly likely cause is that the server
      // does not recognise this origin, so say that instead of repeating it.
      const raw = (e as Error).message;
      setMessage(
        /load failed|failed to fetch|networkerror/i.test(raw)
          ? "Couldn't reach the server. Check your connection and try again."
          : `Couldn't send. ${raw}`,
      );
    } finally {
      setTesting(false);
      void reload();
    }
  }

  async function enablePush() {
    setMessage(null);
    const result = await subscribeToPush();
    setMessage(result.ok ? 'Push enabled on this device.' : `Couldn't enable push. ${result.error}`);
    void reload();
  }

  /*
   * One short page of grouped rows, each saying what it is set to and opening
   * into its own page (the UI overview). The same fourteen sections, none
   * removed (rule 13): they were one 5,600 px page in the order they were
   * built, with the AI keys between the delivery log and iMessage.
   */
  const pages: Record<PageId, { title: string; lede?: string; body: ReactNode; parent?: PageId }> = {
    help: { title: 'How it works', body: <Help /> },
    notifications: {
      title: 'Notifications',
      body: (
        <>
          <OptionGroup title="This device">
            <OptionRow label="Push" note={push ? PUSH_COPY[push] : 'Checking'}>
              <div className="flex flex-wrap justify-end gap-2">
                {/* Offered for every state a tap can actually fix. Hiding it
                    when the browser claimed success is what let a
                    half-registered device sit there looking fine. */}
                {(push === 'needs-permission' || push === 'device-only' || push === 'no-service-worker') && (
                  <Button size="sm" onClick={enablePush}>{push === 'device-only' ? 'Register this device' : 'Enable push here'}</Button>
                )}
                <Button size="sm" variant="secondary" onClick={sendTest} disabled={testing}>
                  {testing ? 'Sending' : 'Send a test'}
                </Button>
              </div>
            </OptionRow>
            {/* The registration result, stated outright. This failed silently
                for two days: no registration, no error, and a status line
                confidently reporting success. */}
            {(sw.status === 'failed' || sw.status === 'unsupported' || message) && (
              <div className="set-row">
                <span className="set-row-text">
                  {sw.status === 'failed' && <span className="type-note text-t-overdue">Service worker did not register: {sw.error}</span>}
                  {sw.status === 'unsupported' && <span className="type-note text-text-low">This browser has no service worker support.</span>}
                  {message && <span role="status" className="type-note text-text-mid">{message}</span>}
                </span>
              </div>
            )}
            {badgeSupported() && (
              <SwitchRow
                label="Today’s count on the app icon"
                note="What is due today and still open. It falls as you finish, and never counts what was missed"
                checked={badge}
                onChange={(on) => {
                  setBadgeOn(on);
                  setBadge(on);
                }}
              />
            )}
          </OptionGroup>

          <DigestSettings />

          {/* Behind a fold: it is for when a digest did not arrive, not for
              every visit to this page. */}
          <OptionGroup title="Troubleshoot">
            <details className="set-fold">
              <summary className="set-row">
                <span className="set-row-text">
                  <span className="set-row-label">Delivery log</span>
                  <span className="type-note text-text-low">For when a digest did not arrive</span>
                </span>
                <svg aria-hidden className="settings-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </summary>
              {log.length === 0 ? (
                <p className="set-row type-note text-text-low">No delivery attempts recorded yet.</p>
              ) : (
                log.map((row) => (
                  <div key={row.id} className="set-row items-baseline">
                    <span
                      aria-hidden
                      className={[
                        'h-2 w-2 shrink-0 rounded-pill',
                        row.status === 'sent' ? 'bg-t-done' : row.status === 'failed' ? 'bg-t-overdue' : 'bg-text-low',
                      ].join(' ')}
                    />
                    <span className="set-row-text">
                      {/* Status is written as well as coloured — colour is
                          never the only signal, including here. */}
                      <span className="type-label text-text-hi">
                        {row.status} &middot; {row.kind}
                        {row.channel ? ` · ${row.channel}` : ''}
                      </span>
                      {row.error && <span className="type-note text-text-mid">{row.error}</span>}
                    </span>
                    <span className="type-caption shrink-0 text-text-low">
                      {formatDay(localDayKey(new Date(row.created_at)))} {formatTime(new Date(row.created_at))}
                    </span>
                  </div>
                ))
              )}
            </details>
          </OptionGroup>
        </>
      ),
    },
    timezone: { title: 'Time zone', body: <TimeZone userId={userId} /> },
    theme: { title: 'Theme', lede: 'The material the app is made of, and the colours it is painted in. Any theme takes any scheme.', body: <ThemePage userId={userId} /> },
    glass: { title: 'Wallpaper and glass', lede: 'What sits behind the panels, and how much of it shows through.', body: <WallpaperAndGlass userId={userId} /> },
    fonts: { title: 'Fonts', lede: 'The lettering of titles and big numbers, and the typeface for everything else.', body: <FontsPage /> },
    layouts: { title: 'Layouts', lede: 'How your work and your week are drawn. Every style shows the same things; only the reading changes.', body: <LayoutsPage week={week} onWeek={setWeek} /> },
    motion: { title: 'Motion and effects', lede: 'How much the app moves, and how much glass it draws.', body: <MotionPage /> },
    arrange: { title: 'Features', body: <ArrangeToday userId={userId} /> },
    calendar: {
      title: 'Calendars',
      body: (
        <>
          <CalendarFeeds onChanged={onChanged} />
          <section className="mb-8">
            <SectionHead title="Your deadlines in other calendars" />
            <CalendarFeed bare />
          </section>
        </>
      ),
    },
    keys: {
      // Their own page: the keys fund the briefing and What now too, which do
      // not stop when Abood is switched off.
      title: 'Model and keys',
      parent: 'abood',
      body: (
        <>
          <GroqKey userId={userId} />
          <ApiKey userId={userId} />
        </>
      ),
    },
    abood: {
      // Six rows, each opening the section that used to share one page: that
      // page was 48 buttons and 3,278 px, with two filled buttons for things
      // nobody does twice (15 Nov 2026). Nothing was removed.
      title: 'Abood and AI',
      body: (
        <div className="mat settings-rows mx-4">
          {moduleOn('abood', prefs) && (
            <>
              <SettingsRow label="Channels" value={summary.telegram} onOpen={() => go('channels')} />
              <SettingsRow label="Texts first" value={summary.textsFirst} onOpen={() => go('texts')} />
              <SettingsRow label="Gmail" value={null} onOpen={() => go('gmail')} />
              <SettingsRow label="Memory" value={null} onOpen={() => go('memory')} />
            </>
          )}
          {/* With Abood off the keys stay: they fund the briefing and the
              syllabus reader too, which do not stop with the chatbot. */}
          <SettingsRow label="Model and keys" value={summary.keys} onOpen={() => go('keys')} />
        </div>
      ),
    },
    channels: {
      title: 'Channels',
      parent: 'abood',
      body: (
        <>
          <TextAbood userId={userId} />
          <IMessageAbood userId={userId} />
        </>
      ),
    },
    texts: { title: 'Texts first', parent: 'abood', body: <AboodTextsFirst userId={userId} /> },
    gmail: { title: 'Gmail', parent: 'abood', body: <GmailAccess /> },
    memory: { title: 'Memory', parent: 'abood', body: <AboodMemory userId={userId} /> },
    connected: { title: 'Connected apps', body: <><ShareFromPhone userId={userId} /><ConnectedApps userId={userId} /></> },
    data: {
      title: 'Account',
      body: (
        <>
          <TimeZone userId={userId} />
          <OptionGroup title="Your data">
            <OptionRow label="Export" note="Everything this app holds, in one file. You can leave whenever you want">
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={exporting} onClick={() => void runExport(exportJson)}>JSON</Button>
                <Button size="sm" variant="secondary" disabled={exporting} onClick={() => void runExport(exportCsv)}>CSV</Button>
              </div>
            </OptionRow>
            {exportProblem && (
              <p role="alert" className="set-row type-note text-t-overdue">
                {exportProblem}
              </p>
            )}
          </OptionGroup>
          <DeleteAccount />
        </>
      ),
    },
  };

  const email = session?.user.email ?? '';
  // On a desk the list stays beside the open page, so a page is always open.
  const shownPage = page ?? (desk ? 'theme' : null);
  const open = shownPage ? pages[shownPage] : null;
  const feeds = moduleOn('feeds', prefs);
  const abood = moduleOn('abood', prefs);

  /*
   * The list, in four groups, each row saying what it is set to. `find` is
   * what Find a setting also matches, so "blur" finds the glass page.
   */
  const groups: { title: string; rows: { id: PageId | 'signout'; label: string; value: string | null; find: string }[] }[] = [
    {
      title: 'Appearance',
      rows: [
        { id: 'theme', label: 'Theme', value: summary.look, find: 'colour color scheme palette light dark mode system dot matrix risograph split-flap plain' },
        { id: 'glass', label: 'Wallpaper and glass', value: summary.glass, find: 'wallpaper background photo blur see-through dim frost smoke dock sidebar lift' },
        { id: 'fonts', label: 'Fonts', value: summary.fonts, find: 'typeface lettering text title weight bold solway aleo kodchasan national park moonhitch' },
        { id: 'layouts', label: 'Layouts', value: summary.layouts, find: 'work slip ticket schedule week calendar style bubble hours ledger rail' },
        { id: 'motion', label: 'Motion and effects', value: summary.motion, find: 'animation transition slide quick translucency reduce' },
      ],
    },
    {
      title: 'Knott',
      rows: [
        { id: 'notifications', label: 'Notifications', value: summary.notifications, find: 'digest push badge test delivery log' },
        ...(feeds ? [{ id: 'calendar' as const, label: 'Calendars', value: null, find: 'feeds subscribe ics' }] : []),
        { id: 'arrange', label: 'Features', value: summary.features, find: 'modules today sections widgets capture checklist grades repeating' },
      ],
    },
    {
      title: 'Assistant',
      rows: [
        { id: 'abood', label: abood ? 'Abood and AI' : 'AI', value: abood ? 'On' : summary.keys, find: 'chatbot telegram imessage gmail memory model keys groq gemini' },
        { id: 'connected', label: 'Connected apps', value: null, find: 'claude share iphone' },
      ],
    },
    {
      title: 'Account',
      rows: [
        { id: 'data', label: 'Account', value: accountValue(activeTimezone()), find: 'time zone export delete' },
        { id: 'help', label: 'Help', value: null, find: 'how it works guide' },
        { id: 'signout', label: 'Sign out', value: null, find: 'log out' },
      ],
    },
  ];
  const q = find.trim().toLowerCase();
  const found = groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => !q || `${r.label} ${r.find}`.toLowerCase().includes(q)) }))
    .filter((g) => g.rows.length);
  const here = open?.parent ?? shownPage;

  const list = (
    <>
      <h1 className="page-title mb-5 px-4">Settings</h1>
      {/* Who is signed in, said once at the top rather than in a footnote. */}
      <div className="mat set-me mx-4">
        <span aria-hidden className="set-avatar">
          {(email[0] ?? '?').toUpperCase()}
        </span>
        <span className="min-w-0">
          <b>{email || 'Signed in'}</b>
          <span className="type-note text-text-low">{accountValue(activeTimezone())} time</span>
        </span>
      </div>
      <label className="set-find mx-4">
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input type="search" value={find} placeholder="Find a setting" aria-label="Find a setting" onChange={(e) => setFind(e.target.value)} />
      </label>
      <div className="flex flex-col gap-5 px-4">
        {found.map((g) => (
          <div key={g.title}>
            <h2 className="kicker mb-2 px-1">{g.title}</h2>
            <div className="mat settings-rows">
              {g.rows.map((r) => (
                <SettingsRow
                  key={r.id}
                  label={r.label}
                  value={r.value}
                  current={desk && r.id === here}
                  chevron={r.id !== 'signout'}
                  onOpen={() => (r.id === 'signout' ? void signOut() : go(r.id))}
                />
              ))}
            </div>
          </div>
        ))}
        {!found.length && <p className="px-1 type-note text-text-low">Nothing matches “{find.trim()}”.</p>}
      </div>
      {/* Which build this device is running: an installed app can keep an
          old version until it is reopened. */}
      <p className="type-note mt-6 mb-12 px-4 text-text-low">
        build {__BUILD_ID__} · {__BUILD_TIME__}
      </p>
    </>
  );

  // On a desk the Settings heading is still on screen beside it.
  const Title = desk ? 'h2' : 'h1';
  const pageView = open && (
    <>
      {(!desk || open.parent) && (
        <button type="button" className="settings-back" onClick={() => go(null)}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 6-6 6 6 6" />
          </svg>
          {open.parent ? pages[open.parent].title : 'Settings'}
        </button>
      )}
      <Title className="page-title mb-2 px-4">{open.title}</Title>
      {open.lede ? <p className="type-body mb-8 max-w-prose px-4 text-text-mid">{open.lede}</p> : <div className="mb-4" />}
      <div className="px-4">{open.body}</div>
    </>
  );

  return (
    <main className="page-frame">
      {desk ? (
        <div className="set-split">
          <nav className="set-nav" aria-label="Settings">
            {list}
          </nav>
          <div ref={stage} key={shownPage ?? 'root'} className="set-page">
            {pageView}
          </div>
        </div>
      ) : (
        <div ref={stage} key={page ?? 'root'}>
          {pageView ?? <nav aria-label="Settings">{list}</nav>}
        </div>
      )}
    </main>
  );
}

type PageId = 'help' | 'notifications' | 'timezone' | 'theme' | 'glass' | 'fonts' | 'layouts' | 'motion' | 'arrange' | 'calendar' | 'keys' | 'abood' | 'channels' | 'texts' | 'gmail' | 'memory' | 'connected' | 'data';
const PAGE_IDS: PageId[] = ['help', 'notifications', 'timezone', 'theme', 'glass', 'fonts', 'layouts', 'motion', 'arrange', 'calendar', 'keys', 'abood', 'channels', 'texts', 'gmail', 'memory', 'connected', 'data'];

// /settings/appearance was the one page all of these shared; old links land on Theme.
const pageFrom = (p: string | undefined): PageId | null =>
  p === 'appearance' ? 'theme' : PAGE_IDS.includes(p as PageId) ? (p as PageId) : null;


/**
 * One Settings row: what it is, what it is set to, and where it goes. The
 * value line is the point: most visits to Settings are to check something,
 * and a row that says its value answers that without opening anything.
 */
function SettingsRow({
  label,
  value,
  onOpen,
  chevron = true,
  current = false,
}: {
  label: string;
  /** A word or two. Null while loading, or when the page is its own answer. */
  value: string | null;
  onOpen: () => void;
  chevron?: boolean;
  /** The page open beside the list on a desk. */
  current?: boolean;
}) {
  return (
    <button type="button" className="settings-row" aria-current={current ? 'page' : undefined} onClick={onOpen}>
      <b>{label}</b>
      <span className="settings-row-value">{value}</span>
      {chevron && (
        <svg aria-hidden className="settings-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="m9 6 6 6-6 6" />
        </svg>
      )}
    </button>
  );
}

/**
 * The account's time zone.
 *
 * Every "today", every due label and the digest's send time are computed in
 * it. It was set once, from whichever device opened the app first, and no
 * screen could change it — so a student who moved for university kept the
 * old zone, and every deadline computed from it, for good.
 *
 * Saving reloads the app, because every date on screen and in the outbox's
 * optimistic layer was computed in the old zone; recomputing them one by one
 * is how one gets missed.
 */
function TimeZone({ userId }: { userId: string }) {
  const current = activeTimezone();
  const device = detectedTimezone();
  const [choice, setChoice] = useState(current);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const zones = (() => {
    try {
      const all = (Intl as typeof Intl & { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone');
      if (all?.length) return all.includes(current) ? all : [current, ...all];
    } catch {
      // Older engines: offer the two zones that matter rather than nothing.
    }
    return [...new Set([current, device])];
  })();

  async function save(zone: string) {
    setBusy(true);
    setMessage(null);
    const { error } = await saveTimezone(userId, zone);
    if (error) {
      setBusy(false);
      setMessage(`Not saved. ${error}`);
      return;
    }
    window.location.reload();
  }

  return (
    <>
      <OptionGroup title="Time zone">
        <OptionRow label={current.replace(/_/g, ' ')} note={`Days, deadlines and the morning digest use it (${zoneAbbrev()})`} />
        {device !== current && (
          <OptionRow label="This device" note={device.replace(/_/g, ' ')}>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void save(device)}>
              Use it
            </Button>
          </OptionRow>
        )}
        <OptionRow label={<label htmlFor="zone">Choose another</label>}>
          <div className="flex min-w-0 items-center gap-2">
            <select id="zone" value={choice} onChange={(e) => setChoice(e.target.value)} className="well w-auto min-w-0 max-w-[14rem] px-3 type-body">
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" disabled={busy || choice === current} onClick={() => void save(choice)}>
              {busy ? 'Saving' : 'Save'}
            </Button>
          </div>
        </OptionRow>
        {message && (
          <p role="alert" className="set-row type-note text-text-mid">
            {message}
          </p>
        )}
      </OptionGroup>
      <p className="-mt-4 mb-8 px-1 type-note text-text-low">
        Travelling does not change this on its own, so what is due stays put. Change it when you move.
      </p>
    </>
  );
}

/**
 * The subscribable calendar link.
 *
 * Deadlines belong where you already look. A planner you have to remember to
 * open is competing with the calendar app on your lock screen, and it loses.
 *
 * The warning is not boilerplate. This is the one URL in the app that works
 * without a login, because a calendar app cannot present one — so anyone the
 * link reaches can read your deadlines until it is rotated. Saying that
 * plainly, next to the button that reveals it, is the whole safeguard.
 */
function CalendarFeed({ bare = false }: { bare?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function reveal(rotate = false) {
    setBusy(true);
    setCopied(false);
    const next = await calendarFeedUrl(rotate);
    setUrl(next);
    setBusy(false);
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access is refused in some contexts; the field below is
      // selectable, so this is a missing convenience rather than a failure.
      setCopied(false);
    }
  }

  return (
    <section className="mb-8">
      {!bare && <SectionHead title="Calendar feed" />}
      <p className="type-note mb-3 max-w-prose px-4 text-text-low">
        Subscribe to this in any calendar app and your deadlines appear there. Titles and times
        only — never notes.
      </p>

      <div className="flex flex-col gap-3 px-4">
        {url === null ? (
          <div>
            <Button variant="quiet" disabled={busy} onClick={() => void reveal(false)}>
              {busy ? 'Getting the link' : 'Show the link'}
            </Button>
          </div>
        ) : (
          <>
            <input
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="well type-quote text-text-mid"
            />
            <p className="type-note text-t-approaching">
              Anyone with this link can read your deadlines. Replace it if it goes somewhere it
              should not.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="quiet" onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => void reveal(true)}>
                Replace the link
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Your own Gemini key.
 *
 * Without one, the syllabus reader, task breakdowns and Abood draw on a single
 * shared free tier, which means one heavy account can exhaust it for everyone
 * else. Your own
 * key decouples that completely: your usage is yours, your limits are yours,
 * and the daily question budget stops applying because you are not competing
 * with anybody.
 *
 * The field is write-only. The app never reads the key back — it only asks
 * whether one is set — so there is no path by which it reaches a screenshot,
 * a bug report or a log. Saying that plainly is the point: a key box with no
 * explanation is a thing people paste into and then worry about.
 */
function ApiKey({ userId }: { userId: string }) {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void hasOwnApiKey().then(setIsSet);
  }, []);

  async function save(next: string | null) {
    setBusy(true);
    setMessage(null);
    // Checked before it is stored: a Groq key saved here overrode the shared
    // Gemini key and broke the syllabus reader, the breakdowns and the briefing
    // with "API key not valid", with nothing on screen to say why.
    if (next?.trim().startsWith('gsk_')) {
      setMessage('That is a Groq key. Paste it under Abood’s model below; this field takes a Google Gemini key, which starts with AIza.');
      setBusy(false);
      return;
    }
    const { error } = await setOwnApiKey(userId, next);
    setBusy(false);

    if (error) {
      setMessage(`Not saved. ${error}`);
      return;
    }

    setDraft('');
    setIsSet(Boolean(next));
    setMessage(next ? 'Saved. This account now uses your key.' : 'Removed. Back to the shared key.');
  }

  if (isSet === null) return null;

  return (
    <section className="mb-8">
      <SectionHead title="Your own AI key" />
      <p className="type-note mb-3 max-w-prose px-4 text-text-low">
        The syllabus reader and Abood share one free allowance across everyone using this app. Add your
        own Gemini key and you get your own limits instead, with no daily cap on questions. It is
        stored for your account only, and the app never reads it back.
      </p>

      <div className="flex max-w-prose flex-col gap-3 px-4">
        {isSet ? (
          <>
            <p className="type-body text-text-mid">A key is set for this account.</p>
            <div>
              <Button variant="quiet" disabled={busy} onClick={() => void save(null)}>
                Remove it
              </Button>
            </div>
          </>
        ) : (
          <>
            <input
              type="password"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Paste your Gemini API key"
              autoComplete="off"
              spellCheck={false}
              className="well type-body text-text-hi placeholder:text-text-low"
            />
            <p className="type-note text-text-low">
              A free key comes from aistudio.google.com. Without one, the shared allowance is used.
            </p>
            <div>
              <Button
                variant="quiet"
                disabled={busy || !draft.trim()}
                onClick={() => void save(draft)}
              >
                {busy ? 'Saving' : 'Use my key'}
              </Button>
            </div>
          </>
        )}

        {message && <p className="type-note text-text-mid">{message}</p>}
      </div>
    </section>
  );
}

/**
 * Settings > Theme: light or dark, the material, the colour scheme.
 *
 * The mode heads the page: it is the one control most visits are for.
 */
function ThemePage({ userId }: { userId: string }) {
  const [choice, setChoice] = useState<ThemeChoice>(() => readTheme());
  const seg = useRef<HTMLDivElement>(null);

  // Keeps this control honest if the theme is changed from somewhere else in
  // the same session — the system listener in main.tsx, for one.
  useEffect(() => {
    applyTheme(choice);
  }, [choice]);

  return (
    <>
      <div className="mat set-card mb-8">
        <OptionRow label="Light or dark" note={choice === 'system' ? 'Follows this device' : null}>
          <div ref={seg}>
            <Segmented
              label="Light or dark"
              value={choice}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
              onChange={(v) =>
                // The mode sweeps in from the switch, as a theme does.
                sweepFrom(seg.current ?? document.body, () => {
                  setChoice(v);
                  writeTheme(v);
                })
              }
            />
          </div>
        </OptionRow>
      </div>
      <ThemePicker userId={userId} />
    </>
  );
}

const SLIP_OPTIONS: { value: SlipStyle; name: string; line: string }[] = [
  { value: 'list', name: 'List', line: 'Rows in one surface. The circle on the left finishes it' },
  { value: 'ticket', name: 'Ticket', line: 'The countdown in a stub; the ring punches it' },
  { value: 'glass', name: 'Glass', line: 'The countdown on the right, a ring to tick' },
];

/** A drawn slip style, in the text colour with the urgency ramp on its marks. */
function SlipGlyph({ style }: { style: SlipStyle }) {
  const marks = ['var(--t-critical)', 'var(--t-urgent)', 'var(--t-distant)'];
  return (
    <svg width="100%" height="100%" viewBox="0 0 120 72" aria-hidden>
      {style === 'list' && <rect x="8" y="6" width="104" height="60" rx="9" fill="currentColor" opacity="0.12" />}
      {marks.map((c, i) => {
        const y = 10 + i * 19;
        if (style === 'list')
          return (
            <g key={c}>
              <circle cx="22" cy={y + 7} r="5" fill="none" stroke={c} strokeWidth="2" />
              <rect x="34" y={y + 5} width={60 - i * 12} height="4" rx="2" fill="currentColor" opacity="0.6" />
            </g>
          );
        if (style === 'ticket')
          return (
            <g key={c}>
              <rect x="8" y={y} width="104" height="15" rx="4" fill="currentColor" opacity="0.14" />
              <rect x="16" y={y + 5.5} width={50 - i * 10} height="4" rx="2" fill="currentColor" opacity="0.6" />
              <path d={`M88 ${y + 1}v13`} stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" opacity="0.5" />
              <rect x="95" y={y + 4.5} width="10" height="6" rx="2" fill={c} />
            </g>
          );
        return (
          <g key={c}>
            <rect x="8" y={y} width="104" height="15" rx="7.5" fill="currentColor" opacity="0.08" stroke="currentColor" strokeOpacity="0.3" />
            <rect x="14" y={y + 3.5} width="3" height="8" rx="1.5" fill={c} />
            <rect x="24" y={y + 5.5} width={50 - i * 10} height="4" rx="2" fill="currentColor" opacity="0.6" />
            <circle cx="101" cy={y + 7.5} r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0.6" />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Settings > Layouts: how work and the week are drawn. The Schedule style was
 * only ever chosen on the Schedule screen; it is here too now, and both
 * write the same per-device setting.
 */
function LayoutsPage({ week, onWeek }: { week: CalendarStyle; onWeek: (s: CalendarStyle) => void }) {
  const look = useAppearance();
  return (
    <>
      <OptionGroup title="Work" bare>
        <PictureCards
          label="How work is drawn"
          value={look.slip}
          onChange={(v) => setAppearance({ slip: v })}
          options={SLIP_OPTIONS.map((o) => ({ ...o, art: <SlipGlyph style={o.value} /> }))}
        />
      </OptionGroup>
      <OptionGroup title="Schedule" bare>
        <PictureCards
          label="How the week is drawn"
          value={week}
          onChange={(v) => {
            writeCalendarStyle(v);
            onWeek(v);
          }}
          options={CALENDAR_STYLES.map((s) => ({ value: s.value, name: s.label, line: s.hint, art: <StyleGlyph style={s.value} /> }))}
        />
        <p className="mt-3 px-1 type-note text-text-low">
          Also on the Schedule screen, where it changes this same setting. Saved per device, so a laptop can keep Hours while a phone keeps
          List.
        </p>
      </OptionGroup>
    </>
  );
}

const TEXT_FONTS: readonly { value: TextFont; name: string; line: string }[] = [
  { value: 'knott', name: 'Knott', line: 'The logo’s hand for headings, buttons and names. The smallest text stays plain' },
  { value: 'knott-all', name: 'Knott everywhere', line: 'The same hand at every size' },
  { value: 'park', name: 'National Park', line: 'Plain and even, after park signs' },
  { value: 'solway', name: 'Solway', line: 'Wide and rounded, with feet' },
  { value: 'aleo', name: 'Aleo', line: 'Bookish, and easy to read' },
  { value: 'kodchasan', name: 'Kodchasan', line: 'Wide and open, with unusual capitals' },
];

/** Settings > Fonts. Each sample is set in the face it stands for. */
function FontsPage() {
  const look = useAppearance();
  const prefs = usePreferences();
  const own = prefs.look === 'dots' ? 'Dot matrix' : OWN_FACE.includes(prefs.skin) ? SKINS.find((k) => k.id === prefs.skin)?.name : null;
  return (
    <>
      {own && <p className="mb-6 px-1 type-note text-text-mid">{own} has a typeface of its own, so these show once you pick another theme or scheme.</p>}
      <OptionGroup title="Titles" bare>
        <PictureCards<TitleFont>
          label="Lettering for titles"
          value={look.titles}
          onChange={(v) => setAppearance({ titles: v })}
          options={[
            { value: 'heavy', name: 'Heavy', art: <span className="font-sample" data-face="heavy">Monday</span> },
            { value: 'light', name: 'Light', art: <span className="font-sample" data-face="light">Monday</span> },
            { value: 'moonhitch', name: 'Moonhitch', art: <span className="font-sample" data-face="moonhitch">Monday</span> },
          ]}
        />
      </OptionGroup>
      <OptionGroup title="Text" bare>
        <PictureCards
          label="Typeface for text"
          value={look.text}
          onChange={(v) => setAppearance({ text: v })}
          options={TEXT_FONTS.map((o) => ({
            ...o,
            art: (
              <span className="font-sample" data-face={o.value}>
                Lab report
                <small>due Friday at 5:00</small>
              </span>
            ),
          }))}
        />
      </OptionGroup>
      <p className="-mt-4 px-1 type-note text-text-low">Saved on this device.</p>
    </>
  );
}

const MOTION_NOTE: Record<MotionLevel, string> = {
  full: 'Every moment as designed: the falling punch, the stretching tab, the page that steps back',
  calm: 'Everything still animates, without the flourishes',
  none: 'Nothing moves. Every change lands at once',
};
const GLASS_NOTE: Record<GlassLevel, string> = {
  off: 'Solid bars and menus. Lightest on the battery',
  bars: 'The tab bar, menus and the dimming behind sheets are glass',
  surfaces: 'Every card is glass too. The heaviest on the graphics chip',
};

/** Settings > Motion and effects. Everything here is saved on this device. */
function MotionPage() {
  const look = useAppearance();
  return (
    <>
      <OptionGroup title="Motion">
        <OptionRow label="Amount" note={MOTION_NOTE[look.motion]}>
          <Segmented
            label="Motion"
            value={look.motion}
            options={[
              { value: 'full', label: 'Full' },
              { value: 'calm', label: 'Calm' },
              { value: 'none', label: 'None' },
            ]}
            onChange={(v) => setAppearance({ motion: v })}
          />
        </OptionRow>
        <OptionRow
          label="Changing screens"
          note={look.tabs === 'slide' ? 'The old screen slides away. Taps wait until it finishes' : 'The new screen fades in and the next tap lands at once'}
        >
          <Segmented
            label="Changing screens"
            value={look.tabs}
            options={[
              { value: 'quick', label: 'Quick' },
              { value: 'slide', label: 'Slide' },
            ]}
            onChange={(v: TabTransition) => setAppearance({ tabs: v })}
          />
        </OptionRow>
      </OptionGroup>
      <OptionGroup title="Glass effects">
        <OptionRow label="Translucency" note={GLASS_NOTE[look.glass]}>
          <Segmented
            label="Translucency"
            value={look.glass}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'bars', label: 'Bars' },
              { value: 'surfaces', label: 'Everywhere' },
            ]}
            onChange={(v) => setAppearance({ glass: v })}
          />
        </OptionRow>
        <SwitchRow
          label="Blur that comes into focus"
          note="Glass behind sheets and menus sharpens as they open. Best on a recent device"
          checked={look.animatedBlur}
          disabled={look.glass === 'off'}
          onChange={(on) => setAppearance({ animatedBlur: on })}
        />
      </OptionGroup>
      <p className="-mt-4 px-1 type-note text-text-low">Saved on this device.</p>
    </>
  );
}

/**
 * Leaving for good.
 *
 * Typed confirmation rather than a second button. "Delete" then "Delete for
 * good" is right for one assignment, where the cost of a mistake is one row
 * you can retype; it is not enough for a term of coursework and grades that no
 * export can bring back once it is gone. Typing the
 * word is a deliberate speed bump, and it is the only place in this app that
 * has one.
 *
 * The export buttons sit directly above this on purpose. The last thing
 * offered before leaving should be the copy you get to keep.
 */
function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmed = typed.trim().toLowerCase() === 'delete';

  async function run() {
    setBusy(true);
    setError(null);
    const result = await deleteAccount();
    setBusy(false);
    // On success the session ends and the app returns to sign-in on its own;
    // there is deliberately no success message, because there is no longer an
    // account for one to be shown to.
    if (result.error) setError(result.error);
  }

  return (
    <OptionGroup title="Leaving">
      {!open ? (
        <OptionRow
          label="Delete this account"
          note="Removes your account and everything in it: coursework, calendars, checklist, settings. This cannot be undone, and no export is possible afterwards"
        >
          <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>
            Delete account
          </Button>
        </OptionRow>
      ) : (
        <div className="p-4">
          <p className="type-body mb-3 text-text-mid">
            Type <span className="tag type-caption">delete</span> to confirm.
          </p>
          <Field label="Confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          {error && (
            <p role="alert" className="mt-3 type-note text-t-critical">
              {error} Your account was not deleted.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="quiet" disabled={!confirmed || busy} onClick={() => void run()}>
              {busy ? 'Deleting' : 'Delete everything'}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setOpen(false);
                setTyped('');
                setError(null);
              }}
            >
              Keep my account
            </Button>
          </div>
        </div>
      )}
    </OptionGroup>
  );
}

/**
 * A Groq key for the chatbot.
 *
 * Deliberately its own section rather than a second field inside the Gemini
 * one, because they do different jobs and saying so prevents the obvious wrong
 * assumption. Groq's chat models take no documents, so the syllabus reader
 * stays on Gemini no matter what is set here — and a single "AI key" field
 * would imply otherwise and quietly break PDF import.
 *
 * Write-only, like the other. The app asks whether a key is set and never
 * reads one back.
 */
function GroqKey({ userId }: { userId: string }) {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void hasOwnGroqKey().then(setIsSet);
  }, []);

  async function save(next: string | null) {
    setBusy(true);
    setMessage(null);
    if (next?.trim().startsWith('AIza')) {
      setMessage('That is a Google Gemini key. Paste it under Your own AI key above; this field takes a Groq key, which starts with gsk_.');
      setBusy(false);
      return;
    }
    const { error } = await setOwnGroqKey(userId, next);
    setBusy(false);
    if (error) {
      setMessage(error);
      return;
    }
    setDraft('');
    setIsSet(Boolean(next));
    setMessage(next ? 'Saved. Abood will use it from the next question.' : 'Removed.');
  }

  return (
    <section className="mb-8">
      <SectionHead title="Abood’s model" />
      <Card className="p-4">
        <p className="type-body mb-3 text-text-mid">
          A Groq key runs the chatbot on your own account, so the shared daily
          question limit stops applying to you. Free keys are available at
          console.groq.com.
        </p>
        <p className="type-note mb-4 text-text-low">
          Syllabus PDFs keep using Gemini either way — Groq&rsquo;s chat models
          don&rsquo;t accept documents.
        </p>

        <Field
          label={isSet ? 'Replace the key' : 'Groq API key'}
          type="password"
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={isSet ? 'A key is set' : 'gsk_…'}
          hint="Stored write-only. The app never shows it back."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            variant="secondary"
            disabled={!draft.trim() || busy}
            onClick={() => void save(draft)}
          >
            {busy ? 'Saving' : 'Save'}
          </Button>
          {isSet && (
            <Button variant="quiet" disabled={busy} onClick={() => void save(null)}>
              Remove
            </Button>
          )}
        </div>

        {message && <p className="mt-3 type-note text-text-mid">{message}</p>}
      </Card>
    </section>
  );
}

/**
 * Abood by text message.
 *
 * The morning digest already arrives on Telegram; this makes the same chat a
 * conversation. Linking is a one-time code carried in the bot's start link,
 * so the account that tapped Connect is the only one a chat can join.
 */
function TextAbood({ userId }: { userId: string }) {
  const [linked, setLinked] = useState<boolean | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void telegramLinked().then(setLinked);
  }, []);

  async function connect() {
    setBusy(true);
    setMessage(null);
    const r = await telegramLink(userId);
    setBusy(false);
    if ('error' in r) setMessage(r.error);
    else setUrl(r.url);
  }

  return (
    <section className="mb-8">
      <SectionHead title="Text Abood" />
      <Card className="p-4">
        <p className="type-body mb-3 text-text-mid">
          Ask about your week from Telegram, the same way you would here. It is
          the same conversation and the same memory. A change Abood makes is
          saved at once and listed under Connected apps, where it can be undone;
          a delete waits for your yes.
        </p>
        <p className="type-note mb-4 text-text-low">
          {linked === null
            ? 'Checking.'
            : linked
              ? 'Your Telegram is connected. Message the bot any time; send /help for commands.'
              : 'Not connected yet.'}
        </p>

        {url ? (
          <div className="flex flex-wrap items-center gap-3">
            <a href={url} target="_blank" rel="noreferrer noopener" className="btn btn-primary px-5 type-label">
              Open Telegram
            </a>
            <span className="type-note text-text-low">Then tap Start. The link works once, for fifteen minutes.</span>
          </div>
        ) : (
          <Button variant="secondary" disabled={busy} onClick={() => void connect()}>
            {busy ? 'Making a link' : linked ? 'Connect a different chat' : 'Connect Telegram'}
          </Button>
        )}

        {message && <p className="mt-3 type-note text-text-mid">{message}</p>}
      </Card>
    </section>
  );
}

/**
 * What Abood has picked up about you.
 *
 * Facts are learned from what you say to it and announced when they are
 * learned; this is where they can be read in full and taken back. A memory
 * that could not be inspected or corrected would be the app keeping notes on
 * you, which is not the same thing as remembering.
 */
/**
 * Read-only Gmail for Abood, so "check my email for the confirmation" works.
 * Connecting leaves the app for Google's consent screen and comes back here
 * with the code in the fragment, which this page hands to the server from the
 * signed-in session (or ?gmail=<result> when Google refused); either is read
 * once and taken off the address.
 */
const GMAIL_RESULT: Record<string, string> = {
  connected: 'Gmail connected. Abood can search it now.',
  declined: 'Gmail was not connected: Google did not grant read access.',
  expired: 'That took too long. Connect again.',
  failed: 'Google did not finish connecting. Try again.',
};

function GmailAccess() {
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const s = await gmailStatus();
    if (typeof s === 'string') setProblem(s);
    else setStatus(s);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('gmail');
    const returned = readGmailReturn(window.location.hash);
    if (result || returned) {
      if (result === 'connected') announce(GMAIL_RESULT.connected);
      else if (result) setProblem(GMAIL_RESULT[result] ?? GMAIL_RESULT.failed);
      params.delete('gmail');
      const rest = params.toString();
      // The code and state leave the address before anything else happens.
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
    }
    if (!returned) {
      void load();
      return;
    }
    // Google came back to this signed-in session: finish here, so the inbox
    // joins this account only if this account started the consent.
    setBusy(true);
    void finishGmail(returned.code, returned.state).then(async (reason) => {
      setBusy(false);
      if (reason) setProblem(reason);
      else announce(GMAIL_RESULT.connected);
      await load();
    });
  }, [load]);

  async function connect() {
    setBusy(true);
    const reason = await connectGmail();
    if (reason) {
      setProblem(reason);
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    const reason = await disconnectGmail();
    setBusy(false);
    if (reason) setProblem(reason);
    else announce('Gmail disconnected');
    await load();
  }

  if (status && !status.configured && !status.connected) return null;
  return (
    <section className="mb-8">
      <SectionHead title="Gmail" />
      <Card className="flex flex-col gap-3 p-4">
        <p className="type-body text-text-mid">
          Lets Abood search your email when you ask, for a booking, a confirmation or a time someone sent. Read only: he cannot send, delete or change anything.
        </p>
        {status === null ? (
          <p className="type-note text-text-low">Loading</p>
        ) : status.connected ? (
          <div className="flex items-center gap-3">
            <span className="type-label min-w-0 flex-1 break-all text-text-hi">{status.email ?? 'Connected'}</span>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => void disconnect()}>
              Disconnect
            </Button>
          </div>
        ) : (
          <div>
            <Button size="sm" disabled={busy} onClick={() => void connect()}>
              Connect Gmail
            </Button>
          </div>
        )}
        {problem && (
          <p role="alert" className="type-note text-text-hi">
            {problem}
          </p>
        )}
      </Card>
    </section>
  );
}

function AboodMemory({ userId }: { userId: string }) {
  const [facts, setFacts] = useState<MemoryFact[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Whether sensitive things are kept (0059). Null until read: the switch is
  // not drawn in a position it has not checked.
  const [keep, setKeep] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void loadKeepSensitive().then(setKeep);
  }, []);
  const held = (facts ?? []).filter((f) => isSensitive(f.fact));

  async function changeKeep(on: boolean) {
    setKeep(on);
    setNote(null);
    const ok = await saveKeepSensitive(userId, on);
    if (!ok) {
      setKeep(!on);
      setNote('Couldn’t save that. Try again.');
      return;
    }
    // Switching it off does not decide for you what happens to what is
    // already held: it asks, once.
    setAsking(!on && held.length > 0);
  }

  async function forgetHeld() {
    setAsking(false);
    const done = await Promise.all(held.map((f) => forgetFact(f.id)));
    setNote(done.every(Boolean) ? null : 'Some could not be forgotten. Try again.');
    reload();
  }

  const reload = useCallback(() => {
    void loadMemory().then((r) => {
      setFacts(r.facts);
      setFailed(r.failed);
    });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return (
    <section className="mb-8">
      {keep !== null && (
        <Card className="mb-6 p-4">
          <label className="flex min-h-[var(--tap)] items-center justify-between gap-4">
            <span className="type-label text-text-hi">Remember sensitive things</span>
            <input type="checkbox" className="settings-switch" checked={keep} onChange={(e) => void changeKeep(e.target.checked)} />
          </label>
          <p className="type-note text-text-low">
            Health, money, relationships and the like. Off, Abood still listens and answers; it keeps none of it
            afterwards.
          </p>
          {asking && (
            <div className="enter-fade mt-3 flex flex-wrap items-center gap-2" role="status">
              <span className="type-note min-w-0 flex-1 text-text-mid">
                Abood already holds {held.length} sensitive {held.length === 1 ? 'thing' : 'things'}.
              </span>
              <Button variant="secondary" size="sm" onClick={() => void forgetHeld()}>
                Forget {held.length === 1 ? 'it' : 'them'}
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setAsking(false)}>
                Keep
              </Button>
            </div>
          )}
          {note && <p role="alert" className="type-note mt-2 text-t-overdue">{note}</p>}
        </Card>
      )}
      <SectionHead title="What Abood remembers" count={facts?.length || null} />
      {failed ? (
        <p className="px-4 type-note text-text-mid">Couldn&rsquo;t load this. Nothing has been lost.</p>
      ) : facts === null ? null : facts.length === 0 ? (
        <EmptyState>
          Nothing yet. Abood picks up routines and preferences as you talk, and tells you when it does.
        </EmptyState>
      ) : (
        <Card>
          {facts.map((f) => (
            <div key={f.id} className="mat-row flex items-center justify-between gap-3 px-4 py-2.5">
              <span className="min-w-0">
                <span className="type-body block text-text-hi">{f.fact}</span>
                {isSensitive(f.fact) && <span className="type-caption text-text-low">Sensitive</span>}
              </span>
              <Button
                variant="quiet"
                size="sm"
                aria-label={`Forget: ${f.fact}`}
                onClick={() => void forgetFact(f.id).then(reload)}
              >
                Forget
              </Button>
            </div>
          ))}
        </Card>
      )}
    </section>
  );
}

/**
 * Abood by iMessage, through a Mac this account runs.
 *
 * Each account has its own bridge now. It used to be one global row every
 * account could read, so a new account saw the owner's Apple ID address and a
 * Connect button that would have linked their phone to the owner's Mac.
 *
 * Says plainly whether the Mac is up, because a bridge that is off looks
 * exactly like an Abood that is ignoring you.
 */
function IMessageAbood({ userId }: { userId: string }) {
  const [status, setStatus] = useState<BridgeStatus | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(() => void bridgeStatus().then(setStatus), []);
  useEffect(() => {
    reload();
  }, [reload]);

  async function connect() {
    if (!status?.address) return;
    setMessage(null);
    const r = await imessageLink(userId, status.address);
    if ('error' in r) setMessage(r.error);
    else setUrl(r.url);
  }

  async function makeKey() {
    setMessage(null);
    setReplacing(false);
    const r = await issueBridgeKey();
    if ('error' in r) setMessage(r.error);
    else {
      setKey(r.key);
      reload();
    }
  }

  const command = key ? `bridge/imessage/install.sh <apple-id-abood-answers-on> ${key}` : '';

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="mb-8">
      <SectionHead title="iMessage" />
      <Card className="p-4">
        <p className="type-body mb-3 text-text-mid">
          The same Abood in Messages, answered by a Mac you run with the planner&rsquo;s bridge on it.
        </p>
        <p className="type-note mb-4 text-text-low">
          {status === undefined
            ? 'Checking.'
            : status === null
              ? 'Couldn’t check the bridge.'
              : !status.exists
                ? 'No bridge yet. Make a key, then run the installer on the Mac that should answer.'
                : !status.lastSeen
                  ? 'Your bridge has a key, but no Mac has checked in with it yet.'
                  : status.online
                    ? `Your bridge is up${status.address ? `, answering on ${status.address}` : ''}.`
                    : 'Your bridge Mac is offline or asleep, so messages wait until it is back.'}
        </p>

        {key && (
          <div className="mb-4 flex flex-col gap-2">
            <span className="kicker">Run this on the bridge Mac</span>
            <input
              readOnly
              value={command}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Installer command"
              className="well type-quote text-text-mid"
            />
            <p className="type-note text-t-approaching">
              This key is shown once. Anyone with it can answer as your Abood, so keep it on that Mac.
            </p>
            <div>
              <Button variant="quiet" size="sm" onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        {status && status.handles.length > 0 && (
          <div className="mb-4 flex flex-col gap-2">
            <span className="kicker">Linked</span>
            {status.handles.map((h) => (
              <div key={h} className="flex items-center justify-between gap-3">
                <span className="type-body text-text-hi">{h}</span>
                <Button variant="quiet" size="sm" onClick={() => void unlinkHandle(h).then(reload)}>
                  Unlink
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {status?.address &&
            (url ? (
              <>
                <a href={url} className="btn btn-primary px-5 type-label">
                  Open Messages
                </a>
                <span className="type-note text-text-low">Send the message it writes for you, from the phone you want linked.</span>
              </>
            ) : (
              <Button variant="secondary" onClick={() => void connect()}>
                Connect this phone
              </Button>
            ))}

          {status && !status.exists && !key && (
            <Button variant="secondary" onClick={() => void makeKey()}>
              Make a bridge key
            </Button>
          )}

          {status?.exists && !key &&
            (replacing ? (
              <>
                <Button variant="secondary" size="sm" onClick={() => void makeKey()}>
                  Replace it
                </Button>
                <Button variant="quiet" size="sm" onClick={() => setReplacing(false)}>
                  Keep the current key
                </Button>
                <span className="type-note text-text-low">The Mac using the old key stops answering until it is reinstalled.</span>
              </>
            ) : (
              <Button variant="quiet" size="sm" onClick={() => setReplacing(true)}>
                New bridge key
              </Button>
            ))}
        </div>

        {message && <p className="mt-3 type-note text-text-mid">{message}</p>}
      </Card>
    </section>
  );
}

const hourLabel = (h: number) => (h === 0 || h === 24 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h}am` : `${h - 12}pm`);

/**
 * When Abood texts first. "When I've gone quiet" is one check-in per silence;
 * a rhythm is every N hours inside a window, and stops after two in a row go
 * unanswered so it never texts into a void.
 */
function AboodTextsFirst({ userId }: { userId: string }) {
  const [s, setS] = useState<CheckinSettings | null | undefined>(undefined);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void loadCheckins().then(setS);
  }, []);

  async function change(next: CheckinSettings) {
    setS(next);
    setNote(null);
    const ok = await saveCheckins(userId, next);
    setNote(ok ? 'Saved.' : 'Couldn’t save that. Try again.');
  }

  if (s === undefined) return null;

  return (
    <section className="mb-8">
      <SectionHead title="Abood texts first" />
      <Card className="p-4">
        {s === null ? (
          <p className="type-note text-text-mid">Couldn&rsquo;t load this setting.</p>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="type-body text-text-mid">
              Abood checks in by iMessage or Telegram, about something real — never to guilt you.
            </p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="When Abood texts first">
              <Chip selected={!s.on} onClick={() => void change({ ...s, on: false })}>Off</Chip>
              <Chip selected={s.on && s.every === null} onClick={() => void change({ ...s, on: true, every: null })}>
                When I&rsquo;ve gone quiet
              </Chip>
              {[2, 3, 4, 6].map((h) => (
                <Chip key={h} selected={s.on && s.every === h} onClick={() => void change({ ...s, on: true, every: h })}>
                  Every {h} hours
                </Chip>
              ))}
            </div>
            {s.on && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="kicker" htmlFor="checkin-from">Between</label>
                <select
                  id="checkin-from"
                  className="well w-auto px-3 type-body"
                  value={s.from}
                  onChange={(e) => void change({ ...s, from: Number(e.target.value) })}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>{hourLabel(h)}</option>
                  ))}
                </select>
                <label className="kicker" htmlFor="checkin-until">and</label>
                <select
                  id="checkin-until"
                  className="well w-auto px-3 type-body"
                  value={s.until}
                  onChange={(e) => void change({ ...s, until: Number(e.target.value) })}
                >
                  {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                    <option key={h} value={h}>{hourLabel(h)}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex flex-col gap-2 border-t border-ink-600 pt-4">
              <p className="type-label text-text-hi">Morning text</p>
              <p className="type-note text-text-mid">What today holds, sent once a day at about a quarter past the hour you pick.</p>
              <div className="flex flex-wrap items-center gap-2">
                <Chip selected={s.morning === null} onClick={() => void change({ ...s, morning: null })}>Off</Chip>
                <Chip selected={s.morning !== null} onClick={() => s.morning === null && void change({ ...s, morning: 7 })}>On</Chip>
                {s.morning !== null && (
                  <>
                    <label className="sr-only" htmlFor="morning-hour">Morning text hour</label>
                    <select
                      id="morning-hour"
                      className="well w-auto px-3 type-body"
                      value={s.morning}
                      onChange={(e) => void change({ ...s, morning: Number(e.target.value) })}
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>{hourLabel(h)}</option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            </div>
            {note && <p className="type-note text-text-mid">{note}</p>}
          </div>
        )}
      </Card>
    </section>
  );
}

/**
 * Sharing into the inbox from any app on an iPhone, through an Apple Shortcut
 * (functions/share). The key is shown once, when made; only its hash is kept,
 * so a lost key is replaced, never shown again.
 */
function ShareFromPhone({ userId }: { userId: string }) {
  const address = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/share`;
  const [on, setOn] = useState<boolean | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void supabase
      .from('app_settings')
      .select('share_token_hash')
      .maybeSingle()
      .then(({ data, error }) => setOn(error ? null : Boolean(data?.share_token_hash)));
  }, []);

  async function issue() {
    setBusy(true);
    setNote(null);
    const { data, error } = await supabase.rpc('issue_share_token');
    setBusy(false);
    if (error || typeof data !== 'string') return setNote('Couldn’t make a key. Check the connection and try again.');
    setKey(data);
    setOn(true);
  }

  async function turnOff() {
    setBusy(true);
    const { error } = await supabase.from('app_settings').update({ share_token_hash: null }).eq('user_id', userId);
    setBusy(false);
    if (error) return setNote('That did not save. Try again.');
    setKey(null);
    setOn(false);
    announce('Sharing from your phone is off');
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${what} copied.`);
    } catch {
      setNote('Couldn’t copy. Select the text and copy it instead.');
    }
  }

  return (
    <section className="mb-8">
      <SectionHead title="Share from your iPhone" />
      <Card className="flex flex-col gap-3 p-4">
        <p className="type-body text-text-mid">
          Send text or a link from any app’s Share button straight to your inbox, through a Shortcut.
        </p>
        {key ? (
          <>
            <p className="type-note text-text-mid">Shown once. Set the Shortcut up now; a lost key is replaced, not shown again.</p>
            <ol className="type-note flex list-decimal flex-col gap-1 pl-5 text-text-hi">
              <li>In Shortcuts, make a new Shortcut and turn on Show in Share Sheet.</li>
              <li>Add Get Contents of URL with the address below, Method POST.</li>
              <li>Add a header: Authorization, with the value below.</li>
              <li>Request Body JSON, with a Text field named text set to Shortcut Input.</li>
            </ol>
            <input readOnly className="well px-3 type-quote" value={address} aria-label="Shortcut address" onFocus={(e) => e.currentTarget.select()} />
            <input readOnly className="well px-3 type-quote" value={`Bearer ${key}`} aria-label="Authorization header value" onFocus={(e) => e.currentTarget.select()} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void copy(address, 'Address')}>Copy address</Button>
              <Button onClick={() => void copy(`Bearer ${key}`, 'Key')}>Copy key</Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant={on ? 'quiet' : 'primary'} disabled={busy || on === null} onClick={() => void issue()}>
              {on ? 'Replace the key' : 'Make a share key'}
            </Button>
            {on && (
              <Button variant="quiet" disabled={busy} onClick={() => void turnOff()}>
                Turn off
              </Button>
            )}
          </div>
        )}
        {on === null && !key && <p className="type-note text-text-mid">Couldn’t check whether sharing is set up.</p>}
        {note && <p role="status" className="type-note text-text-mid">{note}</p>}
      </Card>
    </section>
  );
}

/**
 * AI apps signed in to the planner (functions/mcp), and what they changed.
 *
 * Their changes save at once, approved on the understanding that each one
 * can be taken back here; so every change is listed with Undo, newest first,
 * and an undone one stays in the list, marked, rather than vanishing.
 */
function ConnectedApps({ userId }: { userId: string }) {
  const address = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/mcp`;
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [changes, setChanges] = useState<ConnectorChange[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [share, setShare] = useState<boolean | null>(null);

  useEffect(() => {
    void loadShareAbood().then(setShare);
  }, []);

  async function toggleShare(on: boolean) {
    setShare(on);
    if (await saveShareAbood(userId, on)) announce(on ? 'Connected apps can use Abood' : 'Abood is private to the planner again');
    else {
      setShare(!on);
      setProblem('That did not save. Check the connection and try again.');
    }
  }

  const load = useCallback(async () => {
    const [a, c] = await Promise.all([loadConnectedApps(), loadConnectorChanges()]);
    setApps(a.apps);
    setChanges(c.changes);
    setProblem(a.error || c.error ? `Could not load everything: ${a.error ?? c.error}. Reopen this page to try again.` : null);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const nameOf = (clientId: string | null) =>
    clientId === 'abood' ? 'Abood' : (apps?.find((a) => a.clientId === clientId)?.name ?? 'A disconnected app');

  async function disconnect(app: ConnectedApp) {
    const error = await disconnectApp(app.clientId);
    if (error) setProblem(`${app.name} is still connected: ${error}`);
    else announce(`${app.name} disconnected`);
    await load();
  }

  async function undo(change: ConnectorChange) {
    await undoChange(change);
    announce(`Undone: ${change.summary}`);
    setChanges((all) => all?.map((c) => (c.id === change.id ? { ...c, undone_at: new Date().toISOString() } : c)) ?? null);
  }

  return (
    <>
      <section className="mb-8">
        <SectionHead title="Connect an app" />
        <Card className="flex flex-col gap-3 p-4">
          <p className="type-body text-text-mid">
            In Claude, open Settings, then Connectors, choose Add custom connector and paste this address. You sign in here to allow it.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="tag type-quote min-w-0 break-all">{address}</code>
            <Button
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(address);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                } catch {
                  setProblem('Copying was blocked by the browser. Select the address and copy it by hand.');
                }
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Card>
      </section>

      <section className="mb-8">
        <SectionHead title="Abood" />
        <Card className="p-4">
          <label className="flex min-h-[var(--tap)] items-center justify-between gap-4">
            <span className="type-label text-text-hi">Share Abood with connected apps</span>
            <input
              type="checkbox"
              className="settings-switch"
              checked={share ?? false}
              disabled={share === null}
              onChange={(e) => void toggleShare(e.target.checked)}
            />
          </label>
          <p className="type-note text-text-low">
            Lets an app like Claude read what Abood remembers and your recent texts with him, add to his memory, and text you as him. Off, they see only the planner.
          </p>
        </Card>
      </section>

      {problem && (
        <p role="alert" className="type-note mb-6 px-4 text-text-hi">
          {problem}
        </p>
      )}

      <section className="mb-8">
        <SectionHead title="Connected" />
        <Card>
          {apps === null ? (
            <p className="type-note p-4 text-text-mid">Loading</p>
          ) : apps.length === 0 ? (
            <p className="type-note p-4 text-text-mid">No apps are connected.</p>
          ) : (
            apps.map((app) => (
              <div key={app.clientId} className="flex items-center gap-3 border-b border-ink-600 px-4 py-3 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <div className="type-label text-text-hi">{app.name}</div>
                  <div className="type-note text-text-low">Allowed {formatDay(localDayKey(new Date(app.grantedAt)))}</div>
                </div>
                <Button size="sm" variant="quiet" onClick={() => void disconnect(app)}>
                  Disconnect
                </Button>
              </div>
            ))
          )}
        </Card>
      </section>

      <section className="mb-12">
        <SectionHead title="What they changed" />
        <Card>
          {changes === null ? (
            <p className="type-note p-4 text-text-mid">Loading</p>
          ) : changes.length === 0 ? (
            <p className="type-note p-4 text-text-mid">Nothing yet. Changes an app makes appear here, each with Undo.</p>
          ) : (
            changes.map((c) => (
              <div key={c.id} className="flex items-center gap-3 border-b border-ink-600 px-4 py-3 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <div className={`type-body ${c.undone_at ? 'text-text-low line-through' : 'text-text-hi'}`}>{c.summary}</div>
                  <div className="type-note text-text-low">
                    {nameOf(c.client_id)} · {formatDay(localDayKey(new Date(c.created_at)))} {formatTime(new Date(c.created_at))}
                    {c.undone_at ? ' · Undone' : ''}
                  </div>
                </div>
                {!c.undone_at && (
                  <Button size="sm" variant="quiet" onClick={() => void undo(c)}>
                    Undo
                  </Button>
                )}
              </div>
            ))
          )}
        </Card>
      </section>
    </>
  );
}
