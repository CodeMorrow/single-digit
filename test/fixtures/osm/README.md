# OpenStreetMap fixtures

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright

Saved 2026-12-17 through public Overpass instances (overpass-api.de and maps.mail.ru; `osm3s.timestamp_osm_base` in each file is the data's date). The only change from the raw responses: each way's `nodes` id list was removed (unused, and about a third of the size).

- `search.json`: `searchQuery([-95.9345, 41.2565], 40000)`, every golf course within 40 km of downtown Omaha.
- `<course>.json`: `saveQuery(bounds)` for the course's merged box from `search.json`, padded by 100 m:
  - `miracle-hill`: way 177417710 (its "Miracle Hill Driving Range", way 565151631, sits inside the box)
  - `benson-park`: way 186260134 (a separate "Driving Range" outline sits inside the box)
  - `johnny-goodman`: way 184258394
  - `champions-run`: ways 183501579 + 183502303 (split in two; the box also catches part of Eagle Run, way 183655347)
  - `field-club`: ways 186579161 (north) + 186579720 (south); greens but no hole lines

Refresh only on purpose: tests check counts and shapes that a mapper's edit can change.
