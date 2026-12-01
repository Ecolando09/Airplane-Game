// Plan 10 part S: every city takes off from its region's main airline airport.
// For each city: the menu names the right airport; the runway start is on dry,
// flat ground with nothing standing on the runway; a takeoff works; "Start in
// the air" is still near downtown; the copter starts at the hospital helipad;
// and the Ring Race has a proper course (it starts over downtown when the
// airport is far out of town).
//
//   npx vite build && node tools/tests/airportswitch.mjs [city ...] [--shots dir]
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const AIRPORTS = {
  spartanburg: [/Greenville-Spartanburg/, 34.8957, -82.21885],
  stlouis: [/Lambert/, 38.74584, -90.36281],
  sanfrancisco: [/San Francisco International/, 37.61719, -122.37679],
  singapore: [/Changi/, 1.36569, 103.985],
  hongkong: [/Hong Kong International/, 22.30182, 113.91541],
  carbondale: [/Aspen/, 39.2219, -106.86825],
  fortcollins: [/Northern Colorado/, null, null],
  denver: [/Denver International/, 39.8408, -104.70531],
  tokyo: [/Haneda/, null, null],
};
const args = process.argv.slice(2);
const si = args.indexOf('--shots');
const OUT = si >= 0 ? args[si + 1] : null;
const cities = args.filter((a, i) => !a.startsWith('--') && i !== si + 1);
const list = cities.length ? cities : Object.keys(AIRPORTS);

const stop = await serve();
const { browser, page } = await launch({ width: 1100, height: 700 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  for (const city of list) {
    const [name, lat, lon] = AIRPORTS[city];
    console.log(`\n${city}`);
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const r = await page.evaluate(() => {
      const g = window.__game;
      const w = g.world;
      const [lon0, lat0] = w.data.origin;
      const mx = 111320 * Math.cos((lat0 * Math.PI) / 180);
      const ll = (x, z) => ({ lon: lon0 + x / mx, lat: lat0 - z / 110574 });
      g.start(false);
      const f = g.flight;
      const rw = w.runway;
      const start = ll(f.pos.x, f.pos.z);
      // Dry, flat and clear along the whole runway.
      let wet = 0;
      let blocked = 0;
      let hmin = Infinity;
      let hmax = -Infinity;
      for (let a = -rw.length / 2; a <= rw.length / 2; a += 40) {
        for (const s of [-rw.width / 3, 0, rw.width / 3]) {
          const x = rw.x + rw.fx * a - rw.fz * s;
          const z = rw.z + rw.fz * a + rw.fx * s;
          if (w.isWater(x, z)) wet++;
          const y = w.heightAt(x, z);
          hmin = Math.min(hmin, y);
          hmax = Math.max(hmax, y);
          if (w.hitsObstacle({ x, y: y + 6, z }, 8)) blocked++;
        }
      }
      const inside = [-1, 1].every((e) => Math.abs(rw.x + rw.fx * e * rw.length / 2) < w.halfX && Math.abs(rw.z + rw.fz * e * rw.length / 2) < w.halfZ);
      // Takeoff: full throttle, pull up gently once fast.
      let maxH = 0;
      let run = null;
      const x0 = f.pos.x;
      const z0 = f.pos.z;
      for (let t = 0; t < 70 && !f.crashed; t += 1 / 30) {
        g.simStep(1 / 30, { pitch: f.speed > 40 ? 0.35 : 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 1 });
        const h = f.pos.y - w.heightAt(f.pos.x, f.pos.z);
        if (run === null && !f.onGround) run = Math.hypot(f.pos.x - x0, f.pos.z - z0);
        maxH = Math.max(maxH, h);
      }
      const crashed = !!f.crashed;
      // Start in the air: near downtown.
      g.start(true);
      const sq = w.landmarks[0];
      const airKm = Math.hypot(g.flight.pos.x - sq.x, g.flight.pos.z - sq.z) / 1000;
      const downtownKm = Math.hypot(rw.x - sq.x, rw.z - sq.z) / 1000;
      return {
        airport: w.data.airport, menu: document.getElementById('menu')?.textContent.includes(w.data.airport),
        start, wet, blocked, flat: Math.round((hmax - hmin) * 10) / 10, inside, maxH: Math.round(maxH), run: Math.round(run ?? -1), crashed,
        airKm: Math.round(airKm * 10) / 10, downtownKm: Math.round(downtownKm * 10) / 10,
        size: w.data.size, buildings: w.data.boxes.length + w.data.polys.length,
      };
    });
    console.log('  ', JSON.stringify(r));
    check(`${city}: the airport is ${name}`, name.test(r.airport || ''), r.airport);
    if (lat !== null) check(`${city}: a runway start is at that airport`, Math.abs(r.start.lat - lat) < 0.03 && Math.abs(r.start.lon - lon) < 0.04, JSON.stringify(r.start));
    check(`${city}: the runway is inside the map`, r.inside);
    check(`${city}: the runway is dry`, r.wet === 0, `${r.wet} wet spots`);
    check(`${city}: nothing stands on the runway`, r.blocked === 0, `${r.blocked} blocked spots`);
    check(`${city}: the runway is flat`, r.flat < 3, `${r.flat} m`);
    check(`${city}: a plane takes off and climbs`, !r.crashed && r.maxH > 120, `${r.maxH} m up, run ${r.run} m`);
    check(`${city}: "Start in the air" is near downtown`, r.airKm < 5, `${r.airKm} km`);

    // The copter starts at the hospital helipad; the Ring Race has a real course.
    await openGame(page, `city=${city}&vehicle=heli&look=lego&mode=free`);
    const h = await page.evaluate(() => {
      const g = window.__game;
      g.start(false);
      const hp = g.world.data.helipad;
      return hp ? Math.hypot(g.flight.pos.x - hp.x, g.flight.pos.z - hp.z) : 0;
    });
    check(`${city}: the copter starts on the hospital helipad`, h < 30, `${Math.round(h)} m away`);
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=rings`);
    const ring = await page.evaluate(() => {
      const g = window.__game;
      g.start(false);
      const sq = g.world.landmarks[0];
      return { rings: g.game?.rings.length || 0, onGround: g.flight.onGround, fromDowntownKm: Math.round(Math.hypot(g.flight.pos.x - sq.x, g.flight.pos.z - sq.z) / 100) / 10 };
    });
    check(`${city}: the Ring Race has at least 7 rings`, ring.rings >= 7, JSON.stringify(ring));
    if (r.downtownKm > 10) check(`${city}: the Ring Race starts in the air over town (airport ${r.downtownKm} km out)`, !ring.onGround && ring.fromDowntownKm < 5, JSON.stringify(ring));

    if (OUT) {
      await openGame(page, `city=${city}&vehicle=plane&look=real&mode=free`);
      await page.evaluate(() => {
        const g = window.__game;
        g.start(false);
        const rw = g.world.runway;
        const T = g.flight.pos.constructor;
        g.photo = { pos: new T(rw.x - rw.fz * 1, rw.y + 2600, rw.z + rw.fx * 1 + 1), target: new T(rw.x, rw.y, rw.z) };
      });
      await page.waitForTimeout(5000);
      await page.screenshot({ path: `${OUT}/${city}-airport.png` });
    }
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
