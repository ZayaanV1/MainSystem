import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { LOOKS, SKINS, applyLook, applySkin, type Look, type Skin } from '../lib/theme';
import { saveLook, saveSkin, usePreferences } from '../lib/preferences';
import { sweepFrom } from '../lib/transition';
import { Button } from './Button';
import { Segmented } from './Segmented';
import { OptionGroup, OptionRow, PictureCards, SwitchRow } from './SettingsCard';
import { clearBackdrop, loadBackdrop, setBackdrop } from '../lib/backdrop';
import { GLASS_PRESETS, setAppearance, useAppearance, type VisionWallpaper } from '../lib/appearance';
import { useMediaQuery } from '../lib/useMediaQuery';

/**
 * Choosing a theme, a colour scheme and a wallpaper.
 *
 * Three separate choices since 2 Nov 2026. The theme is the material (Glass,
 * Dot matrix or Plain), the colour scheme is the palette and type, and any
 * theme takes any scheme. The wallpaper is what sits behind the glass.
 *
 * Each card holds a real miniature of Today drawn in that combination (the
 * scoped .skin-<name>.look-<name>.mode-<mode> blocks), not a row of swatches:
 * a scheme is its type as much as its colours, and a theme its material.
 *
 * A tap previews across the whole app at once, sweeping out from the card.
 * Keep it saves to the account; leaving without keeping puts the saved
 * choice back, so trying one on is never a commitment.
 */
export function ThemePicker({ userId }: { userId: string }) {
  const prefs = usePreferences();
  const [preview, setPreview] = useState<{ skin: Skin; look: Look } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const saved = useRef({ skin: prefs.skin, look: prefs.look });
  saved.current = { skin: prefs.skin, look: prefs.look };
  const mode = useResolvedMode();

  // Leaving Settings while previewing: the saved choice comes back.
  useEffect(
    () => () => {
      applySkin(saved.current.skin);
      applyLook(saved.current.look);
    },
    [],
  );

  const shown = preview ?? { skin: prefs.skin, look: prefs.look };

  function choose(next: { skin: Skin; look: Look }, from: Element) {
    if (next.skin === shown.skin && next.look === shown.look) return;
    setProblem(null);
    sweepFrom(from, () => {
      applySkin(next.skin);
      applyLook(next.look);
      setPreview(next.skin === prefs.skin && next.look === prefs.look ? null : next);
    });
  }

  async function keep() {
    if (!preview) return;
    const next = preview;
    setPreview(null);
    const results = await Promise.all([
      next.skin !== prefs.skin ? saveSkin(userId, next.skin) : null,
      next.look !== prefs.look ? saveLook(userId, next.look) : null,
    ]);
    const error = results.find((r) => r?.error)?.error;
    if (error) setProblem(error);
  }

  const previewName = preview
    ? [
        preview.look !== prefs.look ? LOOKS.find((l) => l.id === preview.look)?.name : null,
        preview.skin !== prefs.skin ? SKINS.find((s) => s.id === preview.skin)?.name : null,
      ]
        .filter(Boolean)
        .join(' in ')
    : '';

  return (
    <div className="flex flex-col gap-3">
      <p className="kicker">Theme</p>
      <div className="theme-cards" role="radiogroup" aria-label="Theme">
        {LOOKS.map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={shown.look === l.id}
            data-saved={prefs.look === l.id || undefined}
            className="theme-card"
            onClick={(e) => choose({ skin: shown.skin, look: l.id }, e.currentTarget)}
          >
            <span aria-hidden className={`theme-mini skin-${shown.skin} look-${l.id} mode-${mode}`}>
              <MiniToday />
            </span>
            <span className="theme-card-name">{l.name}</span>
            <span className="type-note text-text-low">{l.line}</span>
          </button>
        ))}
      </div>

      {/* A paint-chip fan deck rather than a grid of bordered tiles (19 Dec
          2026). Each strip IS its scheme: it carries the scheme's own class,
          so its accent, second accent, ground and display face come from
          tokens.css, and the name is printed in that face. A tap still
          previews the whole app (11 Dec 2026). */}
      <p className="kicker mt-4">Colour scheme</p>
      <div className="scheme-fan" role="radiogroup" aria-label="Colour scheme">
        {SKINS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={shown.skin === s.id}
            aria-label={s.name}
            data-saved={prefs.skin === s.id || undefined}
            className={`scheme-strip skin-${s.id} mode-${mode}`}
            onClick={(e) => choose({ skin: s.id, look: shown.look }, e.currentTarget)}
          >
            <i />
            <i />
            <i />
            <em aria-hidden>{s.name}</em>
          </button>
        ))}
      </div>
      {(() => {
        const s = SKINS.find((k) => k.id === shown.skin);
        return s && (
          <p className="type-note text-text-low">
            <b className="text-text-mid">{s.name}.</b> {s.line}. {s.reference}.
          </p>
        );
      })()}

      {preview && (
        <div className="theme-preview-bar enter-fade" role="status">
          <span className="min-w-0 flex-1 type-note text-text-mid">
            Previewing <b className="text-text-hi">{previewName}</b> everywhere
          </span>
          <Button variant="primary" size="sm" onClick={() => void keep()}>
            Keep it
          </Button>
          <Button
            variant="quiet"
            size="sm"
            onClick={(e) => {
              const from = e.currentTarget;
              sweepFrom(from, () => {
                applySkin(prefs.skin);
                applyLook(prefs.look);
                setPreview(null);
              });
            }}
          >
            Back
          </Button>
        </div>
      )}
      {problem && <p className="type-note text-t-overdue">{problem}</p>}
      <p className="type-note text-text-low">The theme and colour scheme follow your account, so your phone and laptop match.</p>

      {shown.look === 'riso' && <RisoSettings />}
    </div>
  );
}

