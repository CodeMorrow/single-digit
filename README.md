# Single Digit

An offline-first golf caddie for iPhone, built with Expo. Front, center and back yards from your phone's GPS, plays-like distances, a fast scorecard, range logging and on-phone swing checks. Everything stays on the phone, and the course data is free and open: OpenStreetMap for hole maps, USGS and Open-Meteo for elevation and weather.

Status: first slice in progress (search a course, save it for offline, tee off, live front/center/back yards). See [docs/architecture.md](docs/architecture.md).

## Run it

Needs Node 22 (`.nvmrc`). Desk work runs in Expo Go (SDK 58) on an iPhone; on the course the app runs from a local Release build (`npx expo run:ios --configuration Release --device`), see [docs/architecture.md](docs/architecture.md) › "Expo Go vs real builds".

```sh
npm ci
npx expo start
```

Checks, as CI runs them:

```sh
npm run typecheck && npm run lint && npm test
```

## Docs

- [docs/architecture.md](docs/architecture.md): stack, folders, data layer, course fetch, geometry, the first slice
- [docs/design.md](docs/design.md): colors, type, components, screen patterns, data and storage rules
- [docs/prd.md](docs/prd.md): the original product brief (it planned a PWA; the app is native Expo instead)
- [docs/handoff.md](docs/handoff.md): planning log and decisions, newest first

## Data

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). Weather and elevation outside the US from Open-Meteo; US elevation from USGS 3DEP. Satellite imagery from Apple Maps.
