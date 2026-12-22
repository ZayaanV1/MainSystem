# Knott UI guide — for agents

Read this before you design, restyle or add any screen. It sums up the UI as
it was built on 19 Dec 2026. `CLAUDE.md` holds the full rules and the reasons
behind them, and `src/styles/tokens.css` holds the values. If this file and
the code disagree, the code is right. Check it, then fix this file.

`docs/design-system.md` is the Phase 0.5 original. Parts of it have been
replaced (see its banner). Read it for the reasoning, not for current values.

---

## 1. What the UI is for

Knott is a student planner. It holds coursework, deadlines, classes, a daily
checklist and an AI companion called Abood. Opening it must answer "what do I
do now" in under two seconds with no navigation. That job falls to the Today
screen.

The standard: it should **look, move and feel like a product from Apple or
Google**. Flat surfaces that look like a default kit are the failure mode. So
is the stock look of AI-made UI: rounded cards everywhere, pill buttons inside
cards, bordered tile grids and chat bubbles. The owner spots that look at a
glance and rejects it.

The approved visual language:
- **Cloisonné glass.** Material surfaces with a lit hairline rim that catches
  light at two corners, and a glow instead of a flat drop shadow.
- **The Edmondson railway ticket.** A stub, a perforation with real notches,
  and a punch hole.
- **The Swiss printed timetable.** No boxes, big tabular numerals, and rules
  in course colour.
- **Display-scale numerals** and **information encoded in shape**, such as
  block height for duration or a punched stub for done.
- **Named craft references** instead of catalogue choices. Use pigments
  (phthalo, not "green"), printing methods and real objects.

This language is where you start, not a ceiling. Push it further. When you
propose a direction, name what it is drawn from.

---

## 2. How work happens here

- **Propose, then build.** Visual work is proposed as a live prototype the
  owner can open on a phone or laptop, with alternatives to switch between.
  Use a claude.ai artifact or an HTML file in `~/Downloads/files/prototypes`.
  Change nothing in the repo until that specific change is approved. Once
  approved, build it, push it to `main` and check it on the deployed Vercel
  URL.
- **The web is the primary device.** Since 17 Nov the owner mostly uses Knott
  on a laptop. Prototype and verify at desk width first, and keep touch
  correct. For phone checks, use the iOS Simulator.
- **Judge by eye.** Colour decisions are made by looking at the result live,
  not by reading hex values.

---

## 3. Themes: look × scheme × mode

Three independent axes, all set on `<html>`:

| Axis | Attribute | Values | Default |
|---|---|---|---|
| **Look** (theme: material and shape) | `data-look` | `glass`, `dots` (Dot matrix), `riso` (Risograph), `flap` (Split-flap), absent = Plain | Glass |
| **Scheme** (palette) | `data-skin` | 17: cloisonne (absent attribute), letterpress, instrument, fjord, contrast, nothing (shown as "Mono"), arc, cupertino, field, kraft, oxide, static, sangria, brass, bronze, velvet, vision (shown as "Dusk") | `velvet` (`DEFAULT_SKIN` in `lib/theme.ts`) |
| **Mode** | `data-theme` | `light`, `dark`, absent = follow the system | system |

- Style rules key on `data-look`, and palettes key on `data-skin`. Never show a
  look as a palette, or a palette as a look.
- **Every new surface must work in every look × scheme × mode.** Light and
  dark are designed as a pair. Dark is never inverted light.
- A scheme sets its own faces and corners as well as its colours: Fraunces
  for letterpress, IBM Plex Mono for instrument, Geist and Doto for nothing,
  Poppins for vision, the system font for cupertino, and so on (tokens.css
  ~2650). The default faces are **Schibsted Grotesk** for display and
  numerals and **Public Sans** for body text.
- Picker miniatures render one theme on one element (`.skin-x`, `.look-x`,
  `.theme-mini`). A theme's rules must not leak into another theme's
  miniature. Rules are guarded with `:not(.theme-mini:not(.skin-x) *)`.
- **Glass on a desk (64rem and wider, `.vision-desk`)** turns Today into a
  fixed dashboard (`routes/VisionToday.tsx`) with a floating dock and a top
  bar. Phones and iPads keep the widget board. Wallpaper, blur, dim and clear
  are per-device settings (`lib/appearance.ts`).
- Per-device appearance choices live in `lib/appearance.ts` and are mirrored
  onto `<html>`: slip style (list, ticket or glass), glass level (off, bars or
  surfaces), motion (full, calm or none), tab transition (quick or slide).
  Read them with `useAppearance()`.

`e2e/board.spec.ts` checks every widget at every size in every theme. New
surfaces need the same coverage.

