# Single Digit: architecture (2026-12-17, review fixes applied)

All 9 findings of the independent review are applied below. Design rules live in [design.md](design.md); when the two disagree on data, design.md › "Data and storage" wins.

## Stack (checked with Context7, 2026-12-17)

| Piece | Pick | Version | Expo Go? |
|---|---|---|---|
| App | Expo SDK 58, expo-router, TypeScript | RN 0.88, React 19.3, Node ≥ 22.13, Xcode ≥ 26.4, iOS ≥ 16.4 | yes |
| Database | expo-sqlite | ~58.0 | yes |
| Map | react-native-maps (Apple Maps on iOS, no key) | 1.29.x | yes |
| GPS | expo-location | SDK 58 | yes |
| Swing video | expo-camera `CameraView mode="video"` + `recordAsync` | SDK 58 | yes |
| Text in photos + body pose | **one local Expo module** `modules/sd-vision` (Swift, Apple Vision) | ours | **no, dev build** |
| Files in/out | expo-document-picker, expo-sharing, expo-image-picker | SDK 58 | yes |
| Tests | jest-expo (pure functions only to start) | SDK 58 | n/a |

Not used: a state library (SQLite is the state), a UI kit (design.md components are few and drawn by hand), Firebase or any server. iOS only for v1; the Android code in the module stays an empty stub.

**Expo Go vs real builds.** Expo Go is for desk work only: it loads the app from Metro on the laptop, so it can't go to the course, and its database is its own (data entered there is throwaway; it doesn't carry over to a real build). **Anything tested on the course runs from a local Release build** (`npx expo run:ios --configuration Release --device`, built on the Mac, no EAS). A free Apple ID signing profile is said to expire after 7 days (unverified): rebuild before a round if it has. The first screen that needs `sd-vision` (Toptracer bay photos, then Swing) makes the local dev build (`npx expo run:ios`) the daily setup too. No EAS builds unless the owner asks.

## Folders

```
src/app/                  expo-router routes (screens only: no SQL, no math; SDK 58 puts routes here)
  (tabs)/_layout.tsx      Play / Range / Swing / Stats tab bar
  (tabs)/index.tsx        Play
  (tabs)/range.tsx  swing.tsx  stats.tsx
  course/[id].tsx         Course; course/[id]/tee-set.tsx
  round/[id]/_layout.tsx  full screen, no tabs (Stack); index = Round,
  round/[id]/map.tsx      hole map; round/[id]/done.tsx = Hole done (sheet)
  search.tsx  bag.tsx  scorecard/[id].tsx  ...one file per mocked screen
src/data/                 THE data layer: db.ts (open + migrate), one file per table
                          group (rounds.ts, courses.ts, bag.ts, range.ts, swings.ts),
                          export.ts / restore.ts. Screens call only this.
src/data/migrations.ts    numbered migrations as TS string arrays (no .sql files, so no Metro
                          setup), forward only
src/sources/              osm.ts, nominatim.ts, usgs.ts, openMeteo.ts, garminCsv.ts,
                          toptracer.ts (turns OCR lines into rows). Fetch + parse, no UI.
src/geo/                  pure geometry (no imports from RN)
src/golf/                 pure golf math: playsLike, whs, teeIt, sg, swingMetrics
src/ui/                   the design.md components (Button, Pill, Stepper, Sheet...)
modules/sd-vision/        local Expo module (Swift)
test/fixtures/            a saved OSM course (ODbL, attributed), Broadie anchor points,
                          sample CSV/OCR output once the owner sends real files
```

This is the full shape; **create a folder only when a slice needs it** (no `sd-vision`, Garmin, Toptracer, elevation or weather scaffolding before their slices). `src/app/` routes import from the other `src/` folders; route names follow the mocked screens; the User journeys chart is the navigation spec. The round lives under `round/[id]` so a crash or a killed app resumes from the row in SQLite (the `MainResume` state) rather than from memory.

## Data layer and tables

Rules from design.md › "Data and storage": UUID keys made on the phone, `created_at`/`updated_at` UTC ISO text on every row, `deleted_at` soft delete, one data layer, numbered migrations, store facts and recount totals, export uses the same IDs and fields.

