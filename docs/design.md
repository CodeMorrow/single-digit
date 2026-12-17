# Single Digit: design

The look and the rules for every screen. When the repo exists, this moves to `docs/design.md`, and the color and type values move to `src/theme.ts`. Reference mockup: https://claude.ai/artifact/NeTyAQr4ThsYpLxf2XGq1m ("Screens" page, phone 390×844).

## Principles

1. **Readable in sun, with one hand.** High contrast, big numbers, touch targets of at least 44 pt. The main action on a screen sits within thumb reach at the bottom.
2. **One number matters most.** On the course, that's the distance and the club. Everything else is smaller or one tap away.
3. **Only the score is required.** Every other input is optional and can be skipped without a prompt.
4. **Plain words, US units.** Yards, feet, °F, mph. Say "Hole done", not "Complete hole". Every number has a label.
5. **Fits on a Watch later.** The yardage block (F/C/B, plays-like, club) must work on its own in about 200×240 pt.

Name: **"yardage book"**. Paper, ink, fairway green, and flag orange for warnings.

## Color

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `paper` | #F6F5EF | Screen background | n/a |
| `card` | #FFFFFF | Cards, tab bar, unselected chips | n/a |
| `ink` | #15171A | Main text, big numbers, **the primary button** (Start round, Mark ball, Save, Tee off, Record swing) | 16.4:1 on paper; white on it 17.9:1 |
| `muted` | #545B57 | Labels, secondary text | 6.4:1 on paper, 7.0:1 on card |
| `line` | #DAD8CE | Card borders, dividers | decorative |
| `green` | #1D5C36 | Brand, selected state, links, secondary-button outline; the plays-like card background | 7.3:1 on paper; white on it 8.0:1 |
| `flag` | #B8420B | **Warnings and data only, never actions:** "Fix" verdicts, bogey-or-worse scorecard marks, the costliest strokes-gained bar | white on it 5.5:1; on card 5.5:1 |
| `watch` | #8A5A00 | "Watch" verdicts; "Check" on a number the app read but isn't sure of | 5.9:1 on card |
| `note` | #FFF8E6, border #E8D9A8 | Your hole notes, practice tip | ink on it 17.0:1 |
| `done` | #E7F0EA | Confirmations (marked shot) | ink on it passes |
| `chart-neutral` | #8A9A8F | Chart bars that aren't highlighted | 3.0:1 (shapes only, never text) |
| `map` | #2E4630 | Map placeholder or loading | white on it 10.3:1 |

Rules:
- `flag` is never a button or link. Orange means "this cost you strokes" or "fix this".
- One primary (`ink`) button per screen. Two means one of them is wrong.
- Never show meaning by color alone. Verdicts are words in pills (Good / Watch / Fix), scorecard marks are shapes, and a selected chip has a filled background, not only a colored border.
- No gradients, glows or shadows. Separate things with a 1 px `line` border.
- Dark mode: decided 2026-12-17, see below.

## Dark theme (decided 2026-12-17)

Board: rules canvas, "Dark theme". Same token names, new values; screens only use token names, so no component changes. Contrast figures are computed (WCAG), not estimated.

When: follows the phone's setting, **except round screens, which stay light unless "Dark in rounds" is on in Bag and settings** (off by default; readable in sun comes first, and dark screens reflect more in sunlight). Ground is a warm green-black, not pure black (bright text on pure black smears on OLED).