---

## 4. Colour law (enforced by tests)

**No colour value anywhere except `src/styles/tokens.css`.** That rules out
hex in components, arbitrary Tailwind colours like `bg-[#...]`, and `/NN`
opacity modifiers on colour utilities. Those compile to `color-mix`, whose
opaque fallback turned glass into solid cream slabs on iOS 16.0–16.1.
Translucency is always a token with a real alpha (`rgb(r g b / a)`). If you
need a colour that doesn't exist, add a token for every scheme and mode, and
say why.

Systems are separated by **role**, then by hue:

| System | Tokens | May be used as | Never |
|---|---|---|---|
| **Brand** | `--accent` (ember: the one primary action), `--accent-2` (phthalo: secondary and atmosphere), with `-lit`, `-deep`, `-mid` and `--on-accent*` variants | filled surfaces, atmosphere, glow | a status |
| **Urgency** | `--t-distant` (slate, off-ramp), `--t-approaching`, `--t-urgent`, `--t-critical`, `--t-overdue` (one rose hue that gains chroma), `--t-done` (green) | text, numerals, 3px edge bars, icon tint | a fill; **pure red ever** |
| **Courses** | `--c-1`…`--c-8`, and `--c-N-rgb` triplets for washes | 3px left edge, 6px dot, ring, translucent wash on a course's own surface (`[data-block]` + `--b`) | an opaque fill |
| **Focus** | `--focus-ring` | keyboard focus only | anything else |

- `--accent` is the only saturated colour on any control. "The orange thing"
  means "the thing to press".
- `-lit` variants are the only brand shades readable as text or thin lines.
- **Colour is never the only signal.** Every urgency state carries a text
  label, and every encoded mark has words beside it.
- Contrast floors: text 4.5:1, UI 3:1, urgency 4.5:1 on `--ink-700` in every
  scheme and mode. `tests/palette.test.ts` fails the build below them.

Ground and text: `--ink-900` (app), `--ink-800` (card), `--ink-700` (raised,
sheets), `--ink-600` (dividers), `--ink-500` (focused border). Text uses
`--text-hi`, `--text-mid` and `--text-low`. Other tokens: glass
(`--glass-fill/edge[-hover]`, `--surface-glass`), elevation (`--shadow-sm/md/lg`;
`--shadow-ember` only under an accent fill), `--specular`, `--aura-phthalo`,
`--done-glow`, `--now-glow`, `--scrim`, and atmosphere (`--atmo-ember`,
`--atmo-phthalo`). The atmosphere alphas are set to the contrast ceiling, so
raising them is a regression.

---

## 5. Type

Tailwind utilities, defined in `src/index.css`:

| Utility | Use |
|---|---|
| `type-masthead` | Today's date masthead only (2.5–3.75rem, 700) |
| `type-display` | display numerals, hero figures (1.75–2.5rem, 700) |
| `type-h1` / `.page-title` | every page title |
| `type-h2` | section titles, usually through `SectionHead` |
| `type-body` | running text (1rem / 1.55) |
| `type-label` | buttons, row titles (0.875rem, 500) |
| `type-caption` | **machine labels only**: uppercase, tracked ("ESTIMATED", "DUE TODAY") |
| `type-note` | small sentences: hints, footnotes |
| `.kicker` | section labels above fields and groups |

Rules, each learned from a real bug:
- **Never put a sentence in `type-caption`.** It uppercases. A test fails on
  this.
- **Never uppercase text the app did not write.** User titles, captured words
  and quotes stay as typed, even on Split-flap.
- **No tabular figures on clock times.** Schibsted's `tnum` breaks colons
  ("3 :00"). Counts and grid dates are tabular, and times are proportional.
  For a ticking timer, use tabular digits with proportional colons.
- Join time ranges with `formatTimeRange`.
- Section labels are kickers, never the tag pill, which reads as a control.
  A test checks this.

---

## 6. Space, shape, elevation

- Spacing comes only from the 4px scale: `--sp-1/2/3/4/6/8/12` (4, 8, 12, 16,
  24, 32, 48).
- Radii come in families, and shape signals rank: `--r-tight` 8 (marks,
  chips), `--r-card` 12, `--r-slip` (a work slip, set per theme), `--r-sheet`
  20, `--r-hero` 28 (one or two feature surfaces per screen), `--r-pill`.
  Don't build a screen from one radius.
- Tap targets are at least `--tap` (44px). Inside widgets, keep round ticks
  round: don't let the floor stretch them into pills.
- Elevation needs an offset **and** a blur. Glow is reserved for the primary
  action and the screen's one hero surface.

---

## 7. Materials (`src/styles/material.css`)