Two kinds of tables:
- **Golfer's data** (exported, restored, synced later): `course_ref` (UUID, `osm_type` way|relation, `osm_id`, name, centroid lat/lon, `starred`), `club`, `club_partial`, `tee_set`, `tee_hole`, `round`, `hole_score`, `shot`, `hole_note`, `range_session`, `range_batch`, `range_shot`, `swing_check`, `setting` (key/value: index, drive total, dark in rounds).
- **Cache** (refetchable, never exported, may be wiped): `course` (keyed by `course_ref` id: OSM tags, outline, bbox, saved_at, bytes), `course_geo` (one row per course: the parsed features as GeoJSON text, i.e. holes, greens, tees, fairways, bunkers, water), `elevation` (per hole: profile points; per green later: grid), `weather` (per course: hourly JSON + fetched_at).

Golfer rows (`round`, `tee_set`, `hole_note`) point at **`course_ref`**, never at the cache, so stars and rounds survive a wiped cache. OSM ids carry their type (a way and a relation can share a number). If a refresh can't find the id (mappers often turn a way into a multipolygon relation), the app looks for a golf course at the stored centroid and re-links it. A refresh **replaces `course_geo` only after a successful, non-empty parse**; otherwise the old geometry stays. **Remove from phone is blocked while a round on that course is playing.** Restore matches rows **by ID**, not by course + date + tee time. A `shot` stores what happened: lat/lon, club id, lie, miss, time, hole number; distances, strokes gained and handicap differentials are recounted on read. Facts a recount depends on are **copied onto the round at tee-off** (tee set name, rating, slope, par per hole), so editing a tee set later doesn't change old differentials. `round.status` is `playing | done`; **only one `playing` round, enforced by a partial unique index** (`ON round(status) WHERE status = 'playing' AND deleted_at IS NULL`), so a double tap or a crash during Tee off can't make two. Pin per hole is a small JSON column on `round`. A `playing` round older than 12 h asks "End this round?" on Play instead of resuming forever.

Every read in the data layer filters `deleted_at IS NULL`, and unique indexes include that condition. Purging soft-deleted rows waits for the server (no purge in v1). `setting` is key/value, keyed by name rather than a UUID: the one deliberate exception to design.md's UUID rule, since a setting has exactly one row per phone and sync merges it by key.

Cache tables (`course`, `course_geo`, later `elevation`, `weather`) keep only `saved_at` and are wiped with a hard `DELETE`: they are refetchable and never exported, so the golfer-row columns don't apply. The migration test runs on Node's built-in `node:sqlite` (Node ≥ 22.13) behind the same five expo-sqlite methods the data layer uses (`Db` in `src/data/db.ts`).

Migrations: each one runs in a transaction together with its `PRAGMA user_version` bump (WAL is set first and persists in the file; a database with a higher version than the app knows is refused, so an older build can't run on a newer schema). **Foreign keys are not enforced** (SQLite's default): `withExclusiveTransactionAsync` opens its own connection, where a per-connection pragma set earlier doesn't apply and can't be set once BEGIN has run, so `REFERENCES` is documentation and the data layer owns every write (checked 2026-12-17 in the iOS 27 simulator, Expo Go: `PRAGMA foreign_keys` is 0 on the main connection and inside `withExclusiveTransactionAsync`). Emit change events after a transaction commits, not inside it; if `onInit` fails, the app shows an error screen with Export data still offered, not a blank app.

Screens read with small hooks (`useRounds()`, `useCourse(id)`) that query on mount and re-query when **the data layer emits its own change event** (table name) after each write it makes. Not SQLite's change listener: that fires once per row with only a row id, and it isn't documented whether it fires inside `withExclusiveTransactionAsync`. That's enough for one phone; sync later slots in behind the same functions.

## Course fetch and offline