/**
 * The wallpaper behind the glass: one of the bundled four or the account's
 * own photo, which follows the account and wins over them. Only Glass draws
 * one, so under the other themes the page says so and keeps every choice.
 */
const WALLPAPERS: { id: VisionWallpaper; name: string; line: string; thumb: string }[] = [
  { id: 'ridges', name: 'Dusk ridges', line: 'Misty hills under a low rose glow', thumb: '/backdrops/ridges-sm.webp' },
  { id: 'satin', name: 'Velvet satin', line: 'Draped maroon and phthalo green', thumb: '/backdrops/satin-sm.webp' },
  { id: 'bloom', name: 'Phthalo bloom', line: 'Soft fields, the quietest behind text', thumb: '/backdrops/bloom-sm.webp' },
  { id: 'room', name: 'The room', line: 'The daytime living room photo', thumb: '/backdrops/vision-sm.webp' },
];

/** Settings > Wallpaper and glass: what sits behind the panels, and how much of it shows through. */
export function WallpaperAndGlass({ userId }: { userId: string }) {
  const prefs = usePreferences();
  const [path, setPath] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const look = useAppearance();
  // The dock and the hover lift exist only on a wide screen with a mouse;
  // on a phone they were two controls that did nothing.
  const desk = useMediaQuery('(min-width: 64rem)');
  const mouse = useMediaQuery('(hover: hover) and (pointer: fine)');
  const glass = prefs.look === 'glass';

  useEffect(() => {
    void loadBackdrop().then(setPath);
  }, []);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    const r = await setBackdrop(userId, file, path ?? null);
    setBusy(false);
    if (r.error) setProblem(r.error);
    else setPath(r.path);
  }

  async function reset() {
    setBusy(true);
    setProblem(null);
    const r = await clearBackdrop(userId, path ?? null);
    setBusy(false);
    if (r.error) setProblem(r.error);
    else setPath(null);
  }

  async function switchToGlass(from: Element) {
    sweepFrom(from, () => applyLook('glass'));
    const r = await saveLook(userId, 'glass');
    if (r.error) setProblem(r.error);
  }

  const photoOn = look.visionBackground === 'photo';

  return (
    <>
      {!glass && (
        <div className="mat set-callout mb-6">
          <p className="type-body text-text-mid">These show under the Glass theme. Your choices are kept for when you switch back.</p>
          <Button variant="primary" size="sm" onClick={(e) => void switchToGlass(e.currentTarget)}>
            Use Glass
          </Button>
        </div>
      )}

      <OptionGroup title="Wallpaper" bare>
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Choose a wallpaper photo"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <PictureCards
          label="Wallpaper"
          wide
          value={!photoOn || path === undefined ? null : path ? ('own' as const) : look.visionWallpaper}
          onChange={(v) => {
            if (v === 'own') input.current?.click();
            // Your own photo wins over the bundled ones, so choosing one of
            // those means putting yours aside.
            else {
              setAppearance({ visionWallpaper: v, visionBackground: 'photo' });
              if (path) void reset();
            }
          }}
          options={[
            ...WALLPAPERS.map((w) => ({
              value: w.id as VisionWallpaper | 'own',
              name: w.name,
              line: w.line,
              art: <img src={w.thumb} alt="" loading="lazy" decoding="async" />,
            })),
            {
              value: 'own' as const,
              name: busy ? 'Saving' : path ? 'Your photo' : 'Your own photo',
              line: path ? 'On every device. Tap to change it' : 'Follows your account to every device',
              art: <span className="pick-plus">+</span>,
            },
          ]}
        />
        <div className="mat set-card mt-3">
          <SwitchRow
            label="Show a wallpaper"
            note="Off leaves the glass over the colour scheme’s own ground"
            checked={photoOn}
            onChange={(on) => setAppearance({ visionBackground: on ? 'photo' : 'off' })}
          />
        </div>
        {problem && <p className="mt-2 type-note text-t-overdue">{problem}</p>}
      </OptionGroup>

      <OptionGroup title="Glass" aside="Changes show behind this page">
        <OptionRow label="Tint" note={look.visionGlass === 'smoke' ? 'Darker, warmer glass' : 'Light, frosty glass'}>
          <Segmented
            label="Glass tint"
            value={look.visionGlass}
            options={[
              { value: 'frost', label: 'Frost' },
              { value: 'smoke', label: 'Smoke' },
            ]}
            onChange={(g) => setAppearance({ visionGlass: g, ...GLASS_PRESETS[g] })}
          />
        </OptionRow>
        <div className="set-row set-row-slider">
          <Slider
            label="See-through"
            value={look.visionClear}
            max={100}
            step={5}
            shown={`${look.visionClear}%`}
            ends={['Solid', 'Clear']}
            onChange={(v) => setAppearance({ visionClear: v })}
          />
        </div>
        <div className="set-row set-row-slider">
          <Slider
            label="Blur"
            value={look.visionBlur}
            max={40}
            step={2}
            shown={look.visionBlur ? `${look.visionBlur} px` : 'Off'}
            ends={['None', 'Heavy']}
            onChange={(v) => setAppearance({ visionBlur: v })}
          />
        </div>
        <div className="set-row set-row-slider">
          <Slider
            label="Dim the wallpaper"
            value={look.visionDim}
            max={100}
            step={5}
            shown={`${look.visionDim}%`}
            ends={['Bright', 'Dark']}
            disabled={!photoOn}
            onChange={(v) => setAppearance({ visionDim: v })}
          />
        </div>
      </OptionGroup>
      <p className="-mt-4 mb-8 px-1 type-note text-text-low">
        The clearer the glass, the more the wallpaper dims behind it, so text always stays readable. Saved on this device.
      </p>

      {(desk || mouse) && (
        <OptionGroup title="On a laptop">
          {desk && (
            <OptionRow label="Navigation">
              <Segmented
                label="Navigation on a laptop"
                value={look.visionDock}
                options={[
                  { value: 'floating', label: 'Floating dock' },
                  { value: 'full', label: 'Sidebar' },
                ]}
                onChange={(d) => setAppearance({ visionDock: d })}
              />
            </OptionRow>
          )}
          {mouse && <SwitchRow label="Cards lift under the mouse" checked={look.visionLift} onChange={(on) => setAppearance({ visionLift: on })} />}
        </OptionGroup>
      )}
    </>
  );
}

