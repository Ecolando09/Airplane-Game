# Lego Sky: plans for the next build session

Written 2026-11-11 for whoever (person or AI) does the building. Two projects:

1. **PSG1 version**: get the game running on the Play Solana PSG1 handheld.
   - `01-psg1-research.md`: what is known about the device, with how reliable each fact is.
   - `02-psg1-port-plan.md`: the step-by-step plan (screen layout, controls, app, performance, store).
   - `04-playsolana-extension-plan.md`: explore the PlaySolana extension, then build the PSG1 version with it.
2. **Robot fixes**: four changes to robot mode.
   - `03-robot-fixes-plan.md`: potty breaks optional, driving supersized cars, jetpack flight, invisible blockers.

## Status (updated 2026-11-11)

| Plan | Status |
|---|---|
| `03` sections 1 to 3 (potty, driving, jetpack) | **Done** (commit 4b09bb2). Tests: `tools/tests/robot.mjs` |
| `03` section 4 (invisible blockers) | **Done** (be7e96f). Tests: `tools/tests/blockers.mjs`. Collision view: backquote key or `?debug=colliders` |
| PSG1 app (`02` Phases 1 to 5) | **Done**. The PSG1 app carries the whole game (all nine cities) and plays with no internet; when online it also gets multiplayer rooms and leaderboards from play.latlas.lol. PSG1 code is only in the app's build (`npm run build:psg1`), not on the website. The server builds `/opt/latlas-play/apk/lego-sky-psg1.apk` on each deploy (not published on the site). Tests: `npm run build:psg1 && node tools/tests/psg1.mjs` (loads the game the way the app does, offline) |
| PSG1 in its browser | **On** (owner's choice while the app can't be installed by ADB): on play.latlas.lol, using the PSG1's built-in controller (`psg1_gamepad`) switches to PSG1 mode. Nobody else sees it. Tests: `tools/tests/gamepad.mjs` |
| `02` Phase 0 device check | The check page is inside the PSG1 app (Menu → Settings → Device check). The checks on the PSG1 itself still need the owner |
| `04` Part A (explore the extension) | **Done** in a desktop session: `psg1-extension-notes.md`. Recommends the plain Android app (Track 2), which is what was built. Key facts: no L2/R2 triggers (throttle moved to the sticks); which code the A button sends is still to be checked with the device check page |
| `04` Track 1 (Unity shell) | Skipped for now, per Part A's recommendation |
| `05` Multiplayer plan (Notion) | **Built, all 8 steps** (commits 947471a to 456f0cf): host and 30 s countdown started from 🎮 inside the game, same start line, server clock and results, trophies, rematch; Sky Race, Rampage Battle, Infection Tag, Potty Time, Keg Rush, Landing Contest, Car Toss; shared world (objects, throws, driving, robot actions, late-join catch-up, same traffic); get in cars, boats and parked planes; detailed vehicles; emotes, horn, ping, teleport, high-five, shoving; formation trails; carrying friends; "Pilot" players asked for a name. Player-to-player growing (1e) left out on the owner's choice. Tests: `tools/tests/{roomgame,sharedworld,friends,traffic,roomgames2,roomgames3,formation}.mjs` |
| `06` Two-device test (Notion) | Runs in the Claude desktop app on the owner's computer (Chrome + PSG1). Helper: `tools/psg1/cdp.cjs` |
| `02` Phase 6 (store listing) | Not started (only if a store listing is wanted) |
| `07` Giant squid | **Built, all 9 steps** (2026-11-15): squids in every city's deep water (three in SF, Hong Kong, Tokyo, Singapore; one elsewhere), the struggle for every vehicle, fighting and feeding, rooms (the relay runs `src/squidbrain.js`), watermelons (Z, 🍉 chip, phone 🍉, L1 prompt), Squid Ink paint, Squid Hunt solo and in rooms, Settings → Sea monster, a deep navy on-screen marker. Open questions took the defaults (melons only affect the squid; Squid Hunt 4 minutes). **Made harder (2026-11-15, owner's son):** 20 health (was 6), Squid Hunt boss 45 solo / 20 + 14 per player in rooms; reaches 95 m out and 75 m up (was 60 / 45), notices you at 220 m; hit it and it strikes back from up to 130 m with a 0.8 s warning; after a melon stun, melons can't stun it again for 12 s; below half health it winds up faster. Rules test: `tools/tests/squidrules.mjs`. The relay's `SQUID_TEST_HEALTH` is for tests only. Tests: `tools/tests/squid.mjs` (solo, all parts), `tools/tests/squidroom.mjs` (two browsers + relay), `tools/tests/squidshot.mjs` (screenshots). Run a relay test beside an already-running relay with `RELAY_PORT=8790` and a preview started with the same `RELAY_PORT` |
| Owner requests 2026-11-15 | Potty pop-up off for everyone (Settings can turn it back on); high-fives removed; friends' cars crash into each other in rooms (`tools/tests/carcrash.mjs`). Denver from DIA: done. Denver's map rebuilt (51 x 24 km, out to DIA); runway starts are on DIA runway 7/25 (it was named 8/26 until plan 10) (`tools/tests/dia.mjs`). Building and tree chunks past the fog are no longer drawn on any device (`World.cullFar`), so the bigger Denver draws fewer objects than the old map did, and Hong Kong is cheaper too |
| `08` Part C (paint jobs) | **Done** (2026-11-15): Red-Orange and Rainbow, free from the start; rainbow bands drift (still on the PSG1 and Low); friends see your paint job in rooms (`paint` in the state message). The shuttle robot's red now takes paint. Tests: `tools/tests/paints.mjs` |
| Ice cream truck (owner request 2026-11-15) | **Done**: lights (pastel roof bulbs) and music, switched like a police car's lights and siren (buttons, O and U, the D-pad); friends see and hear them. Tests: `tools/tests/icecream.mjs` (and `emergency.mjs` still passes) |
| `08` Part A (a robot per vehicle) | **Done**: one skeleton, a kit per vehicle in `src/robot.js` (`KITS`), parts swing out at the end of the change (`setUnfold`); a taken parked plane's robot is the bush-plane robot in its colour. Height, collision and the returned fields unchanged. Tests: `tools/tests/robotkits.mjs` plus `robot`, `growth`, `tinyrobot`, `toilet`, `gamepad` |
| `08` Part B (the Batmobile) | **Done**: a fourth vehicle (menu cards now two rows of two). The transform button cycles car → flying car → robot → car (a robot in the air becomes the flying car). Car: `src/cardrive.js` (about 160 mph, handbrake, bounces off buildings, shoves traffic and loose things, sinks in water); model `src/batmobile.js`; its own dashboard (FORM: CAR / FLIGHT); friends see the form (`form` in the state message). Room races and contests use the flying car; the squid ignores the car. Owner questions took the defaults. The name lives in `VEHICLE_NAMES` only. Tests: `tools/tests/batmobile.mjs` |
| `09` Sounds (police siren, ice cream truck songs) | **Done** (2026-11-19; the owner listened and approved): part A a quick "wee-woo" police siren (ambulance and fire truck unchanged); part B three songs for the truck (Sprinkles, Pop Goes the Weasel, The Entertainer) as music-box notes scheduled on the audio clock, a Song button (J; D-pad right on a controller steps off, 1, 2, 3), the last pick remembered, friends hear the same song (`ride.em` bits 2-3). Owner questions took the defaults. Tests: `tools/tests/icecream.mjs` (includes a frame-rate timing check), plus `emergency`, `gamepad`, `psg1` |
| Phone app offline (owner request 2026-11-19) | **Done**: the phone app (version 1.2) carries a copy of the game (`npm run build:app`, dist-app/, all cities, touch controls) and opens it when play.latlas.lol can't be reached; online it shows the live site as before. The server rebuilds the phone app whenever the game changes (it is about 140 MB bigger). The offline copy keeps its own logbook and settings (a different address from the website). Tests: `tools/tests/appoffline.mjs`; the app code is compiled against the Android 14 jar; the APK itself is built on the server |
| `10` Airports (Notion) | **Built: parts S, 0, A, B, C, D** (2026-12-01; E and F not started, as the plan says to ask first). **S:** six cities moved to their region's main airport (GSP, Lambert, SFO, Changi, Chek Lap Kok, Aspen); five maps rebuilt from Overture `2026-11-18.0` (the oldest release still online; `fetch_data.py` now defaults to it); SF and St. Louis allow 236k / 240k buildings so neighbourhoods don't thin out; the runway is always dry (a creek runs under Lambert's); the Ring Race starts over downtown when the airport is over 10 km out; Denver's runway renamed 7/25. **0:** `src/airport.js` picks and flattens a site beside the runway (`AIRPORTS` table: tier and side per city); buildings and trees on it are left out but keep their numbers, and the map's objects are placed exactly as before (`World.legacy`), so rooms stay in step with older builds (`tools/tests/idsnapshot.mjs`). **A:** taxiway, connectors with hold-short bars and widened corners, apron, terminal (curved roof, name, sliding doors), jet bridges, tower, hangars, fuel farm, fire station, helipads, car park, signs, airfield lights at night; jets at every stand, tugs, pushback tractors, stairs trucks; planes roll freely on pavement; the airport never falls down; hidden in Google 3D. **B:** parked helicopters on the airport's pads, a medical one by each hospital pad, a news one at Denver's 9NEWS pad; `enterParkedAircraft` flies them with the copter's controls. **C:** Mini robot size (⅛, `0.125`); the terminal's inside (check-in hall, security with two lanes, concourse, gates; inner walls to the roof, doors a ¼× robot can't fit through); "GO MINI" by the doors; the trip (`src/trip.js`: suitcase, ticket, bag drop, scan, arch with a wand one time in three, gate, jet bridge) with the boarding-pass strip and green floor arrows; can't grow or change back inside; the camera stays in the room. **D:** the airliner (`src/airliner.js`, its own `tune` in `Flight`; other vehicles unchanged): pushback (scripted), taxi with green arrows, hold short, tower clearance, line up, takeoff with a star rating, wheels fold away; unlocked in the vehicle menu after the first takeoff; logbook counts trips and takeoffs; friends see it. Owner questions took the defaults. Not done: an airliner dashboard panel (it uses the shuttle's), the minimap taxi line, a replacement jet appearing at a gate, the Carbondale photo has hazy cloud patches east of the old map edge. Tests: `tools/tests/{airportswitch,airport,idsnapshot,airportheli,mini,trip,airliner,airportroom,shots-airport}.mjs` |