1. **Search:** one Overpass query for `leisure=golf_course` ways and relations within 40 km of you (or of a Nominatim place match's center), returning **courses only** (`out tags bb`; Overpass gives `bb` or `center`, not both, and the box's middle is the center): no hole geometry and no hole count, which would need the area lookup that no longer works. The list shows OSM's `holes` tag when it has one; the exact hole count is worked out on save. Filters: drop courses named mini golf or driving range; merge polygons that share a name and whose boxes come within 50 m (Champions Run 11+7; Field Club's north/south halves have different names and stay apart). Nominatim is called on submit only (its policy bans type-ahead) with a real User-Agent, ≤ 1 request/s.
2. **Save (star or Download):** one Overpass query for every `golf=*` way, node **and relation**, plus every `leisure=golf_course` outline, in the course's bounding box padded by 100 m (`out geom`). Not `map_to_area`: way-derived area ids are gone since Overpass 0.7.57 and relation areas lag hours behind edits. Then pick what belongs to this course, on the phone:
   - **Outline** = the union of the course's merged polygons (outer rings minus inner rings).
   - **Holes first:** keep a `golf=hole` line when most of its length (over half) lies inside the outline.
   - **Then the rest:** keep a green, tee, fairway, bunker or water feature if its centroid lies inside the outline **or it comes within 30 m of a kept hole line** (any outline point within 30 m, or a hole's end inside it) (greens and tees often sit just past a loose outline). Anything else is dropped, so a neighbour such as Miracle Hill's driving range stays out.
   - **Slice 1 saves in one go:** one request, one parse, one transaction, one progress bar (fetching → reading → saving). A failure rolls back and the course simply isn't saved. Per-hole progress and resume ("Heights 7 of 18", `CourseSaveFail`) arrive with elevation, the first per-hole download: the geometry is already saved by then, so a stop mid-way keeps the map and yardages offline and only the remaining heights wait for signal (mock updated 2026-12-17 to say this).
   - Later slices add elevation profiles per hole (USGS EPQS points every ~10 yd along the hole line; Open-Meteo elevation outside the US) and the weather forecast.
3. **Refresh (later slice; a note, not slice-1 code):** starred courses re-fetch geometry on Wi-Fi when older than 30 days (replacing it only on a good parse, see above); weather when there's signal and the copy is over 1 h old. Offline, the screen shows the last forecast with its time.
4. **Map tiles are not cached** (Apple's satellite imagery can't be stored by us); the yardage screen works without them; the map screen says so when offline.

## Geometry (`src/geo/`, pure, tested)

Small functions on `[lon, lat]` arrays. Slice 1 needs only `distanceYd(a, b)` (haversine), `bearing(a, b)`, `pointInPolygon(p, poly)`, `greenForHoles` and `greenFCB` (all in `src/geo/geo.ts`); Slice 2 adds `pointAtYd`, `hazardsAlong` and `nextHoleAt` (see "Second slice"); `lieAt` waits for Mark ball.

**Holes are keyed by an index we assign** (1…n in play order), never by OSM `ref` alone: 27-hole courses and two-loop layouts repeat refs. Unique refs: sorted by ref, unnumbered holes last. Repeated refs: from the lowest-ref hole left, the loop is followed to the next ref whose tee end is nearest this green end (within 400 m), then again from the lowest-ref hole left.

**`greenForHoles(holes, greens)`** (all holes at once, so "claimed" is known): a hole line can be drawn tee→green or green→tee, so first find which end is the green end: the last point (OSM draws hole lines tee→green), unless the first point is on a green and the last isn't (tees aren't used: often only partly mapped, and the next hole's tee sits beside this green; the 1b fixtures check the convention). Then pick the green: (1) the green containing that end; (2) else the nearest green whose `ref` matches the hole, within 100 m; (3) else the nearest green within 50 m of that end that no other hole has claimed (keeps practice greens and a neighbour's green out). A shared double green may serve two holes. No green found = **hole not mapped** for that hole. A course with greens but no hole lines (Field Club) shows "not mapped" with tap-the-green yards from a later slice; slice 1 doesn't guess hole numbers.

**`greenFCB(you, green)`:** draw the line from you through the green's center (centroid). Center = distance to the centroid (if a concave green's centroid sits off the green, center is the middle of the green on your line instead). Front and back = the **first and last** places that line crosses the outline (so kidney greens with 4 crossings still give one front and one back). Front and back follow **your** line, not the hole line, so they change as you walk around the green; that's what a laser would say too. If you're on the green, show center only (front and back are hidden). Guaranteed: front ≤ center ≤ back.
The map rotates with the hole: `camera.heading = bearing(tee, green)`, `pitch 0`, set by `setCamera` on hole change (`heading` and MapKit `altitude` are in the react-native-maps Camera type; `mapType="satellite"`).

## Golf math (`src/golf/`, pure, tested)

