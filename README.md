# Single Digit

An offline-first golf caddie for iPhone, built with Expo. Front, center and back yards from your phone's GPS, plays-like distances, a fast scorecard, range logging and on-phone swing checks. Everything stays on the phone, and the course data is free and open: OpenStreetMap for hole maps, USGS for US elevation.

Status: in progress (search a course, save it for offline, tee off, live front/center/back yards, hole map with tap-to-measure and pin, hazards, plays-like yards from US elevation, handicap index and drive distance settings, your bag of clubs and a club suggestion on the yardage screen, Mark ball with shot yards, Change club, Undo and lie, marked shots on Hole done, each club's number and "Most land" from your shots, tee sets, tee choice with strokes for the day, net and Stableford scoring, score differentials and an unofficial app estimate on Past rounds).

## Run it

Needs Node 22 (`.nvmrc`). Desk work runs in Expo Go (SDK 58) on an iPhone; on the course the app runs from a local Release build (`npx expo run:ios --configuration Release --device`).

```sh
npm ci
npx expo start
```

Checks, as CI runs them:

```sh
npm run typecheck && npm run lint && npm test
```

## Data

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). US elevation from USGS 3DEP. Satellite imagery from Apple Maps.