Run all tests: `npx vite build && node tools/tests/robot.mjs && node tools/tests/blockers.mjs && npm run build:psg1 && node tools/tests/psg1.mjs`

## Recommended order

1. Robot fixes 1 to 3 (potty, driving, jetpack). Small, independent, testable without the device.
2. Robot fix 4 (invisible blockers). Start with the debug view; ask the owner which city and look they were in.
3. Explore the PlaySolana extension (`04` Part A). Must run in the Claude desktop app on the owner's computer.
4. PSG1 Phase 0 (check the device). Needs the owner and the PSG1.
5. Build the PSG1 version: `04` Track 1 together with `02` Phases 1, 2 and 4.
6. `02` Phases 5 and 6 only if a store listing is wanted.

## Questions for the owner before starting

1. Does "the car that you blew up" mean the car you supersized? (The plan assumes yes.)
2. Where did the robot get blocked by invisible things: which city, and which look (Lego, Realistic or Google 3D)?
3. In Google 3D, should the robot pass through buildings (recommended) or should their outlines be drawn?
4. PSG1: is the goal to play on your own device (sideload), or a public listing in the Play Solana store? A public listing needs the game renamed and the LEGO, Marvel and Denny's references and family pins removed.
5. Can you run the Phase 0 checks on the PSG1 (Developer Options, USB debugging, browser)?
6. Is Unity installed on your computer, or are you willing to install it (several GB)? The extension's build tools need it.

