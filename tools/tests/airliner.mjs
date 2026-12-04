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
      const st = gate.st;
      out.afterPush = { stage: g.airOps?.stage, back: Math.round(Math.hypot(f.pos.x - st.x, f.pos.z - st.z)), crashed: !!f.crashed, paved: ap.pavedAt(f.pos.x, f.pos.z) };
      // Facing along the way to the runway (the taxi route's first stretch).
      const fwd = f.forward;
      const route = g.airOps.route.map(([x, z]) => ({ x, z }));
      const r1 = route.find((p) => Math.hypot(p.x - f.pos.x, p.z - f.pos.z) > 30) || route[route.length - 1];
      const dl = Math.hypot(r1.x - f.pos.x, r1.z - f.pos.z) || 1;
      out.facing = +((fwd.x * (r1.x - f.pos.x) + fwd.z * (r1.z - f.pos.z)) / dl).toFixed(2);
      out.routeKm = +(route.reduce((s, p, i) => s + (i ? Math.hypot(p.x - route[i - 1].x, p.z - route[i - 1].z) : 0), 0) / 1000).toFixed(2);
      // Taxi: steer at each waypoint of the route.
      let wp = 0;
      let off = 0;
      let samples = 0;
      let maxKt = 0;
      // Follow the route like a driver: aim at a point 22 m further along it (pure pursuit).
      const segs = [];
      let acc = 0;
      for (let k = 1; k < route.length; k++) {
        const L = Math.hypot(route[k].x - route[k - 1].x, route[k].z - route[k - 1].z);
        segs.push({ a: route[k - 1], b: route[k], s0: acc, L });
        acc += L;
      }
      const pointAt = (d) => {
        for (const sg of segs) if (d <= sg.s0 + sg.L) { const t = sg.L ? (d - sg.s0) / sg.L : 0; return { x: sg.a.x + (sg.b.x - sg.a.x) * t, z: sg.a.z + (sg.b.z - sg.a.z) * t }; }
        return route[route.length - 1];
      };
      let along = 0;
      for (let i = 0; i < 30 * 900 && g.airOps?.stage === 'taxi' && !f.crashed; i++) {
        // Progress: the nearest point on the route, never going backwards.
        let best = along;
        let bd = Infinity;
        for (let d = along; d < Math.min(acc, along + 80); d += 2) {
          const p = pointAt(d);
          const dd = Math.hypot(p.x - f.pos.x, p.z - f.pos.z);
          if (dd < bd) { bd = dd; best = d; }
        }
        along = best;
        wp = Math.round(along);
        const tgt = pointAt(Math.min(acc, along + 22));
        const want = Math.atan2(-(tgt.x - f.pos.x), -(tgt.z - f.pos.z));
        const cur = Math.atan2(-f.forward.x, -f.forward.z);
        const err = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
        const ahead = pointAt(Math.min(acc, along + 60));
        const bend = Math.abs(Math.atan2(Math.sin(Math.atan2(-(ahead.x - tgt.x), -(ahead.z - tgt.z)) - want), Math.cos(Math.atan2(-(ahead.x - tgt.x), -(ahead.z - tgt.z)) - want)));
        const speedWant = Math.abs(err) > 0.25 || bend > 0.4 ? 4 : acc - along < 80 ? 3 : 16;
        g.opsStep(1 / 30, { pitch: 0, roll: Math.max(-1, Math.min(1, -err * 2.5)), yaw: 0, throttle: 0, throttleSet: f.speed < speedWant ? 0.35 : 0, brake: f.speed > speedWant + 2 });
        if (i % 10 === 0) {
          samples++;
          if (!w.isOnPavement(f.pos.x, f.pos.z)) {
            off++;
            if (!out.offAt) out.offAt = [Math.round(f.pos.x), Math.round(f.pos.z), Math.round(along), !!w.taxiRoute, Math.round(Math.min(...route.map((p) => Math.hypot(p.x - f.pos.x, p.z - f.pos.z))))];
          }
        }
        maxKt = Math.max(maxKt, f.speed * 1.944);
      }
      const where = { a: f.pos.x, s: f.pos.z };
      out.taxi = { offAt: out.offAt, stage: g.airOps?.stage, offPavement: off, samples, crashed: !!f.crashed, reason: f.crashReason, wp, a: Math.round(where.a), s: Math.round(where.s) };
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
      const at = { a: f.pos.x, s: f.pos.z };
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
    check(`${city}: PUSHBACK pushes the jet back from the gate onto the pavement, touching nothing`, r.stage1 === 'push' && r.afterPush.stage === 'taxi' && r.afterPush.back > 35 && r.afterPush.paved && !r.afterPush.crashed, JSON.stringify(r.afterPush));
    check(`${city}: ... not facing away from the way to the runway`, r.facing > -0.3, `${r.facing}, route ${r.routeKm} km`);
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
