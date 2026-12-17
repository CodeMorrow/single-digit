# PRD: Golf Performance Tracker

**Author:** John Morrow (product owner) + Claude (drafting)
**Status:** Draft v1.0
**Target build method:** Claude Code handoff, PWA architecture (installable, offline-capable)

---

## 1. Vision & Problem Statement

Golfers make club and strategy decisions on the course with incomplete data. Most players don't actually know their real-world carry and total distances per club, so they guess. That guessing shows up as fat-sided misses, short-sided chips, and wasted shots.

This app is a single source of truth for a golfer's game: what's in the bag, how far each club actually goes (not the number on the shaft), how each round went, and what practice at the range is doing to move those numbers. The goal is simple: fewer guesses on the course, more informed decisions, and a visible feedback loop between range work and scores.

## 2. Goals

**Primary goals**
- Track club-by-club real distances (carry + total) with enough round/range data to trust the numbers
- Log full rounds (score, strokes gained proxies, key stats) with minimal friction, ideally live on-course
- Log range sessions and connect them to distance-gapping insights
- Surface actionable insight: gapping issues, strengths/weaknesses, trend over time

**Secondary goals**
- Build a bag management system (clubs in the bag, lofts, specs, swap history)
- Course-specific data over time (how you play a given course, hole-by-hole tendencies)
- Give the user a "what should I hit" answer quickly on the course

**Non-goals (v1)**
- Full swing analysis / video or launch monitor integration
- Social features, leaderboards, or multiplayer
- Handicap-official GHIN submission (may reference USGA handicap math but not certify)

## 3. Success Metrics

- User logs at least 1 round or range session per week within first 60 days
- After 10 rounds logged, club distance confidence intervals are tight enough to be usable (defined in section 6)
- User reports (self-assessed) improved club selection decisions on-course
- Time to log a full 18-hole round is under 3 minutes of total active input

## 4. Target User / Persona

**Primary persona: "The Improving Mid-Handicapper"**
- Handicap roughly 10-20, plays 1-3 times per week in season
- Practices with some structure, wants data to guide practice, not just vibes
- Comfortable with a phone on the course, wants speed over depth of input
- Motivated by seeing trend lines and having a real answer to "what's my 150 club"

This matches the profile of someone actively building a fitness/performance system around their golf game (structured, data-driven, wants the tool to remove guesswork rather than add friction).

## 5. Core Features

### 5.1 Bag Management
- Add/edit clubs: type (driver, wood, hybrid, iron, wedge, putter), brand, model, loft, shaft, date added
- Mark active bag vs. retired/testing clubs
- Quick view: "my bag" as an ordered list by distance, gapping shown visually (see 5.3)
- Swap history log (useful context when distance data suddenly changes)

### 5.2 Round Tracking
- Start a round: select course (or add new), tees played, date, weather (optional)
- Hole-by-hole entry: score, fairway hit (Y/N or left/right miss), GIR (Y/N), putts, penalty strokes
- Optional: club used off the tee, club used into the green, approach distance
- Post-round summary: score, key stats (FIR%, GIR%, putts/round, scrambling%), auto-saved to history
- Fast-entry mode: big tap targets, minimal typing, designed for one-handed use on a cart or between shots
- Manual "add past round" for backfilling history

### 5.3 Club Distance Tracking & Gapping
- Every approach shot logged (from a round or range session) with club + distance feeds a per-club distance model
- Per club: average carry, average total, std deviation, shot count, last updated
- Confidence indicator per club (e.g., "low data" under 5 shots, "reliable" over 15 shots)
- Gapping view: visual chart of all clubs in order with distance gaps flagged (any gap over ~15 yards highlighted)
- "What's my club" quick tool: input target yardage, get ranked club suggestions with confidence level

### 5.4 Range Session Logging
- Start a session: date, location, duration, focus area (optional tag: full swing, wedges, putting, etc.)
- Log shots by club with distance and quality/dispersion note (optional: on-target, left, right, fat, thin)
- Session summary: shots per club, average distance, session notes
- Range data feeds the same per-club distance model as round data, tagged by source so the user can filter "range only" vs "course only" vs "combined" in analytics

### 5.5 Course Management
- Course database: name, location, tees/yardages, par per hole
- User can add custom courses not in a public database (manual entry)
- Per-course history: rounds played, average score, best score, notable trends (e.g., "you 3-putt hole 14 often")

### 5.6 Insights Dashboard
- Score trend over time (line chart)
- Key stats trend: FIR%, GIR%, putts/round, scrambling%
- Club distance trend per club (is the 7-iron gaining or losing yardage over the season)
- Strengths/weaknesses summary (auto-generated from stats: e.g., "putting is costing you strokes relative to ball-striking")
- Practice recommendation nudges (e.g., "wedge gapping has a gap at 70-90 yards, consider range focus")