/**
 * Risograph's one setting: how far out of register the second ink lands. Per
 * device, like the glass: a hair of misregistration on a laptop is a blur on
 * a small phone.
 */
function RisoSettings() {
  const look = useAppearance();
  return (
    <div className="mt-4">
    <OptionGroup title="Risograph">
      <div className="set-row set-row-slider">
      <Slider
        label="Misregistration"
        value={look.risoReg}
        max={5}
        step={1}
        shown={look.risoReg ? `${look.risoReg} px` : 'Off'}
        ends={['In register', 'Loose']}
        onChange={(v) => setAppearance({ risoReg: v })}
      />
      </div>
    </OptionGroup>
    <p className="-mt-4 px-1 type-note text-text-low">How far the second ink lands off the first. Saved on this device.</p>
    </div>
  );
}

function Slider({
  label,
  value,
  max,
  step,
  shown,
  ends,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  shown: string;
  ends: [string, string];
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className={`v-slider ${disabled ? 'opacity-50' : ''}`}>
      <span className="flex items-baseline justify-between gap-3">
        <span className="type-label text-text-hi">{label}</span>
        <span className="type-note text-text-mid">{shown}</span>
      </span>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={shown}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span aria-hidden className="flex justify-between type-note text-text-low">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </span>
    </label>
  );
}

/** Light or dark as currently shown, so each miniature is drawn in the same mode. */
function useResolvedMode(): 'dark' | 'light' {
  const read = (): 'dark' | 'light' => {
    const t = document.documentElement.getAttribute('data-theme');
    if (t === 'light' || t === 'dark') return t;
    return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  };
  const [mode, setMode] = useState(read);
  useEffect(() => {
    const update = () => setMode(read());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', update);
    return () => {
      observer.disconnect();
      mq.removeEventListener('change', update);
    };
  }, []);
  return mode;
}

/**
 * The top of Today, in miniature, built from the app's own pieces so each
 * theme's material and type show exactly as they would on the screen.
 */
function MiniToday() {
  return (
    <span className="theme-mini-page">
      <span className="theme-mini-mast">
        <span className="type-masthead">Monday</span>
        <span className="today-date">Oct 12</span>
      </span>
      <span className="theme-mini-pills">
        <span className="tick-pill">
          <span className="tick" data-done />
          Medication
        </span>
        <span className="tick-pill">
          <span className="tick" />
          Plan tomorrow
        </span>
      </span>
      <span className="mat slip slip-ticket theme-mini-slip" data-block style={{ '--b': 'var(--c-5-rgb)' } as CSSProperties}>
        <span className="stub" style={{ color: 'var(--t-critical)' }}>
          <span className="stub-n stub-time">3:00</span>
          <span className="stub-u">p.m.</span>
        </span>
        <span className="tk-body">
          <span className="slip-title text-text-hi">Problem set 4</span>
          <span className="tk-meta">PHYS 205 · 45 min</span>
        </span>
        <span className="tk-side">
          <span className="tk-done">
            <span className="tick" />
          </span>
        </span>
      </span>
      <span className="theme-mini-actions">
        <span className="btn btn-primary">Capture</span>
        <span className="btn btn-secondary">What now?</span>
      </span>
    </span>
  );
}
