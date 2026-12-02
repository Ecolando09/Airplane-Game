// Plan 10 part C1: the Mini robot size and the walk-in terminal.
// Shrinking goes down to Mini (⅛, person-sized); a Mini robot walks in through the
// Departures door; a ¼× and a 1× robot are stopped there; a plane flown at the roof
// crashes; jump jets inside stop at the ceiling; growing and changing back are
// refused inside; the camera stays inside the room; indoors walking is slower;
// "GO MINI" shows by the door for a bigger robot.
//
//   npx vite build && node tools/tests/mini.mjs [city]
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const city = process.argv[2] || 'fortcollins';
const stop = await serve();
const { browser, page } = await launch({ width: 900, height: 560 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
  const r = await page.evaluate(() => {
    const g = window.__game;
    const w = g.world;
    const ap = w.airport;
    const T = g.flight.pos.constructor;
    g.start(false);
    g.transform();
    g.finishMorph();
    const { walk } = g.bot();
    const out = {};
    // Shrink all the way: 1 -> 1/2 -> 1/4 -> Mini, and once more says it's the smallest.
    for (let i = 0; i < 4; i++) g.growBot(-1);
    out.size = walk.size;
    out.height = +walk.height.toFixed(2);
    // Walk from the curb straight in through the Departures door (u -30), as each size.
    const door = ap.doors[0];
    const tryWalk = (size) => {
      walk.setSize(size);
      const p0 = ap.toWorld(door.a, door.s + 10);
      const p1 = ap.toWorld(door.a, door.s - 10);
      walk.place(new T(p0.x, ap.y, p0.z), Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z)), null);
      walk.onGround = true;
      for (let i = 0; i < 60 * 8; i++) {
        g.updateAirportPrompt(1 / 60);
        walk.update(1 / 60, { pitch: 1, roll: 0, yaw: 0, brake: false, run: false });
      }
      return { v: Math.round(ap.toTerm(walk.pos.x, walk.pos.z).v * 10) / 10, inside: ap.inside(walk.pos) };
    };
    out.quarter = tryWalk(0.25);
    out.normal = tryWalk(1);
    out.mini = tryWalk(0.125);
    // Inside as Mini: walking speed is capped.
    let vmax = 0;
    const p0 = ap.toWorld(ap.tu(10), ap.tv(28));
    walk.place(new T(p0.x, ap.y, p0.z), 0, null);
    walk.onGround = true;
    for (let i = 0; i < 120; i++) {
      g.updateAirportPrompt(1 / 60);
      walk.update(1 / 60, { pitch: 1, roll: 0, yaw: 0, brake: false, run: true });
      vmax = Math.max(vmax, Math.hypot(walk.vel.x, walk.vel.z));
    }
    out.indoorRun = +vmax.toFixed(1);
    // Jump jets inside: stop under the roof (8 m).
    walk.place(new T(p0.x, ap.y, p0.z), 0, null);
    walk.onGround = true;
    let top = 0;
    for (let i = 0; i < 60 * 4; i++) {
      walk.update(1 / 60, { pitch: 0, roll: 0, yaw: 0, brake: true, run: false });
      top = Math.max(top, walk.pos.y + walk.height - ap.y);
    }
    out.headTop = +top.toFixed(2);
    // Growing and changing back are refused inside.
    walk.place(new T(p0.x, ap.y, p0.z), 0, null);
    walk.onGround = true;
    walk.update(1 / 60, { pitch: 0, roll: 0, yaw: 0, brake: false, run: false });
    g.growBot(1);
    out.grewInside = walk.size;
    g.transform();
    g.finishMorph();
    out.stillBot = g.isBot;
    // The camera stays in the room, under the ceiling.
    g.updateCamera(1 / 60);
    g.updateCamera(1 / 60);
    const cam = g.camera.position;
    const ct = ap.toTerm(cam.x, cam.z);
    out.cam = { u: +ct.u.toFixed(1), v: +ct.v.toFixed(1), y: +(cam.y - ap.y).toFixed(1) };
    out.camInside = Math.abs(ct.u) < ap.L.term.half && ct.v > 16 && ct.v < 42 && cam.y - ap.y < 8;
    // GO MINI by the door for a 1x robot outside.
    walk.setSize(1);
    const q = ap.toWorld(door.a, door.s + 12);
    walk.place(new T(q.x, ap.y, q.z), 0, null);
    walk.onGround = true;
    g.updateAirportPrompt(1 / 60);
    out.goMini = g.airportPrompt?.verb;
    g.action();
    out.afterGoMini = walk.size;
    // A plane flown at the terminal roof crashes.
    g.start(false);
    const f = g.flight;
    const roof = ap.toWorld(ap.tu(0), ap.tv(21));
    const from = ap.toWorld(ap.tu(0), ap.tv(-150));
    f.pos.set(from.x, ap.y + 9, from.z);
    f.quat.setFromAxisAngle(new T(0, 1, 0), Math.atan2(-(roof.x - from.x), -(roof.z - from.z)));
    f.onGround = false;
    f.speed = 45;
    for (let i = 0; i < 300 && !f.crashed; i++) g.simStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0.7 });
    out.roofCrash = !!f.crashed;
    return out;
  });
  console.log('  ', JSON.stringify(r));
  check('shrinking goes down to Mini (⅛, about 1.6 m tall)', r.size === 0.125 && Math.abs(r.height - 1.63) < 0.05, `${r.size} ${r.height} m`);
  check('a Mini robot walks in through the Departures door', r.mini.inside && r.mini.v > 3, JSON.stringify(r.mini));
  check('a ¼× robot is stopped at the door', !r.quarter.inside && r.quarter.v < 0.5, JSON.stringify(r.quarter));
  check('a 1× robot is stopped at the door', !r.normal.inside && r.normal.v < 0.5, JSON.stringify(r.normal));
  check('indoors, running is capped (about 8 m/s)', r.indoorRun <= 8.3 && r.indoorRun > 5, `${r.indoorRun} m/s`);
  check('jump jets inside stop at the ceiling', r.headTop <= 8.05 && r.headTop > 6, `${r.headTop} m`);
  check('growing is refused inside', r.grewInside === 0.125);
  check('changing back to the plane is refused inside', r.stillBot);
  check('the camera stays inside the room, under the ceiling', r.camInside, JSON.stringify(r.cam));
  check('by the door, a 1× robot gets "GO MINI", which shrinks it to Mini', /GO MINI/.test(r.goMini || '') && r.afterGoMini === 0.125, `${r.goMini} -> ${r.afterGoMini}`);
  check('a plane flown into the terminal crashes', r.roofCrash);
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
