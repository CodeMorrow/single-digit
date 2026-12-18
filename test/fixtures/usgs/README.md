# USGS fixtures

USGS 3D Elevation Program (3DEP) data, public domain: https://www.usgs.gov/3d-elevation-program

- `miracle-hill-5.json`: the raw answer of `getSamples` (3DEPElevation ImageServer, POST, multipoint, `returnFirstValueOnly=true`, `f=json`) on 2026-12-17 for `heightGridPoints(hole.line, green)` of Miracle Hill hole 5, built from `../osm/miracle-hill.json`. 330 points, all 1 m lidar, 316.8–322.4 m. Re-record if the OSM fixture or the grid rules change.