- **Plays-like:** ported from the cheat-sheet artifact. Elevation 1 yd per 3 ft; wind 0.6 yd/mph headwind, 0.25 tailwind, 0.3 drift (the RoundWind numbers); toggles for flier, wet and slope. Club pick = nearest bag carry, partial wedges included.
- **WHS:** course handicap, playing handicap, strokes per hole from stroke index, net, Stableford, score differential, the "app estimate" (best 8 of 20; fewer-rounds table). Labelled unofficial.
- **Tee It Forward:** drive total × 28.
- **Strokes gained:** smooth curves fitted to Broadie 2012 Table B.1 (stored as coefficients + citation, not the table); putting = model + fitted three-putt curve, flagged approximate until checked against a second baseline.
- **Swing metrics:** from pose frames: key frames from the wrist path, tempo ratio, head and hip sway (hidden when the camera moved), spine-angle hold. Thresholds from the hand-made pro table.

## Outside sources

| Source | Called when | Cached | Notes |
|---|---|---|---|
| Overpass | search, save course | `course`, `course_geo` | ODbL attribution on map and Credits |
| Nominatim | search submit | no | policy: no type-ahead, ≤ 1 req/s, User-Agent |
| USGS EPQS / 3DEP | save course (US) | `elevation` | greens grid is step 6 |
| Open-Meteo forecast + elevation | save course, refresh with signal | `weather` | free for non-commercial use only |
| Apple Maps satellite | map screen | no (OS cache only) | attribution shown by MapKit |
| Garmin R10 CSV | user picks a file | rows saved as `range_shot` | headers unconfirmed: waiting on a real file |
| Toptracer bay photo | user picks photos | rows saved; photo not kept | `sd-vision.readText`; parser waits on a left-miss photo |

**Overpass load (seen 2026-12-17):** overpass-api.de answered a single small query with 502 "at capacity", saying the public endpoint is meant for browser and human-operated tools and heavy automated use should run its own instance. One query per golfer tap is human-paced, but the app must expect busy:
- **One config list of instances** (`src/sources/overpass.ts`): overpass-api.de first, then one other public instance (choose and test it in step 1; the reachable mirror is also how the fixtures get saved).
- **At most 3 tries in all**, waiting 2 s then 4 s, and a 60 s cap on the whole save. **Seen 2026-12-17 while saving the fixtures:** overpass-api.de answered 502 more often than not, maps.mail.ru often 504, kumi.systems and private.coffee returned no JSON; 3 of 6 queries needed a second or third round across all four instances, 20–60 s apart. So 60 s will often end in "busy". **Step 3 (2026-12-17):** kept at 60 s with a `shortcut:` comment; live runs took 48 s for a search and 38 s for a save fetch (both answered), and overpass-api.de answers 406 to a request without an app User-Agent. Revisit after the field test. The query carries `[timeout:50]`, and the fetch timeout is a little longer.
- "Busy, try again in a minute" is its own message, separate from "No internet". Never poll.
- A real User-Agent naming the app on every Overpass and Nominatim request (Nominatim requires one; check on a device that RN fetch on iOS really sends it).
- A self-hosted instance (or a small proxy with a cache) is the fix if the app gets real users; that comes with the later server.

**Open-Meteo is free for non-commercial use only.** Fine for the owner's own app; it becomes a real limit if a server ever calls it for many users from one address (paid plan or another source then).

Overpass can answer HTTP 200 with a `remark` and partial or no elements when a query times out: the parser treats that (and a missing `elements`) as an error, never as "no courses" or a short course. Only `type=multipolygon` relations are read as areas.

Every fetch goes through one `fetchJson(url, {timeout})` helper that returns a typed error (`offline | busy | timeout | http | parse`) so screens can show the "When something fails" states. No GolfKit, ever.

## `sd-vision` (local Expo module, Swift)

Two async functions, both on the phone, no network, nothing leaves the device:
- `readText(imageUri) → [{text, confidence, box}]`: Apple Vision text recognition, accurate mode. Boxes are returned so `toptracer.ts` can deskew and group rows.
- `poseFromVideo(videoUri, fps) → [{t, joints: {name: {x, y, conf}}}]`: reads frames from the recorded clip and runs body pose. **Decided 2026-12-17:** Apple Vision body pose first (no extra download). If a test on the owner's own swing clip shows it too jittery for head and hip sway, swap in Google's MediaPipe Pose Landmarker (official `MediaPipeTasksVision`, `.video` running mode, 33 landmarks) behind the same function; JS doesn't change.

