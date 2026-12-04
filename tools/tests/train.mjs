// Plan 11: DIA's concourse train. The four real stations (Jeppesen Terminal, A, B, C)
// are on the line in order, underground; each has a way down. At the Jeppesen Terminal's
// entrance the robot gets "🚆 TRAIN" (a big robot is shrunk to Mini to ride); the train
// stops at Concourse A ("GET OFF" offered), carries on to B if you stay on; getting off at
// B puts you in the walk-in terminal's hall, where the airport trip starts; a restart
// takes you off the train. "Start at the train" (menu) puts the robot beside the
// first entrance, facing it.
//
//   npx vite build && node tools/tests/train.mjs
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const stop = await serve();
const { browser, page } = await launch({ width: 900, height: 560 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await openGame(page, 'city=denver&vehicle=plane&look=lego&mode=free');
  const r = await page.evaluate(() => {
    const g = window.__game;
    const w = g.world;
    const tr = g.train;
    const ap = w.airport;
    const out = {};
    out.stations = tr.stations.map((s) => s.label);
    out.inOrder = tr.stations.every((s, i) => !i || s.d > tr.stations[i - 1].d);
    out.underground = tr.stations.every((s) => w.heightAt(s.x, s.z) - tr.y > 10);
    out.entrances = tr.stations.map((s) => ({ inside: s.entrance.inside, open: s.entrance.inside || !w.airportPlan.building(s.entrance.x, s.entrance.z) }));
    // At the Jeppesen Terminal's entrance, as a 1x robot.
    g.start(false);
    g.transform();
    g.finishMorph();
    const { walk } = g.bot();
    const e = tr.stations[0].entrance;
    walk.place(new walk.pos.constructor(e.x + 2, e.y, e.z), 0, null);
    walk.onGround = true;
    g.updateAirportPrompt(1 / 60);
    out.prompt = g.airportPrompt?.verb;
    g.action();
    out.riding = g.trainOn;
    out.mini = walk.size;
    // Ride: Concourse A first (get off offered), then stay on to B.
    const stops = [];
    let offeredAtA = false;
    for (let i = 0; i < 60 * 120 && stops.length < 2; i++) {
      g.updateTrainRide(1 / 60);
      if (tr.atStop && tr.ride.stop !== 0 && stops[stops.length - 1] !== tr.ride.stop) {
        stops.push(tr.ride.stop);
        g.updateAirportPrompt(1 / 60);
        if (tr.ride.stop === 1) offeredAtA = /GET OFF/.test(g.airportPrompt?.verb || '');
      }
    }
    out.stops = stops.map((i) => tr.stations[i].label);
    out.offeredAtA = offeredAtA;
    // The camera is in the tunnel, below the ground.
    g.updateCamera(1 / 60);
    out.camBelow = w.heightAt(g.camera.position.x, g.camera.position.z) - g.camera.position.y > 5;
    // Get off at B: in the walk-in terminal's hall; the trip starts.
    g.updateAirportPrompt(1 / 60);
    g.action();
    out.off = !g.trainOn;
    out.inside = ap.inside(walk.pos);
    g.updateAirportPrompt(1 / 60);
    out.tripActive = !!g.trip?.active;
    // A restart takes you off the train.
    g.transform && 0;
    g.start(false);
    g.transform();
    g.finishMorph();
    walk.place(new walk.pos.constructor(e.x + 2, e.y, e.z), 0, null);
    g.updateAirportPrompt(1 / 60);
    g.action();
    const was = g.trainOn;
    g.start(false);
    out.restartOff = was && !g.trainOn && !tr.ride;
    // "Start at the train": the robot starts beside the entrance, facing it; walking
    // straight ahead reaches the 🚆 TRAIN button within a few seconds.
    g.startAtTrain();
    out.startBot = g.isBot;
    out.startDist = Math.round(Math.hypot(walk.pos.x - e.x, walk.pos.z - e.z));
    out.startInBuilding = !!w.airportPlan.building(walk.pos.x, walk.pos.z);
    let reached = null;
    for (let i = 0; i < 60 * 8 && reached === null; i++) {
      walk.update(1 / 60, { pitch: 1, roll: 0, yaw: 0, brake: false, run: false });
      g.updateAirportPrompt(1 / 60);
      if (/TRAIN/.test(g.airportPrompt?.verb || '')) reached = Math.round(i / 60 * 10) / 10;
    }
    out.reached = reached;
    return out;
  });
  console.log('  ', JSON.stringify(r));
  check('the four real stations are on the line, in order', r.stations.join(',') === 'Jeppesen Terminal,Concourse A,Concourse B,Concourse C' && r.inOrder, r.stations.join(', '));
  check('the line runs underground', r.underground);
  check('each station has a way down on open ground (Concourse B: inside the walk-in hall)', r.entrances.every((x) => x.open) && r.entrances[2].inside, JSON.stringify(r.entrances));
  check('at the Jeppesen Terminal entrance the robot gets "🚆 TRAIN"', /TRAIN/.test(r.prompt || ''), r.prompt);
  check('riding: on the train, shrunk to Mini', r.riding && r.mini === 0.125);
  check('the train stops at Concourse A (GET OFF offered), then Concourse B', r.offeredAtA && r.stops.join(',') === 'Concourse A,Concourse B', r.stops.join(', '));
  check('the camera rides in the tunnel, under the ground', r.camBelow);
  check('getting off at B puts you in the walk-in hall, and the trip starts', r.off && r.inside && r.tripActive);
  check('a restart takes you off the train', r.restartOff);
  check('"Start at the train" puts the robot beside the entrance (not in a building)', r.startBot && r.startDist < 25 && !r.startInBuilding, `${r.startDist} m`);
  check('walking straight ahead from there reaches the 🚆 TRAIN button', r.reached !== null, `${r.reached} s`);
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