## Things the builder needs to know about this repo

- **Branch:** `claude/lego-airplane-game-ttd82x`. Commit and push there. Do not open a pull request unless asked.
- **Stack:** Three.js + Vite. `src/main.js` is the hub (about 2,500 lines); robot code is in `src/robot.js`, `src/rampage.js`, `src/props.js`; the world and collision are in `src/world.js`; hand-built landmarks in `src/landmarks.js`; input in `src/input.js`.
- **Never commit the Google Maps key.** Before every commit run `git diff --cached | grep -c "AIza[S]y"` and make sure it prints 0 (the brackets keep this line from matching itself). The key lives only on the server.
- **Deploy:** the owner runs one command on their server after each push:
  `curl -fsSL https://raw.githubusercontent.com/Ecolando09/Airplane-Game/<commit>/deploy/install-play.sh | bash`
  Give them that line with the new commit id every time.
- **Server access:** SSH from a cloud session is blocked; the owner runs server commands.
- **Testing:** headless Chromium with Playwright is available. Launch with `--use-gl=swiftshader --enable-unsafe-swiftshader`. Add `?debug` to the URL to get `window.__game`. Run `node server/relay.js` and `npx vite preview --port 4173` for multiplayer and leaderboards. The machine renders slowly, so step the simulation directly in tests.
- **PlaySolana extension:** it is installed in the owner's Claude desktop app ("PlaySolana Developer Tools + Unity"). It is only available in sessions that run on that computer, not in cloud sessions. Use its `get_psg1_specifications`, `get_adb_guide`, `list_sdk_docs` and `get_sdk_doc` tools in Phase 0.
- **Owner:** not a programmer. Explain results in plain language, say what was and wasn't tested, and always end with the deploy command.

## Prompt to start the build session

Copy this into a new session on the repo:

> Read `docs/plans/README.md` and the four plan files next to it. Ask me the "Questions for the owner" first. Then implement `03-robot-fixes-plan.md` sections 1 to 3, test each in headless Chromium, commit and push to `claude/lego-airplane-game-ttd82x`, and give me the deploy command. After that, do section 4 starting with the debug view. For the PSG1, start with Part A of `04-playsolana-extension-plan.md` (explore the PlaySolana extension and write the notes file), then Phase 0 of `02-psg1-port-plan.md`, and tell me exactly what to check on my PSG1. This part needs a session in the Claude desktop app on my computer.