Made with `npx create-expo-module --local sd-vision`.

## Open, to settle in the first slice

- Merging course polygons that are split up: test on Champions Run, Eagle Run and Indian Creek.
- Test course: **Miracle Hill** (owner, 2026-12-17). Other fixtures: Benson Park, Johnny Goodman.

## First slice: search → save a course → tee off → live front/center/back

**Done when:** on the owner's iPhone, **from a local Release build** (not Expo Go, see "Expo Go vs real builds"), at **Miracle Hill** (owner's pick, 2026-12-17): search "Miracle", save it, Tee off, walk, and the front/center/back yards match a laser **within about 5 yd** (phone GPS alone is off by 3–5 m, and the mapped green outline adds its own error); then airplane mode, close the app, reopen: the round resumes and the yards still work.

**In:** Play (search bar, starred courses, "You're at" card, resume card), Search, Course (name, holes, access, Saved · MB, Remove, Tee off: the tee picker, rating and weather come later), Round (hole header with arrows and picker, big F/C/B with the pin picked by tapping one, ✕ asks first). States: location off, weak GPS (± banner, also when Precise Location is off), away from the course, hole not mapped, save failed, busy, offline. Light theme only; the color tokens file already carries the dark table so turning it on later is a swap.
**Out (later slices):** tee sets and scoring (Hole done ends with only "next hole"), hole map, plays-like, wind, elevation, hazards, Mark ball, notes, bag, dark rounds.

### Steps (one small PR each, independent review on every one)

0. **Repo.** `npx create-expo-app` on SDK 58 (only the folders slice 1 uses), public `CodeMorrow/single-digit`, noreply commits. Copy in `docs/design.md` and `docs/architecture.md` (other planning docs are not in this repo). CI on Node 22: typecheck, lint, jest. Offer to add the project to johnmorrow.dev/now.
1. **Pure code first, no screens.** `src/geo/` (distanceYd, bearing, pointInPolygon, greenForHoles, greenFCB) and `src/sources/osm.ts` (build the two queries, parse Overpass JSON into courses and GeoJSON features, merge split courses, assign features to a course as in "Course fetch", drop mini golf and driving ranges). Also `src/round/yards.ts`: a pure function from (fix, hole, green, pin) to what the Round screen shows (yards, weak/away/stale flags), so the round logic is tested without a phone. Fixtures are saved once (through whichever Overpass instance answers) and committed with ODbL attribution: **Miracle Hill** (18 hole lines, 21 greens incl. practice greens; its separate "Miracle Hill Driving Range" polygon is tagged as a golf course with 0 holes, a ready test for the filter), Benson Park, Johnny Goodman, plus Champions Run (split 11+7) and Field Club (greens, no hole lines).
   Tests: (a) **made-up shapes with known answers**: a rectangular green, a point on its center line, a point off to the side, a point on the green, a kidney green with 4 crossings, a hole line drawn green→tee, and front ≤ center ≤ back for every case; (b) the fixtures: Miracle Hill keeps 18 holes and drops its driving range, every hole finds its own green and no practice green, Champions Run merges to 18, Field Club reads as not mapped. Values hand-checked against the satellite view are kept only as a regression guard.
