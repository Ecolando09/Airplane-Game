# 11 · Real airports (follows plan 10), and the DIA concourse train

Owner request 2026-12-04: put every airport element where it really is, make the
airport's buildings look like the real ones, and add DIA's concourse train you can ride.

## Data

- `tools/fetch_airport.py <city>`: Overture `base/infrastructure`, `buildings/building` and
  `buildings/building_part` within `airportRadius` (default 5 km) of the runway, into
  `tools/data/<city>/airport-*.parquet` (not in git).
- `tools/build_airport.py <city>`: writes `public/cities/<city>-airport.json` in the city's
  local metres (same projection as `build_city.py`):
  - `runways` (all of them), `taxiways` (centrelines, width), `aprons` (outlines),
    `helipads`, `masts` (floodlight towers), `tanks`, `boundary` (aerodrome);
  - `buildings`: real footprints inside the aerodrome with `kind`
    (terminal, concourse, hangar, garage, hotel, fire, tower, cargo, other), height, name,
    `style` (roof style: tent, vault, dome, curved, flat; per-building overrides in the city
    config `airportStyles`);
  - `gates` → `stands`: from each real gate point, the nearest terminal or concourse wall,
    the jet parked nose-in 21 m out from it, facing the wall; `bridges` (real jet bridges);
  - `walkin`: the rectangle inside the gate-richest building where the game's walk-in
    terminal goes (centre, axis, length, depth, which long side is airside), and that
    building's footprint minus the rectangle;
  - `tower`: from the map where it exists (Changi, Hong Kong), else `airportTower` in the
    city config, else a spot chosen near the terminal;
  - `train` (DIA): the stations along the underground line (Jeppesen Terminal, A, B, C).
- Map buildings that are rebuilt as airport buildings are left out by the World but keep
  their numbers (as in plan 10), so rooms stay in step with older versions.

## Game

- Pavement is draped on the ground (taxiway ribbons, tessellated aprons, extra runways)
  with yellow centrelines; planes roll freely on it (`world.isOnPavement`).
- Buildings are extruded from their real outlines with an architecture per kind and style:
  glass curtain walls and mullions for terminals and concourses, DIA's white tent peaks,
  barrel vaults, arched hangars with big doors, layered parking garages, a hotel tower.
- Jets at real stands (static ones in a few airline colours; boardable ones at the
  walk-in's gates); real jet bridges drawn as one merged mesh, the walk-in's own animated.
- The walk-in terminal (plan 10 part C) sits in the real building; its interior is the
  same, scaled to the building's depth. The airliner's taxi route is found over the real
  taxiway network (shortest path from the stand to a hold point by the runway's start).
- DIA train: a tunnel and a train under the real line; a station entrance at the
  Jeppesen Terminal curb and at each concourse, and a platform inside the walk-in;
  "🚆 TRAIN to …" rides it (a Mini robot fits; a bigger one shrinks to ride).