| Token | Light | Dark | Contrast in dark (ground / card) |
|---|---|---|---|
| `paper` (ground) | #F6F5EF | #121513 | n/a |
| `card` | #FFFFFF | #1B1F1C | n/a |
| `ink` (text) | #15171A | #ECEBE4 | 15.4 / 14.0 |
| `muted` | #545B57 | #A3ABA6 | 7.8 / 7.1 |
| `line` | #DAD8CE | #2E3530 | decorative |
| `green` text, links, outlines, birdie marks | #1D5C36 | #7CC79A | 9.2 / 8.3 |
| `green` fill (plays-like card) | #1D5C36 | #1D5C36 | white on it 8.0 |
| `flag` text, bogey marks, costliest SG bar | #B8420B | #F28C55 | 7.6 / 6.9 |
| `flag` fill (Fix pill) | #B8420B | #B8420B | white on it 5.5 |
| `watch` | #8A5A00 | #E2AE48 | 7.6 on `note` |
| `note` (border) | #FFF8E6 (#E8D9A8) | #2A2415 (#5A4A22) | text on it 12.9 |
| `done` | #E7F0EA | #16281D | text 13.0; green text 7.7 |
| `chart-neutral` | #8A9A8F | #6E7D73 | 4.2 (shapes only) |

Rules:
- **Primary button turns light:** #ECEBE4 fill, #15171A text (15.0:1). Still the brightest thing on screen, still one per screen.
- **Brand colors split in two:** solid fills keep today's values (white on them still passes); text, links, outlines and marks use the lighter dark value, because today's green (2.3:1) and orange (3.3:1) fail as text on the dark ground.
- **Selected chip** = #7CC79A fill with ground-colored text (9.2:1), so it differs in lightness, not only hue.
- Verdict pills: Good = #7CC79A on `done`; Watch and Check = #E2AE48 on `note`; Fix = white on #B8420B.
- Everything else is unchanged: shapes carry meaning, orange is never an action, 1 px borders, no shadows or glows, nothing below 11 px. The satellite map and its dark label pills don't change.
- The app repo gets a contrast test: every text token on `paper` and `card` in both themes, failing under 4.5:1.
- Not tried on a real phone yet, in sun or at night.

## Type

Fonts: **Space Grotesk** (700) for numbers and screen titles; **Inter** (400/500/600/700) for everything else. Both are free, through `@expo-google-fonts`. Numbers use tabular figures where they line up in columns.

| Role | Font | Size / weight |
|---|---|---|
| Center yardage | Space Grotesk | 68 / 700, line-height 1 |
| Score on hole done | Space Grotesk | 72 / 700 |
| Plays-like number | Space Grotesk | 44 / 700 |
| Front/back yardage, club | Space Grotesk | 40, 34 / 700 |
| Screen title | Space Grotesk | 28 / 700 |
| Stat tile, list number | Space Grotesk | 20–32 / 700 |
| Body, list rows | Inter | 14–15 / 400–600 |
| Section heading | Inter | 15 / 700 |
| Label, caption | Inter | 12–13 / 600 (labels), 400 (captions) |
| Tab label | Inter | 11 / 500, 700 when active |

Nothing below 11 px. Support Dynamic Type for body text. The big yardage numbers stay fixed, but must not clip at the largest text size.

## Spacing and shape

- Spacing scale: 4, 6, 8, 10, 12, 14, 16, 18, 20.
- Screen padding: 16 on the sides (20 on Play and Course); about 48–56 on top, under the status bar (use the safe area in the app).
- Gap between sections: 14–20. Inside a card: 10–16 padding.
- Corner radius: 10 for chips and small buttons, 12–14 for cards and big buttons, 16–18 for hero cards, fully round for steppers.
- Touch targets: 44 minimum, **text links included** (a link in a sentence becomes a 44-tall button or pill). Main buttons are 52–60 tall.

## Components