2. **Data layer.** `SQLiteProvider` with `onInit` running the TS migrations keyed on `PRAGMA user_version`, each in a transaction with its version bump, WAL on, an error screen if it fails. Migration 001: `course_ref`, `course`, `course_geo`, `round` (with the partial unique index and the tee-off snapshot columns), `setting`; the rest arrive in later numbered migrations. IDs from `expo-crypto` `randomUUID()`, UTC ISO timestamps, `deleted_at` filtered in every read. The data layer emits its own change events. One test runs the migrations against an in-memory SQLite in Node through the same data-layer functions and checks: the second `playing` round is refused, soft-deleted rows don't come back, a re-run migration is a no-op.
3. **Search and save.** Search = one Overpass `around:` query from the GPS point (or a Nominatim place on submit) returning courses only (tags, bounds, center). Save = the padded bbox query from "Course fetch" above, assigned to the course, written in one transaction with one progress bar; creates or re-uses the `course_ref` row. Typed fetch errors map to the save-failed, busy and offline states.
4. **Round.** Tee off writes a `round` row (`status playing`, `course_ref` id, the tee-off snapshot, started_at, current hole, pin per hole as JSON) and opens `round/[id]`. Remove from phone is now blocked for that course.
   - **The screen is allowed to lock (owner decided 2026-12-17):** no keep-awake. You wake the phone to read the yards. `expo-location`: `requestForegroundPermissionsAsync`, then `watchPositionAsync({accuracy: Accuracy.High, distanceInterval: 1})` while the round screen is in front. Location stops while locked (foreground only); on `AppState` → active the app subscribes again, and until a fresh fix arrives the yards show as stale (muted). Battery: High, not BestForNavigation, over a ~4 h round.
   - **Fix quality:** weak GPS = accuracy over **12 m**, or a negative (invalid) accuracy, or iOS Precise Location turned off: yards are shown with the ± banner. **Stale** = last fix older than 10 s (standing still sends no updates at `distanceInterval: 1`, so this is judged by fix age, re-checked each second). Away = more than 1 mile outside the course's merged outline.
   - The When-In-Use location text is set through the expo-location config plugin in app.json.
   - Each fix runs `yards.ts` (→ `greenFCB`), with each hole's green found by `greenForHoles`. Hole changes only by arrows or the picker in this slice.
   - **Fix log:** every fix (lat, lon, accuracy, time, yards shown) is written to a JSON file during a round, with a way to add a laser reading. That file is the field-test record. *Built (step 4):* JSON lines, `fix-log-<round id>.jsonl` in the app's documents folder (one `{"kind":"fix"…}` or `{"kind":"laser","laserYd"…}` object per line); the Round screen's **Share fix log** sends it through the iOS share sheet (AirDrop, Files). Not shown in the Files app on purpose: that setting would expose the SQLite file too. The log is a GPS track of the walk, so `deleteRound` deletes it with the round (owner, 2026-12-17); until then it stays in Documents, which iPhone backups include.
5. **Field test** at Miracle Hill on the Release build, with a laser for a few checks per hole. Fix what's off. The round's fix log goes into `test/fixtures/` and **jest replays it through `yards.ts`**, so later slices test against the real walk, including its real weak and stale moments. The Xcode simulator's GPX replay has perfect accuracy, so it's for demos only.

## Second slice: hole map, tap to measure, hazards (planned 2026-12-17, while the field test waits for spring)

Finishes build-order step 1, "Course plus GPS". Planned before slice 1's walk, so its numbers (and slice 1's) may move after the walk. **The walk is done once, for both slices**, at whichever course the owner next plays (not necessarily Miracle Hill). If that course has no fixture yet, the field-test PR adds one and renames the course in slice 1's step 5.

**Done when:** on the walk:
- the map opens on every mapped hole, turned tee-to-green;
- a tapped point's "from you" matches a laser within about 5 yd;
- the hazard line on the yardage screen names the bunker or water you'd actually play over, with a reach and carry within about 5 yd of a laser;
- tapping the green moves the pin, and the big number follows it;
- a hole with no green mapped gets one tap and then shows yards;
- the hole moves on by itself at the next tee, never in the middle of a hole. Accepted: a tee within 25 m of the last green stays a hand change (see the pick below).

**In:** Hole map (`HoleMap` mock: satellite, you, pin, the 100 and 50 yd rings around the pin, tapped point with "from you · to pin", the hazard panel, attribution, offline note), hazards on the Round screen ("Bunker right · reach 138 · carry 152"), tap the green to set the pin, the `NotMapped` "tap the middle of the green" fix, courses with greens but no hole lines, automatic hole change.
**Out (later slices):** layup and plays-like (build-order step 2), Mark ball, Hole done scoring and the lie strip (step 3; `lieAt` waits for Mark ball), dark rounds, the map's Mark ball and Hole done buttons (drawn but hidden until step 3).

### Picks (owner OKed 2026-12-17)

- **Pin as a point.** Tapping the green stores the tapped point as that hole's pin. `Pin` widens to `'front' | 'center' | 'back' | LonLat`. `pins` is JSON text, so there's no migration, but `setPin` becomes `json_set(pins, ?, json(?))` with `JSON.stringify(pin)` (today it binds a plain string). Old string pins still read.
  - With a point pin, `toPin` is the distance to the point, **on the green too**. F/C/B still show from the green polygon, and none of the chips is selected.
