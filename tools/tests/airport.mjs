// Plan 10 parts 0 and A: the airport beside the runway in every city.
// Part 0: the site is dry, inside the map and flat; no map building or tree is
// left standing on it; the runway start still works.
// Part A (once built): the terminal and tower stop a plane and a robot, without
// the robot's blocker flash; a plane taxis on pavement without the grass slowdown.
// (Collider numbers and object ids: tools/tests/idsnapshot.mjs.)
//
//   npx vite build && node tools/tests/airport.mjs [city ...]
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const ALL = ['spartanburg', 'fortcollins', 'denver', 'carbondale', 'stlouis', 'sanfrancisco', 'tokyo', 'singapore', 'hongkong'];
const cities = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const stop = await serve();
const { browser, page } = await launch();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  for (const city of cities) {
    console.log(`\n${city}`);
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const r = await page.evaluate(() => {
      const g = window.__game;
      const w = g.world;
      const site = w.airportSite;
      const ap = w.airport;
      const R = site.rect;
      let wet = 0;
      let out = 0;
      let lo = Infinity;
      let hi = -Infinity;
      let standing = 0;
      for (let a = R.a0; a <= R.a1; a += 20) {
        for (let s = R.s0 + 40; s <= R.s1; s += 20) {
          const p = ap.toWorld(a, s);
          if (Math.abs(p.x) > w.halfX || Math.abs(p.z) > w.halfZ) out++;
          if (w.isWater(p.x, p.z)) wet++;
          const y = w.heightAt(p.x, p.z);
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
      }
      for (const list of w.colliders.values()) {
        for (const c of list) {
          if (c.dead || c.airport || c.lm || !(c.wall || c.mesh || c.parts)) continue;
          const x = c.x ?? (c.minx + c.maxx) / 2;
          const z = c.z ?? (c.minz + c.maxz) / 2;
          if (w.inAirport(x, z)) standing++;
        }
      }
      // Take off from the runway start.
      g.start(false);
      const f = g.flight;
      let maxH = 0;
      for (let t = 0; t < 50 && !f.crashed; t += 1 / 30) {
        g.simStep(1 / 30, { pitch: f.speed > 40 ? 0.35 : 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 1 });
        maxH = Math.max(maxH, f.pos.y - w.heightAt(f.pos.x, f.pos.z));
      }
      return { tier: site.tier, side: site.side, a0: Math.round(site.a0), wet, out, slope: Math.round((hi - lo) * 10) / 10, standing, crashed: !!f.crashed, maxH: Math.round(maxH),
        reason: f.crashReason, gone: w.byId.filter((c) => c.gone).length };
    });
    console.log('  ', JSON.stringify(r));
    check(`${city}: the airport site is inside the map`, r.out === 0, `${r.out}`);
    check(`${city}: the airport site is dry`, r.wet < 4, `${r.wet} wet spots`);
    check(`${city}: the airport site is flat`, r.slope < 2, `${r.slope} m`);
    check(`${city}: no map building or tree is left on the site`, r.standing === 0, `${r.standing}`);
    check(`${city}: a plane still takes off from the runway start`, !r.crashed && r.maxH > 100, `${r.maxH} m ${r.reason || ''}`);

    // Part A: the buildings are solid; the pavement is smooth.
    const a = await page.evaluate(() => {
      const g = window.__game;
      const w = g.world;
      const ap = w.airport;
      const L = ap.L;
      const f = g.flight;
      const T = f.pos.constructor;
      // A plane flown at the tower crashes.
      g.start(false);
      const tw = ap.toWorld(L.tower.a, L.tower.s);
      const from = ap.toWorld(L.tower.a - 200, L.tower.s);
      f.pos.set(from.x, ap.y + L.tower.h * 0.6, from.z);
      f.quat.setFromAxisAngle(new T(0, 1, 0), Math.atan2(-(tw.x - from.x), -(tw.z - from.z)));
      f.onGround = false;
      f.speed = 50;
      for (let i = 0; i < 300 && !f.crashed; i++) g.simStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0.6 });
      const towerCrash = !!f.crashed;
      // The terminal's roof is solid; under it, the hall is open (for walking in, part C).
      const tm = ap.toWorld(L.term.a + 10, (L.term.s0 + L.term.s1) / 2);
      const roofCrash = w.hitsObstacle(new T(tm.x, ap.y + 9.5, tm.z), 2) && !w.hitsObstacle(new T(tm.x, ap.y + 3, tm.z), 1);
      // Taxiing: on the taxiway the plane keeps rolling; on the grass beside it, it slows.
      const roll = (s) => {
        g.start(false);
        const p0 = ap.toWorld(L.a0, s);
        const p1 = ap.toWorld(L.a0 + 100, s);
        f.pos.set(p0.x, ap.y + g.plane.gearHeight, p0.z);
        f.quat.setFromAxisAngle(new T(0, 1, 0), Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z)));
        f.speed = 20;
        for (let i = 0; i < 60; i++) g.simStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0.25 });
        return f.speed;
      };
      const onTaxi = roll(L.taxiS);
      const onGrass = roll(L.taxiS - L.tw / 2 - 12);
      // The robot walks into the terminal's wall (between the doors): stopped, with no flash.
      g.start(false);
      g.transform();
      g.finishMorph();
      const { walk } = g.bot();
      const p0 = ap.toWorld(L.term.a, L.term.s1 + 20);
      walk.place(new T(p0.x, ap.y, p0.z), 0, null);
      walk.onGround = true;
      const tgt = ap.toWorld(L.term.a, L.term.s0);
      walk.yaw = Math.atan2(-(tgt.x - p0.x), -(tgt.z - p0.z));
      let blocker = null;
      for (let i = 0; i < 240; i++) {
        walk.update(1 / 60, { pitch: 1, roll: 0, yaw: 0, brake: false, run: false });
        if (walk.blocker) blocker = walk.blocker;
      }
      const end = ap.toLocal(walk.pos.x, walk.pos.z);
      return { towerCrash, roofCrash, onTaxi: Math.round(onTaxi), onGrass: Math.round(onGrass), robotS: Math.round(end.s), quiet: !!blocker?.quiet, airport: !!blocker?.airport };
    });
    console.log('  ', JSON.stringify(a));
    check(`${city}: a plane flown into the control tower crashes`, a.towerCrash);
    check(`${city}: the terminal roof is solid and the hall under it is open`, a.roofCrash);
    check(`${city}: on the taxiway a plane keeps rolling (no grass slowdown)`, a.onTaxi > a.onGrass + 3, `${a.onTaxi} vs ${a.onGrass} m/s on grass`);
    if (a.airport || a.robotS > 230) check(`${city}: the terminal wall stops the 1x robot without flashing`, a.robotS >= 230 && a.quiet, JSON.stringify(a));
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