### 5.7 On-Course Quick Tools
- "What's my club" calculator (ties to 5.3)
- Simple digital scorecard as fallback/primary input
- Wind/elevation adjustment note field (manual entry, not automated calculation in v1)

## 6. Data Confidence Model

To avoid giving false precision, each club's distance data carries a confidence tier:

| Shots logged | Confidence tier | UI treatment |
|---|---|---|
| 0-4 | Insufficient | Grayed out, "log more shots" prompt |
| 5-14 | Low | Shown with a caution indicator |
| 15-29 | Moderate | Shown normally |
| 30+ | High | Shown with a confidence badge |

Outlier shots (more than 2.5 standard deviations from the club's current average) are flagged for user review rather than silently included, so a shanked wedge doesn't quietly wreck the average.

## 7. Data Model (entities)

- **User**: profile, handicap (self-reported or calculated), preferences
- **Club**: id, type, brand, model, loft, shaft, status (active/retired), date_added
- **Course**: id, name, location, tees[], holes[] (par, yardage per tee)
- **Round**: id, course_id, date, tees_played, weather, holes[] (score, FIR, GIR, putts, penalties), summary_stats
- **Shot**: id, source (round_id or range_session_id), club_id, distance_carry, distance_total, quality_note, timestamp
- **RangeSession**: id, date, location, duration, focus_tag, shots[]
- **ClubDistanceProfile**: derived/computed per club_id: avg_carry, avg_total, std_dev, shot_count, confidence_tier, last_updated

## 8. UX/UI Principles

- **Speed over completeness on-course.** Every on-course screen should be usable one-handed in under 10 seconds per input.
- **Big tap targets, minimal typing.** Use steppers, sliders, and pickers instead of keyboards wherever possible.
- **Progressive disclosure.** Simple scorecard entry by default, with optional deeper stat entry (approach distance, club used) available but never required.
- **Trustworthy data, not fake precision.** Confidence indicators are visible wherever a distance number is shown so the user never over-trusts a 2-shot sample.
- **Golf-appropriate visual language.** Clean, high-contrast for outdoor sunlight readability. Avoid dense data tables on mobile in favor of charts and cards.

### Key Screens
1. Home dashboard (score trend, quick actions: start round, start range session, view bag)
2. Bag view (club list, gapping chart)
3. Active round entry (hole-by-hole fast entry)
4. Active range session entry (club-by-club shot logging)
5. Round history / round detail
6. Club distance detail (per-club chart, shot log, confidence tier)
7. Insights dashboard (trends, strengths/weaknesses)
8. Course management (add/edit course, course history)

## 9. Technical Architecture

- **Platform:** Progressive Web App, installable, offline-capable (mirrors the architecture approach already validated for Clubhouse Tracker)
- **Offline-first:** Round and range entry must work with no signal (course cell coverage is often poor); sync to storage when back online
- **Storage:** Local-first data store with sync layer, structured around the entity model in section 7
- **Charts:** Lightweight charting library for trend and gapping visualizations
- **No external integrations required for v1** (GPS rangefinder, launch monitor, GHIN sync are v2+ considerations, not blockers)

## 10. Non-Functional Requirements

- Round entry screen must load and be interactive in under 1 second
- App must be fully usable outdoors in direct sunlight (high contrast mode/theme)
- All round and range data must persist locally even with zero connectivity
- Data export (CSV/JSON) available so the user is never locked in

## 11. Phased Roadmap

**Phase 1 (MVP)**
- Bag management
- Round tracking (fast-entry scorecard)
- Manual shot logging tied to clubs (round + range)
- Basic club distance averages (no confidence tiers yet)
- Round history list

**Phase 2**
- Confidence tier model
- Gapping visualization + "what's my club" tool
- Range session mode as distinct flow
- Insights dashboard v1 (score and stat trends)

**Phase 3**
- Course management with per-course history
- Strengths/weaknesses auto-summary
- Practice recommendation nudges
- Data export

**Phase 4 (stretch)**
- GPS rangefinder integration for automatic distance capture
- Launch monitor import (e.g., CSV import from common devices)
- Weather-adjusted distance modeling

## 12. Open Questions / Assumptions

- **Assumption:** This is a standalone golf performance app, separate from the Clubhouse Tracker fitness/golf-phase system already in development. If the intent is actually to fold this into Clubhouse Tracker as a module, the data model and navigation should be merged rather than built as a second app.
- Should handicap be calculated in-app (USGA formula) or left as a manual field in v1?
- Should range session shot entry support batch logging (e.g., "hit 10 balls with 7-iron, avg 155") instead of shot-by-shot, to reduce friction?
- Public course database (name/tees/par) vs. fully manual entry only in v1, given no external API in scope yet