Every surface is made of these. Don't invent a new card style.

- **`.mat`**: the cloisonné panel, with corner light, a masked rim and a glow.
  Adding `.mat-raised` or `.mat-hero` (with its phthalo pool of light) gives
  higher lifts. `data-block` with `--b` turns it into course glass.
- **`.mat-row`**: grouped rows inside a mat.
- **`.well`**: every text field and select. It is recessed and lights in ember
  on focus.
- **`.slip` / `.slip-ticket`**: a piece of work as an object (see
  AssignmentRow).
- **`.kicker`**, **`.page-title`**.

Each look restyles these in its own file (`vision.css`, `riso.css`,
`flap.css`, the dot rules in `tokens.css`). Components don't know which look
is active.

---

## 8. Components — use these, don't rebuild them

All live in `src/components/`. `/?specimen` in dev shows the primitives.

**Primitives**
- `Button`: `variant` primary | secondary | quiet, `size` md | sm, `full`.
  Primary is the one ember action per screen. Every `<button>` needs an
  explicit `type`, or HTML makes it a submit button. A test checks this.
- `Card`: `elevation` flat | raised | hero, and `courseVar` for course glass.
- `Chip`: `selected`, `courseVar`. It is a choice, not a label.
- `Segmented`: `label`, `options`, `value`, `onChange`. Use it instead of a
  row of chips for any setting.
- `Field`: `label`, `hint` (rendered as a note, never a caption), `error`,
  `trailing`. Built on `.well`.
- `Sheet`: `open`, `onClose`, `title`, plus `flightFrom` (the title flies in
  from the slip), `titleInput`, `dock`, `bar`, `url`. **Every conditionally
  shown sheet is wrapped in `SheetPresence`**, so it can animate out. Put
  `Suspense` inside the condition, never around it. Tests check both.
- `SectionHead`: `title`, `count` (display numerals), `aside` for the
  section's controls, and a fading rule.
- `EmptyState`: `children` and an optional `action`.
- `CheckRow`: 44px, and the whole row is the target. It completes instantly
  and optimistically, and a tap in the same place undoes it. No confirmation
  dialogs.
- `Pressable`: a whole-surface tap target with an in-place press scale.
- `PopMenu`: the ⋯ menu, anchored to its button.
- `SwipeRow`: rides native scrolling. Never slide a row from pointer events
  (a test checks this).
- `Skeleton`, `SkeletonList` (`rows` | `work`): loading must look different
  from empty.
- `UndoBar`: five seconds of undo after any destructive or finishing action.
- `LoadFailure`, `CachedNotice`, `SyncBanner`: a failed read or sync is
  visible and can be retried. It never looks like an empty day.

**Domain pieces**
- `AssignmentRow`: work as a slip or ticket. The countdown is a display
  numeral in its urgency colour, with the unit in words under it and the full
  label for screen readers. The ticket has a stub, a perforation, and a punch
  on finish (`punchTicket`).
- `EventSlip`, `EventRow`, `HopRow` (a commute drawn as a dotted break in the
  day rail, not a row).
- `TickPills` (the checklist as one scrolling row), `NowNext`, `WeekStrip`,
  `CaptureBox`, `MicButton`, `FocusBar`, `ExamSheet`, `CourseFolder`.
- Settings are built **only** from `SettingsCard`: `OptionGroup`,
  `OptionRow`, `SwitchRow`, `PictureCards`. Never chip rows.
- The board (`components/board`): widgets in a four-wide dense grid. Sizes
  are Peg 1×1, Strip 4×1, Small 2×2, Tall 2×4, Medium 4×2 and Large 4×4.
  Every widget renders through `WidgetFrame`, which shows only rows that fit
  whole. Hold for 420ms to lift and move a widget. Widgets follow the theme,
  so `board.css` contains no colour.
- Calendar (`components/calendar`): Schedule has five styles (Rail, Bubble,
  Hours, Ticket, Ledger). The facts come from `items.ts`, so the styles can
  only differ in how they look.

---

## 9. Screens

Navigation is a tab bar on a phone (five tabs at most) and a rail or floating
dock on a desk.

- **Today** (default, rule 1): the widget board, capture and the checklist.
  The board and capture can't be hidden. Work can be finished from Today
  without visiting Schedule. Editing the board, the gallery and the checklist
  sheet sit behind a ⋯ menu.
- **Schedule** (`/week`): briefing, week strip, overdue, each day (what is
  due first, then the timetable), Later, No date, stuck work, the inbox. Its
  tab badge shows the inbox count.
