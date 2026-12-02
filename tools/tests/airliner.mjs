// Plan 10 part D: the airliner. In each city: board at a gate (test hook), run the
// pushback and check the jet ends on the taxilane facing the runway's start having
// touched nothing; drive the taxi route by steering at each waypoint, checking every
// point is on pavement; stop at the hold-short bar and get the tower's clearance;
// line up; full throttle lifts off with at least 300 m of runway left; land again
// and stop inside the runway. The bush plane's takeoff run is unchanged.
//
//   npx vite build && node tools/tests/airliner.mjs [city ...]
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const cities = process.argv.slice(2).length ? process.argv.slice(2) : ['fortcollins', 'denver', 'sanfrancisco', 'carbondale'];
const stop = await serve();
const { browser, page } = await launch({ width: 900, height: 560 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  for (const city of cities) {
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const r = await page.evaluate(() => {
      const g = window.__game;
      const w = g.world;
      const ap = w.airport;
      const L = ap.L;
      const rw = w.runway;
      const out = {};
      // The bush plane's takeoff run, for comparison (it must not change).
      g.start(false);
      let f = g.flight;
      const x0 = f.pos.x;
      const z0 = f.pos.z;
      for (let t = 0; t < 30 && f.onGround; t += 1 / 30) g.simStep(1 / 30, { pitch: f.speed > 40 ? 0.35 : 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 1 });
      out.bushRun = Math.round(Math.hypot(f.pos.x - x0, f.pos.z - z0));
      // Board at the first gate with a jet.
      g.start(false);
      const gate = ap.gates.find((q) => q.st.board);
      g.boardAirliner(gate);
      f = g.flight;
      out.vehicle = g.settings.vehicle;
      out.airliner = !!g.plane.airliner;
      out.stage0 = g.airOps?.stage;
      // The throttle does nothing at the gate.
      const p0 = f.pos.clone();
      for (let i = 0; i < 30; i++) g.opsStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 1, throttleSet: 1 });
      out.lockedAtGate = f.pos.distanceTo(p0) < 0.5;
      // Pushback.
      g.action();
      out.stage1 = g.airOps?.stage;
      for (let i = 0; i < 30 * 12 && g.airOps?.stage === 'push'; i++) g.opsStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0 });
      const loc = ap.toLocal(f.pos.x, f.pos.z);
      out.afterPush = { stage: g.airOps?.stage, s: Math.round(loc.s), crashed: !!f.crashed };
      // Facing the runway's start (-a along the runway).
      const fwd = f.forward;
      out.facing = +(-(fwd.x * rw.fx + fwd.z * rw.fz)).toFixed(2);
      // Taxi: steer at each waypoint of the route.
      const route = g.airOps.route.map(([a, s]) => ap.toWorld(a, s));
      let wp = 0;
      let off = 0;
      let samples = 0;
      let maxKt = 0;
      for (let i = 0; i < 30 * 240 && g.airOps?.stage === 'taxi' && !f.crashed; i++) {
        const tgt = route[Math.min(wp, route.length - 1)];
        const dx = tgt.x - f.pos.x;
        const dz = tgt.z - f.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 24 && wp < route.length - 1) wp++; // (start the turn early: a jet turns wide)
        const want = Math.atan2(-dx, -dz);
        const yaw = Math.atan2(-fwd.x, -fwd.z);
        f.forward;
        const cur = Math.atan2(-f.forward.x, -f.forward.z);
        let err = want - cur;
        err = Math.atan2(Math.sin(err), Math.cos(err));
        const turning = Math.abs(err) > 0.25;
        const speedWant = turning ? 4 : wp === route.length - 1 && dist < 40 ? 3 : 9;
        const ctl = { pitch: 0, roll: Math.max(-1, Math.min(1, -err * 2.5)), yaw: 0, throttle: 0, throttleSet: f.speed < speedWant ? 0.35 : 0, brake: f.speed > speedWant + 2 };
        g.opsStep(1 / 30, ctl);
        if (i % 10 === 0) {
          samples++;
          if (!(ap.pavedAt(f.pos.x, f.pos.z) || w.isOnRunway(f.pos.x, f.pos.z))) off++;
        }
        maxKt = Math.max(maxKt, f.speed * 1.944);
      }
      const where = ap.toLocal(f.pos.x, f.pos.z);
      out.taxi = { stage: g.airOps?.stage, offPavement: off, samples, crashed: !!f.crashed, reason: f.crashReason, wp, a: Math.round(where.a), s: Math.round(where.s) };
      // Hold short: stop and wait for the tower.
      for (let i = 0; i < 30 * 8 && g.airOps?.stage === 'hold'; i++) g.opsStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0, brake: true });
      out.cleared = g.airOps?.stage;
      // Line up: roll onto the runway and turn to its heading.
      const hdg = Math.atan2(-rw.fx, -rw.fz);
      for (let i = 0; i < 30 * 60 && g.airOps?.stage === 'lineup' && !f.crashed; i++) {
        const onRw = w.isOnRunway(f.pos.x, f.pos.z);
        const ox = f.pos.x - rw.x;
        const oz = f.pos.z - rw.z;
        const across = -ox * rw.fz + oz * rw.fx;
        // Head for the centreline a little ahead, then along it.
        const want = onRw && Math.abs(across) < 6 ? hdg : Math.atan2(-(rw.x + rw.fx * ((ox * rw.fx + oz * rw.fz) + 60) - f.pos.x), -(rw.z + rw.fz * ((ox * rw.fx + oz * rw.fz) + 60) - f.pos.z));
        const cur = Math.atan2(-f.forward.x, -f.forward.z);
        const err = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
        g.opsStep(1 / 30, { pitch: 0, roll: Math.max(-1, Math.min(1, -err * 2.5)), yaw: 0, throttle: 0, throttleSet: f.speed < 5 ? 0.3 : 0, brake: f.speed > 7 });
      }
      out.lineup = g.airOps?.stage;
      // Takeoff: full throttle, keep it straight, pull up at 115 kt.
      const startA = (f.pos.x - rw.x) * rw.fx + (f.pos.z - rw.z) * rw.fz;
      let liftA = null;
      for (let i = 0; i < 30 * 90 && g.airOps && !f.crashed; i++) {
        const cur = Math.atan2(-f.forward.x, -f.forward.z);
        const ox = f.pos.x - rw.x;
        const oz = f.pos.z - rw.z;
        const across = -ox * rw.fz + oz * rw.fx;
        const err = Math.atan2(Math.sin(hdg - cur), Math.cos(hdg - cur)) + across * 0.02; // (right of the centreline: steer left)
        g.opsStep(1 / 30, { pitch: f.speed * 1.944 > 112 ? 0.6 : 0, roll: f.onGround ? Math.max(-1, Math.min(1, -err * 3)) : 0, yaw: 0, throttle: 0, throttleSet: 1 });
        if (liftA === null && !f.onGround) liftA = (f.pos.x - rw.x) * rw.fx + (f.pos.z - rw.z) * rw.fz;
      }
      for (let i = 0; i < 30 * 5 && !f.crashed; i++) g.opsStep(1 / 30, { pitch: 0.4, roll: 0, yaw: 0, throttle: 0, throttleSet: 1 }); // climb on a little
      const hit = f.crashed ? [...w.collidersNear(f.pos.x, f.pos.z, 30)].filter((c) => w.hitsObstacle && (c.top > f.pos.y - 8)).map((c) => `${c.t}${c.airport ? ':airport' : ''}@${Math.round(Math.hypot((c.x ?? c.minx) - f.pos.x, (c.z ?? c.minz) - f.pos.z))}m`).slice(0, 4) : [];
      const at = ap.toLocal(f.pos.x, f.pos.z);
      out.takeoff = { hit, at: [Math.round(at.a), Math.round(at.s)], done: !g.airOps, crashed: !!f.crashed, reason: f.crashReason, run: liftA === null ? null : Math.round(liftA - startA), left: liftA === null ? null : Math.round(rw.length / 2 - liftA), gear: g.plane.gearOut, takeoffs: g.logbook.airlinerTakeoffs };
      // Land: on final, 1.5 km out, then flare onto the runway and brake.
      f.pos.set(rw.x - rw.fx * (rw.length / 2 + 1500), rw.y + 90, rw.z - rw.fz * (rw.length / 2 + 1500));
      f.quat.setFromAxisAngle(new f.pos.constructor(0, 1, 0), hdg);
      f.speed = 72;
      f.onGround = false;
      f.throttle = 0.35;
      g.plane.setGear(true);
      let stoppedIn = null;
      let last = null;
      for (let i = 0; i < 30 * 120 && !f.crashed; i++) {
        const agl = f.pos.y - g.plane.gearHeight - w.heightAt(f.pos.x, f.pos.z);
        const ox = f.pos.x - rw.x;
        const oz = f.pos.z - rw.z;
        const along = ox * rw.fx + oz * rw.fz;
        // Aim at a point 300 m past the threshold, 3 degrees down.
        const toTouch = -rw.length / 2 + 300 - along;
        const wantAgl = Math.max(0, toTouch * 0.06);
        const pitch = f.onGround ? 0 : Math.max(-0.6, Math.min(0.4, (wantAgl - agl) * 0.05));
        g.opsStep(1 / 30, { pitch, roll: 0, yaw: 0, throttle: 0, throttleSet: f.onGround || agl < 25 ? 0 : 0.32, brake: f.onGround });
        last = { agl: Math.round(agl), along: Math.round(along), kt: Math.round(f.speed * 1.944), onGround: f.onGround };
        if (f.onGround && f.speed < 0.5) {
          stoppedIn = w.isOnRunway(f.pos.x, f.pos.z);
          break;
        }
      }
      out.landing = { stoppedIn, crashed: !!f.crashed, reason: f.crashReason, last };
      return out;
    });
    console.log(`  ${city}`, JSON.stringify(r));
    check(`${city}: boarding gives you the airliner at the gate`, r.vehicle === 'airliner' && r.airliner && r.stage0 === 'gate');
    check(`${city}: the throttle does nothing at the gate (the nose is at the terminal)`, r.lockedAtGate);
    check(`${city}: PUSHBACK pushes the jet back to the taxilane, touching nothing`, r.stage1 === 'push' && r.afterPush.stage === 'taxi' && Math.abs(r.afterPush.s - 122) < 2 && !r.afterPush.crashed, JSON.stringify(r.afterPush));
    check(`${city}: ... facing the runway's start`, r.facing > 0.95, `${r.facing}`);
    check(`${city}: the taxi route is all pavement and reaches the hold-short bar`, r.taxi.stage === 'hold' && r.taxi.offPavement === 0 && !r.taxi.crashed, JSON.stringify(r.taxi));
    check(`${city}: holding short gets the tower's clearance`, r.cleared === 'lineup', r.cleared);
    check(`${city}: lined up on the runway`, r.lineup === 'roll', r.lineup);
    check(`${city}: full throttle lifts off with 300 m+ of runway left (run under 800 m)`, r.takeoff.done && !r.takeoff.crashed && r.takeoff.left >= 300 && r.takeoff.run < 800, JSON.stringify(r.takeoff));
    check(`${city}: the wheels fold away after takeoff`, r.takeoff.gear < 0.5, `${r.takeoff.gear}`);
    check(`${city}: it lands and stops inside the runway`, r.landing.stoppedIn === true && !r.landing.crashed, JSON.stringify(r.landing));
    check(`${city}: the bush plane's takeoff run is unchanged (about 165 m)`, Math.abs(r.bushRun - 165) < 15, `${r.bushRun} m`);
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