- **Hazards = those along your line to the pin.**
  - **The pin point:** a point pin as stored, and the tap on a tap-only green. For F/C/B it's `pointAtYd(you, centroid, yd)`, with `yd` the front, center or back yards `greenFCB` gives, along the same line `greenFCB` draws. For a concave green, center is then the midpoint on that line, as in `greenFCB`.
  - **Which hazards count:** a bunker or water polygon counts if the segment from you to 20 yd past the pin crosses its outer ring, or if any **edge** of the outer ring comes within **20 yd** of that segment (edges, as `distanceToPolygonM` measures, so long edges aren't missed).
  - **Islands:** inner rings are ignored. The outer ring alone decides crossing, reach and carry.
  - **Reach and carry** = the smallest and largest projection onto the line of the outer ring's points **that lie within the 20 yd corridor**, plus the line's crossing points, in yd from you, clamped at 0. That way a lake that wraps around doesn't overstate the carry. Standing in the hazard gives reach 0.
  - **Dropped:** a hazard whose carry is 0 (behind you), or whose reach is more than 20 yd past the pin (its edge can still be within 20 yd of the line's end). When you're on the green, no hazards are worked out.
  - **Side:** the sign of the cross product of you→pin and you→centroid, in a local east/north plane: positive = left. "In the way" when the segment crosses it, and the screen then says "in the way" instead of left or right.
  - **Shown:** the Round screen shows the **one** with the nearest reach (water first when the reach is equal). The map panel lists them all.
- **Auto hole change.** A hole's **tee end** = the end of its hole line that isn't the green end (`greenEnd` already handles lines drawn backwards).
  - **When it moves:** from hole N to N+1 only when a fix is within **25 m** of N+1's tee end, or inside a tee polygon that is within 25 m of that end. The fix has to be good: the caller passes only fixes `roundYards` marks neither weak nor stale, and `nextHoleAt` takes just the point.
  - **Never:** backwards, skipping a hole, or off the last hole. Never within **2 minutes** of the golfer picking a hole by hand. That hold is not part of `nextHoleAt`, which stays pure. The round screen keeps `lastHandAt` in memory and skips the call while `canAutoChange(now, lastHandAt)` (in `src/round/`) is false. After a restart there's no hold.
  - **Off for a pair of holes** when N+1 has no hole line, hole N has no mapped green polygon (a `green_tap` doesn't count, so the rule stays pure geometry), or N+1's tee end is within 25 m of hole N's green. Those changes stay by hand (accepted). Arrows and the picker stay.
- **Tap the green on an unmapped hole.** The tap is the golfer's own data: new table **`green_tap`** (UUID, `course_ref_id`, `hole_index`, lon, lat, the usual timestamps, `deleted_at`), migration 002.
  - **The tap and a green polygon:** if a mapped green polygon contains the tap, that polygon becomes the hole's green, with full F/C/B, and taps on it set the pin as on any mapped hole.
  - **A tap-only green:** otherwise the tap alone is the green. `roundYards` takes `green?: Polygon | LonLat` and returns `source: 'polygon' | 'tap'`. A tap-only green gives center only (the distance to the tap, labelled "your tap"). It's never "on the green", and it has no F/C/B chips: the tap is the pin. On its map, a tap always measures. A **Move green** pill is the only way to tap the green again.
  - **Refresh:** it survives a wiped cache and a refresh. Accepted: a refresh that renumbers holes leaves a tap on the wrong hole (rare; the golfer taps again).
- **Courses with greens but no hole lines (Field Club).** The hole list is a placeholder, built **when the course is read** (the course hook), not at parse time, so courses already saved get it too: `n` holes from OSM's `holes` tag, else 18 (Field Club has no `holes` tag), each with an index, `line: []` and no green. Every hole starts as not mapped, and pars are unknown. The arrows and the picker work. With no hole lines, the map turns north-up on the course outline until a green is tapped, then centers on it. Auto change is off.

### Slice 2 steps (one small PR each, independent review on every one)

1. **Pure code for the map and hazards.** In `src/geo/`: `pointAtYd(from, to, yd)` (the pin point for F/C/B), the segment-to-ring-edge distance and the segment/ring crossing points (today's `segDistance` is private and point-only), and `hazardsAlong(you, pin, hazards)` → `{id, kind, side, reachYd, carryYd, inTheWay}[]`. Tests: made-up shapes with known answers, including:
   - a bunker straddling the line, one off to the right, one with only a long edge near the line, and one behind you;
   - one 15 yd past the pin and one 30 yd past it;
   - you standing in a bunker;
   - water and a bunker at the same reach;
   - water with an island under the line;
   - a lake that wraps around the line, so its far points lie outside the corridor.
2. **Hole map, read only.** Install react-native-maps with `npx expo install`, after checking its SDK 58 page and Context7 (it runs in Expo Go).
   - `round/[id]/map.tsx`: `mapType="satellite"`, with the camera set by `setCamera` on hole change (heading = `bearing(tee end, green end)`, pitch 0).
   - It shows you, the pin, the 100/50 yd rings around the pin, the "© OpenStreetMap contributors" pill and the offline note (tiles aren't cached).
   - The Round screen's Map button opens it. The map screen holds no math: it calls `src/geo/`.
3. **Point pin.** `Pin` widened, `setPin` with `json(?)`, `roundYards`' point-pin rule (pick above), and the chips with none selected. Tests: a point pin on and off the green, and string pins unchanged (data test and the slice 1 replay test).
4. **Tap to measure and tap the green.** On the map, a tap inside the hole's green sets the point pin. Any other tap places the measured point ("83 from you · 78 to pin"); tapping it again clears it.
5. **Hazards.** The Round screen line and the map panel, from `hazardsAlong`. Nothing shows when no hazard is in play, or on the green. Fixture test: Miracle Hill hole 5 (ref 5), from its tee end, lists its one greenside bunker on the right. That comes from the fixture, read as drawn tee→green; check it against the satellite view in this step.
6. **`green_tap` data.** Migration 002, with a partial unique index on `(course_ref_id, hole_index) WHERE deleted_at IS NULL`, and the data-layer functions. A re-tap soft-deletes the old row and inserts the new one in **one transaction** (the unique index needs that order). The migration test covers a re-tap.
7. **Tap the green on unmapped holes.** The `NotMapped` button opens the map, the first tap saves the green, then `roundYards` uses `green?: Polygon | LonLat` and `source`, and the map gets the Move green pill. Each `fix` line in the fix log also carries `green: "polygon" | "tap"`, and the tap point when it's a tap, so the replay can rebuild tap-only holes. Tests: a tap-only green gives center only, never on the green; a tap inside a mapped green polygon gives full F/C/B.
8. **Courses with no hole lines.** The placeholder hole list (built when the course is read, `line: []`), arrows and picker, pars unknown, and the north-up map. Field Club test: 18 holes, all not mapped (18 is the placeholder, stated in the test), and a tap inside a mapped green gives F/C/B.
9. **Auto hole change.** `nextHoleAt(at, current, holes, tees, greens)` in `src/geo/` with its tests, on Miracle Hill:
   - with `current = N-1`, N's tee end moves you to N;
   - no hole's green end moves you on;
   - the last hole never moves;
   - `canAutoChange` is false for 2 minutes after a hand pick, then true;
   - the holes whose next tee is within 25 m of the green (hand-only) are listed in the test.

   It's wired in the round screen on each fix that's neither weak nor stale. The fix log gets a `{"kind":"hole","from","to","by":"auto"|"hand","t"}` line for every change.
10. **Field test**, the same walk as slice 1's step 5 (see above); docs and fixtures only. The slice 1 replay skips every line that isn't `fix` or `laser`, and the replay checks each auto `hole` line against `nextHoleAt`.

### Numbers picked here (Claude's, to check on the course)
40 km search radius; 12 m weak-GPS cutoff; 10 s stale fix; 1 mile "away"; 30 m feature buffer around hole lines; 50 m merge gap for split courses; 400 m hop between holes of a loop; 50 m nearest-green search; 100 m ref-match limit; ~5 yd pass vs a laser; 12 h stale playing round; 3 tries / 60 s on Overpass. Slice 2: 20 yd hazard corridor (and 20 yd past the pin); 25 m from the next tee to change holes; 25 m tee-to-green gap for back-to-back holes; 2 min hold after a hand-picked hole. Later slices: refresh starred geometry after 30 days on Wi-Fi; 1 h weather age.