- **Month**, **Courses** (animated folders), **Course page**, **Work page**
  (PDF briefs), **Plan** (autoplan), **Ask** (Abood chat), **Search**,
  **Settings** (two panes on a desk; Look is split into Theme, Wallpaper and
  glass, Layouts, and Motion), **Help**, **Onboarding** (four steps, each
  skippable), **Sign in** (welcome hero with the Knot trefoil, then one glass
  step at a time).

---

## 10. Motion

The platform is the engine. **No animation library.** `src/lib/motion.ts`
plays keyframes through the Web Animations API, and CSS handles the rest.

Named curves, kept identical in `tokens.css` and `EASE` by a test:

| Name | Use | Duration token |
|---|---|---|
| `--ease-out` | state changes, presses, fades | `--dur-tap` 150, `--dur-press` 70 |
| `--ease-exit` | leaving: accelerates away, faster than arrival | `--dur-exit` 170 |
| `--ease-glide` | travel: sheets, flights, a list closing up | `--dur-glide` 420, `--dur-sheet` 250 |
| `--ease-settle` | confirmation only (a tick, a punch). The one overshoot. | |
| `--ease-drift` | staged entrances | |

Rules:
- **Rule 12: every tap that changes something animates, visibly.** Nothing
  appears, disappears, moves or changes with a cut. A finished row shows its
  tick land, then leaves to the right, and the rows below close up
  (`usePresence` + `exitRow` + `measureBelow`/`closeUp`). Deferring leaves to
  the left.
- **Animate `transform`, `opacity`, `clip-path` and filters. Never animate
  layout** (height, width, top/left, grid tracks).
- Presses scale in place and respond instantly. They never lift and then dip,
  and never shift layout. Hover transforms need
  `(hover: hover) and (pointer: fine)`.
- Animations can be interrupted. Gestures follow the finger 1:1. Exits are
  designed as carefully as entrances. `flyText` carries a title from a list
  into a sheet. View Transitions are for whole-screen and theme changes only.
- **Reduced motion:** remove the travel and keep a fade or colour change.
  Never shorten a duration to nothing (a test checks this). The **calm**
  setting drops flourishes but keeps every animation rule 12 requires.
- Never chain `.finally()` onto an animation's `finished`. A cancelled
  animation rejects (a test checks this).
- Fixed bars are portalled out of the page column (a test checks this).
- Helpers include `pulse`, `drawTick`, `clearTick`, `settleIn`,
  `moveCapsule` (the lit tab capsule that stretches as it travels), `popOpen`
  and `popClose`, `dropGhost` with `flashReceipt` (for capture), `recedePage`
  and `restorePage`, `popArm` and `haptic`.
- Budget: 8.3ms per frame at 120Hz, a 60fps floor on mid-range phones, and
  150KB gzip of eager JS. Load sheets and heavy screens lazily. Claims about
  frame rate must be measured on real hardware, or the change is marked
  "unmeasured".

**Rule 13: nothing visual is destroyed.** A treatment you remove or tone down
stays available as a setting.

---

## 11. Copy

Plain, active, sentence case. No emoji and no exclamation marks.
- Errors say what happened and what to do, with no apology: "Couldn't sync.
  Retry."
- Empty states are neutral or an invitation, never a lament. For example:
  "Nothing due this week." or "Capture anything here. Sort it later."
- Praise is fine in the moment ("That's everything for today"), but never
  praise that accumulates across days. Streaks are an opt-in module, off by
  default, and a break is stated neutrally.
- The app is called **Knott**.

---

## 12. Behaviour the UI must respect

- **Never silently write.** AI output (syllabus dates, breakdowns, Abood's
  actions) is shown as a proposal to confirm before it touches the database.
- **Never silently lose data.** Optimistic UI is fine, but loading, failed,
  empty and full are four visibly different states.
- **Keep required fields to a minimum.** If a field can be optional, make it
  optional, and add depth through progressive disclosure.
- **Times are in the account's timezone**, through the time layer. Never
  slice an ISO string.
- **Don't build things that do nothing.** Everything you add must be
  reachable from a real screen. `tests/reachable.test.ts` checks this.
- **Don't add these:** food or macro tracking, workouts, finances, points or
  badges, a general notes app.

---

## 13. Before you call UI work done

1. `npm run check` passes. That runs lint, the build, the tests and
   `deno check`. The tests include markup, palette, motion and reachable.
2. Check it in at least Glass, Plain and Dot matrix, in light and dark, and
   with two contrasting schemes. Check desk width (64rem and up) and 375px.
3. Check it with reduced motion on.
4. Every tap that changes state animates.
5. No hex, `/NN` or arbitrary colour outside `tokens.css`.
6. Report what was verified, and what was not checked on a real phone or at
   120Hz.
