// Plans 10 and 11: the city's real airport.
// - The real layout is in the game: every runway, taxiway, apron, stand and airport
//   building from the data file, at its real place (checked against the file).
// - No map building or tree is left standing in an airport building or on its pavement.
// - Jets wait at the real stands, on the pavement; the walk-in terminal sits inside a
//   real building (or beside the main apron where none fits).
// - The buildings are solid: a plane flown into the tower or a terminal crashes, and a
//   1x robot is stopped by a terminal wall without the blocker flash.
// - Planes roll freely on the taxiways (no grass slowdown); a plane still takes off
//   from the runway start.
// (Collider numbers and object ids: tools/tests/idsnapshot.mjs.)
//
//   npx vite build && node tools/tests/airport.mjs [city ...]
import { readFileSync } from 'node:fs';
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
    const file = JSON.parse(readFileSync(new URL(`../../public/cities/${city}-airport.json`, import.meta.url)));
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const r = await page.evaluate(() => {
      const g = window.__game;
      const w = g.world;
      const ap = w.airport;
      const d = ap.data;
      // Map buildings and trees still standing in an airport building or on its pavement.
      let standing = 0;
      for (const list of w.colliders.values()) {
        for (const c of list) {
          if (c.dead || c.airport || c.lm || !(c.wall || c.mesh || c.parts)) continue;
          const x = c.x ?? (c.minx + c.maxx) / 2;
          const z = c.z ?? (c.minz + c.maxz) / 2;
          if (w.airportPlan.building(x, z) || (c.t === 'tree' && w.airportPlan.paved(x, z))) standing++;
        }
      }
      const { props } = g.bot();
      const jets = props.items.filter((x) => /airliner|jetliner/.test(x.kind));
      const jetsAtStands = jets.filter((x) => ap.stands.some((s) => Math.hypot(s.x - x.x, s.z - x.z) < 1)).length;
      const standsPaved = ap.stands.filter((s) => w.isOnPavement(s.x, s.z)).length;
      const boardable = jets.filter((x) => x.kind === 'airliner').length;
      // Take off from the runway start.
      g.start(false);
      const f = g.flight;
      let maxH = 0;
      for (let t = 0; t < 50 && !f.crashed; t += 1 / 30) {
        g.simStep(1 / 30, { pitch: f.speed > 40 ? 0.35 : 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 1 });
        maxH = Math.max(maxH, f.pos.y - w.heightAt(f.pos.x, f.pos.z));
      }
      const takeoff = { crashed: !!f.crashed, maxH: Math.round(maxH), reason: f.crashReason };
      const T = f.pos.constructor;
      // A plane flown at the tower crashes.
      g.start(false);
      const tw = d.tower;
      const ty = w.heightAt(tw.x, tw.z);
      f.pos.set(tw.x - 200, ty + tw.h * 0.6, tw.z);
      f.quat.setFromAxisAngle(new T(0, 1, 0), Math.atan2(-200, 0));
      f.onGround = false;
      f.speed = 50;
      for (let i = 0; i < 300 && !f.crashed; i++) g.simStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0.6 });
      const towerCrash = !!f.crashed;
      // The biggest terminal or concourse is solid.
      const big = d.buildings.filter((b) => b.k === 'terminal' || b.k === 'concourse').sort((p, q) => q.all.length - p.all.length)[0];
      let bigSolid = null;
      if (big) {
        const p = big.p[0];
        let cx = 0;
        let cz = 0;
        for (let i = 0; i < p.length; i += 2) {
          cx += p[i];
          cz += p[i + 1];
        }
        cx /= p.length / 2;
        cz /= p.length / 2;
        // Points inside it (vertices nudged toward the middle): solid at most of them.
        let solid = 0;
        let tried = 0;
        for (let i = 0; i < p.length && tried < 12; i += 2) {
          for (const k of [0.05, 0.15]) {
            const x = p[i] + (cx - p[i]) * k;
            const z = p[i + 1] + (cz - p[i + 1]) * k;
            let inRing = false;
            for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) if (p[a + 1] > z !== p[b + 1] > z && x < ((p[b] - p[a]) * (z - p[a + 1])) / (p[b + 1] - p[a + 1]) + p[a]) inRing = !inRing;
            if (!inRing) continue;
            tried++;
            if (w.hitsObstacle(new T(x, w.heightAt(x, z) + Math.min(5, big.h / 2), z), 0.5)) solid++;
          }
        }
        bigSolid = tried ? solid >= tried * 0.8 : null;
      }
      // The walk-in terminal's roof is solid and its hall open; a 1x robot walking at its landside wall is stopped, quietly.
      const tf = ap.tf;
      const roof = ap.termWorld(10, 21);
      const roofOk = w.hitsObstacle(new T(roof.x, tf.y + 9, roof.z), 1) && !w.hitsObstacle(new T(roof.x, tf.y + 3, roof.z), 0.5);
      g.start(false);
      g.transform();
      g.finishMorph();
      const { walk } = g.bot();
      const u = (ap.doors[0].u + (ap.doors[1]?.u ?? ap.tf.half)) / 2; // between the doors
      const p0 = ap.landside(u, 20);
      const p1 = ap.termWorld(u, 20);
      walk.place(new T(p0.x, tf.y, p0.z), Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z)), null);
      walk.onGround = true;
      let blocker = null;
      for (let i = 0; i < 240; i++) {
        walk.update(1 / 60, { pitch: 1, roll: 0, yaw: 0, brake: false, run: false });
        if (walk.blocker) blocker = walk.blocker;
      }
      const robotV = Math.round(ap.toTerm(walk.pos.x, walk.pos.z).v * 10) / 10;
      // Taxiing: on a taxiway a plane keeps rolling; on grass it slows.
      g.start(false);
      const roll = (x, z, yaw) => {
        g.start(false);
        f.pos.set(x, w.heightAt(x, z) + g.plane.gearHeight, z);
        f.quat.setFromAxisAngle(new T(0, 1, 0), yaw);
        f.speed = 20;
        for (let i = 0; i < 60; i++) g.simStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0.25 });
        return Math.round(f.speed);
      };
      // The longest straight bit of taxiway, and grass 70 m off to its side.
      let best = null;
      for (const t of d.taxiways) {
        for (let i = 0; i + 3 < t.p.length; i += 2) {
          const L = Math.hypot(t.p[i + 2] - t.p[i], t.p[i + 3] - t.p[i + 1]);
          if (!best || L > best.L) best = { L, x: t.p[i], z: t.p[i + 1], dx: (t.p[i + 2] - t.p[i]) / L, dz: (t.p[i + 3] - t.p[i + 1]) / L };
        }
      }
      const yaw = Math.atan2(-best.dx, -best.dz);
      const onTaxi = roll(best.x + best.dx * 20, best.z + best.dz * 20, yaw);
      let grass = null;
      for (const off of [70, -70, 120, -120, 180, -180]) {
        const gx = best.x + best.dx * 20 - best.dz * off;
        const gz = best.z + best.dz * 20 + best.dx * off;
        if (!w.isOnPavement(gx, gz) && !w.isWater(gx, gz) && !w.airportPlan.building(gx, gz)) {
          grass = [gx, gz];
          break;
        }
      }
      const onGrass = grass ? roll(grass[0], grass[1], yaw) : null;
      return {
        counts: { runways: d.runways.length, taxiways: d.taxiways.length, aprons: d.aprons.length, buildings: d.buildings.length, stands: ap.stands.length },
        standing, jets: jets.length, jetsAtStands, standsPaved, boardable, gates: ap.gates.length, walkin: d.walkin?.name, built: !!d.walkin?.built,
        takeoff, towerCrash, bigSolid, roofOk, robotV, quiet: !!blocker?.quiet, onTaxi, onGrass,
      };
    });
    console.log('  ', JSON.stringify(r));
    const want = { runways: file.runways.length, taxiways: file.taxiways.length, aprons: file.aprons.length, buildings: file.buildings.length, stands: file.stands.length };
    check(`${city}: every real runway, taxiway, apron, airport building and stand is in the game`, JSON.stringify(r.counts) === JSON.stringify(want), `${JSON.stringify(r.counts)}`);
    check(`${city}: no map building or tree is left in an airport building or on its pavement`, r.standing === 0, `${r.standing}`);
    check(`${city}: a jet waits at the real stands (boardable ones at the walk-in's gates)`, r.jetsAtStands >= Math.min(r.counts.stands, 40) && r.boardable >= 1 && r.boardable === r.gates, `${r.jetsAtStands} of ${r.counts.stands} stands, ${r.boardable} boardable, ${r.gates} gates`);
    check(`${city}: the stands are on the pavement`, r.standsPaved >= r.counts.stands * 0.9, `${r.standsPaved} of ${r.counts.stands}`);
    check(`${city}: the walk-in terminal is in a real building (or beside the main apron)`, !!r.walkin, `${r.walkin}${r.built ? ' (built beside the apron)' : ''}`);
    check(`${city}: a plane still takes off from the runway start`, !r.takeoff.crashed && r.takeoff.maxH > 100, JSON.stringify(r.takeoff));
    check(`${city}: a plane flown into the control tower crashes`, r.towerCrash);
    if (r.bigSolid !== null) check(`${city}: the biggest terminal is solid`, r.bigSolid);
    check(`${city}: the walk-in terminal's roof is solid and its hall open`, r.roofOk);
    check(`${city}: its wall stops a 1x robot, without the blocker flash`, r.robotV < 1 && r.quiet, `${r.robotV} ${r.quiet}`);
    check(`${city}: on a taxiway a plane keeps rolling (no grass slowdown)`, r.onGrass === null || r.onTaxi > r.onGrass, `${r.onTaxi} vs ${r.onGrass} m/s on grass`);
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