- **Primary button:** `ink` fill, white text, 16–18/700, 52–60 tall, radius 14. One per screen.
- **Secondary button:** white or transparent, 1 px `green` border, `green` text.
- **Chip group** (one choice, e.g. pin F/M/B, angle, tee): an equal-width grid, 44+ tall, radius 10. Selected = `green` fill, white text; unselected = `card`, `green` text and border. Role radiogroup/radio. A chip that turns something on or off (flier, wet) uses `aria-pressed`.
- **Stepper:** round − and + buttons (44–64), big number between. Used for score, balls, drive distance.
- **Switch** (on/off settings, e.g. Dark in rounds): iOS style, 51 × 31 track, 27 px white knob with no border and a soft shadow, in light and dark. Track: off = `line` (#DAD8CE light, #2E3530 dark), on = `green` (#1D5C36 light, #7CC79A dark). The whole row toggles it (label left, one-line "On: …" / "Off: …" state text under it, switch right, 60 tall). In the app use React Native's `Switch` (the native iOS one) with these track colors; don't draw a custom one.
- **Verdict pill:** the word in a pill, 13/700, radius 10: Good = `green` on `done`; Watch = `watch` on `note`; Fix = white on `flag`.
- **Link pill:** a header link (Gapping, All rounds, Index 8.4) is a 44-tall pill, `card` fill, 1 px border.
- **Card:** `card` fill, 1 px `line` border, radius 14–18. The plays-like card is the one solid `green` card.
- **Yardage block:** three columns FRONT / CENTER / BACK, with center larger. Fits on a Watch.
- **List row:** label left, value right; value numbers bold `ink`, units `muted`.
- **Note card:** `note` fill, starts with "Your note:".
- **Confirmation strip:** `done` fill, what happened + Change club + Undo, and a lie chip group (Fairway / Rough / Sand / Recovery). Recovery is chosen by hand; the map can't detect it.
- **Tab bar:** 4 tabs, Play / Range / Swing / Stats, outline icons 22 px, white bar, `line` top border. Active = `green` + bold.
- **Back link:** chevron + where it goes ("Play", "Hole 7", "Yardage"), top left, 44 tall.
- **Icons:** simple 2 px stroke outlines, no emoji, no icon font. Icon-only buttons have an accessibility label.

## Screen patterns

- **Main tabs** (Play, Range, Swing, Stats): title at top left, content, tab bar.
- **Round mode** is full screen with no tab bar. Yardage → Map / Hole done. ✕ at top left opens a sheet: Pause, finish later / End round, see scorecard / Keep playing. Hole arrows beside the title, and tapping the title opens an 18-hole picker. Play shows a "Resume on hole N" card while a round is open.
- **F/C/B is the pin picker:** tap Front, Center or Back to set today's pin; no separate pin row. Plays-like and club are both 44.
- **Hole done:** only the score is set; putts and approach are folded behind "Add putts and approach (optional)" and start unpicked. Score names are relative to par (Birdie, Double bogey). On the last hole the button is "Save and finish round".
- **Bottom action row in a round:** Map | **Mark ball** | Hole done, with Mark the widest and `ink`. The map has its own Mark ball and Hole done.
- **Long screens scroll; the primary button doesn't.** If a screen can outgrow the phone (small iPhones, large text), the content scrolls and the primary button sits in a pinned footer (1 px `line` top border, `paper` fill) with any attribution under it. Put what the user acts on above the fold, and secondary info (booking, weather) below.
- **Map:** the hole plays up the screen (camera turned to the tee-to-green bearing). Floating white pill buttons on top; details in a panel below.
- **Imported numbers** (Toptracer bay photos, Garmin R10 file on Range): one **Import** pill next to the screen title opens a sheet that lists the sources (a new source is one more row there, never another button on the screen). A file that carries its own date (Garmin) saves as **its own range session on that date**, not into today's. A file is exact, so it needs no Check pills; a summary by club is enough, and each club is a button that picks from your bag. Numbers read from a picture: show them in an editable table before saving, with the club as the same bag-picker button. A number the app isn't sure of gets a `watch` border and a "Check" pill (`watch` on `note`); nothing is required to fix. Say under the button that it's read on the phone and the photos aren't kept. Offline converts to yards (Toptracer shows feet).
- **Deleting or removing** (a round, a range session, a batch, a club, a downloaded course): a sheet that names exactly what goes and what changes ("each club's carry is worked out again"), says whether it can be undone, and has one `ink` button that says the action ("Delete round", "Remove from phone") with "Keep it" as a text button. A round or a range session also offers "Export a copy first" (secondary) above it. Removing a club or a course keeps the rounds and shots that used it. Never a red or orange button.
- **Lists you can open:** a row that opens something is a 44-tall link ending in a chevron (Range batches, past sessions, all swings, a session's clubs).
- **Restore from a backup** (Export data → Restore): only adds what's missing; nothing on the phone is changed or deleted. Show a table of what the file holds and what restore will do with each, then one `ink` "Restore N items" button. Bag and settings come back only on a phone that has none. Rows are matched by their ID, so a round already on the phone is never added twice.
- **When something fails** (an import, a swing check): say what couldn't be done and why, keep whatever did work, and give one `ink` next step (Retake, Pick another file, Record again). Nothing already saved is touched. A screen that can't work yet (away from the course, weak GPS) says so in a `note` banner and disables only what can't work.
- **Empty or locked states** say what unlocks them and how far along you are ("Opens after 20 rounds · 12 so far"). Mocked: location off, no signal, hole not mapped, no rounds yet, camera off.

## Scorecard marks

Green = under par, orange = over par; the shape carries the meaning, so it reads without color. A stroke received stays a green dot next to the hole number.

| Score | Mark |
|---|---|
| Hole-in-one (any par) | Filled green circle |
| Albatross | Three green circles |
| Eagle | Two green circles |
| Birdie | One green circle |
| Par | No mark |
| Bogey | One orange square |
| Double bogey | Two orange squares |
| Triple bogey or worse | Filled orange square |

## Words

- Short labels, sentence case, no all-caps except the tiny FRONT/CENTER/BACK labels.
- Buttons say what happens: "Start round", "Tee off on 1", "Save, go to 8", "Save batch".
- Drive distance is **total** (carry plus roll), as Tee It Forward uses it: "235 yd total × 28 ≈ 6,580 yd".
- The index field says "Your GHIN index" (owner's pick); the app's own number is labeled unofficial.
- Explain each adjustment in plain words: "+5 wind (12 mph into, from the left) · +2 uphill".
- Mark estimates as estimates: "app estimate 7.9, unofficial".

## Attribution (always visible where the data shows)

- Map: "© OpenStreetMap contributors" (ODbL); Apple Maps shows its own.
- Elevation: USGS. Weather: Open-Meteo. Put these at the bottom of the screen that uses them, in 11 px `muted` text.

## Data and storage (decided 2026-12-17)

v1 keeps everything on the phone in SQLite (expo-sqlite); there is no server yet. **A cloud server is planned later**, so build v1 to make that move easy:

- **IDs made on the phone:** every row's primary key is a UUID, never an auto-increment number, so rows from two phones or a server never clash.
- **Timestamps on every row:** `created_at` and `updated_at`, in UTC (ISO 8601). Sync uses `updated_at` to know what changed.
- **Deletes are marks first:** set `deleted_at` instead of removing the row, so the delete can reach the server. To the golfer it's gone at once ("can't be undone" still holds); the row is purged later.
- **One data layer:** screens never write SQL. They call one module (e.g. `src/data/`), so sync can be added behind it without touching screens.
- **Versioned migrations:** the schema changes only through numbered migrations, starting at v1.
- **Stored facts, worked-out numbers:** keep what happened (shots, scores, settings); recount totals, handicap estimates and strokes gained from it rather than storing them as the truth.
- **Export matches the tables:** the Everything JSON uses the same IDs and fields, so Restore and a later server import read the same thing.

## Don't

- Don't use a second accent color, gradients, glows, shadows, or emoji.
- Don't pop up a required field other than the score.
- Don't use red and green together to mean bad and good (use the words, plus orange vs green, which also differ in lightness).
- Don't put text over the map without a solid backing pill.
