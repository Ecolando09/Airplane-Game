// Redbird (Robin's car) and Bibi (Batgirl's motorcycle): in the menu, each
// starts as a car, drives, turns into a flying car that takes off, then into
// its robot (Robin or Batgirl, with a cape that streams out as it runs), and
// back into the car on the ground. Pass a folder to save screenshots.
import { mkdirSync } from 'node:fs';
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const OUT = process.argv[2] || '';
if (OUT) mkdirSync(OUT, { recursive: true });
const stop = await serve();
const { browser, page } = await launch({ width: 960, height: 600 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

async function photo(name, side, dist) {
  if (!OUT) return;
  await page.evaluate(({ side, dist }) => {
    const g = window.__game;
    const f = g.flight;
    const T = f.pos.constructor;
    const fw = f.forward.clone().setY(0).normalize();
    const rt = new T(-fw.z, 0, fw.x);
    const bot = g.isBot;
    const c = f.pos.clone().add(new T(0, bot ? 6.8 : 0.6, 0));
    const d = dist || (bot ? 22 : 9);
    g.photo = { pos: c.clone().addScaledVector(fw, side * d).addScaledVector(rt, side * -d * 0.5).add(new T(0, bot ? 2.5 : 2.6, 0)), target: c };
  }, { side, dist });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  await page.evaluate(() => (window.__game.photo = null));
}

try {
  await openGame(page, 'city=spartanburg&vehicle=plane&look=lego&mode=free');
  for (const [v, who, name] of [['redbird', 'redbird', 'Redbird'], ['bibi', 'bibi', 'Bibi']]) {
    const inMenu = await page.evaluate((v) => !!document.querySelector(`#segVehicle [data-v="${v}"]`) && !!document.querySelector(`#rgVehicle option[value="${v}"]`), v);
    check(`${name}: in the vehicle menu and the room-game list`, inMenu);
    await page.evaluate((v) => document.querySelector(`#segVehicle [data-v="${v}"]`).click(), v);
    await page.waitForFunction((v) => window.__game.plane?.kind === v, v, { timeout: 60000, polling: 300 });
    const r = await page.evaluate(() => {
      const g = window.__game;
      g.start(false);
      const f = g.flight;
      const out = { car: !!f.isCar, chip: document.getElementById('botChip').textContent };
      const x0 = f.pos.x;
      const z0 = f.pos.z;
      for (let s = 0; s < 4; s += 1 / 60) g.step(1 / 60, { pitch: 1, roll: 0, yaw: 0, brake: false, throttle: 0 });
      out.mph = f.speed * 2.237;
      out.moved = Math.hypot(f.pos.x - x0, f.pos.z - z0);
      return out;
    });
    check(`${name}: starts as a car and drives off`, r.car && r.chip === '🛫' && r.mph > 50 && r.moved > 50, JSON.stringify(r));
    await page.evaluate(() => window.__game.start(false));
    await photo(`${v}-car-front`, 1);
    await photo(`${v}-car-back`, -1);
    const fly = await page.evaluate(async () => {
      const g = window.__game;
      g.transform();
      for (let i = 0; i < 40 && g.plane.flightForm < 0.99; i++) await new Promise((res) => setTimeout(res, 500));
      const f = g.flight;
      const out = { car: !!f.isCar, form: g.plane.flightForm };
      const y0 = f.pos.y;
      for (let s = 0; s < 14; s += 1 / 60) g.step(1 / 60, { pitch: s > 7 ? 0.6 : 0, roll: 0, yaw: 0, brake: false, throttleSet: 1, throttle: 0 });
      out.up = f.pos.y - y0;
      out.crashed = f.crashed;
      return out;
    });
    check(`${name}: turns into a flying car that takes off`, !fly.car && fly.form > 0.9 && fly.up > 30 && !fly.crashed, JSON.stringify(fly));
    await photo(`${v}-fly`, -1, 14);
    const bot = await page.evaluate(async (who) => {
      const g = window.__game;
      g.transform();
      g.finishMorph();
      const w = g.bot().walk;
      w.place(new w.pos.constructor(w.pos.x, g.world.heightAt(w.pos.x, w.pos.z), w.pos.z), w.yaw, null);
      w.onGround = true;
      const kind = w.plane.robotKind;
      // Run: the cape streams out behind.
      const capeZ = () => {
        let z = 0;
        w.plane.group.traverse((o) => {
          if (o.isMesh && o.geometry?.type === 'PlaneGeometry' && o.material.side === 0) {
            const a = o.geometry.attributes.position;
            for (let i = 0; i < a.count; i++) z = Math.max(z, a.getZ(i));
          }
        });
        return z;
      };
      for (let i = 0; i < 30; i++) w.plane.animate({ speed: 0, onGround: true, vy: 0 }, 1 / 30);
      const still = capeZ();
      for (let i = 0; i < 60; i++) w.plane.animate({ speed: 30, onGround: true, vy: 0 }, 1 / 30);
      const run = capeZ();
      return { bot: g.isBot, kind, still, run };
    }, who);
    check(`${name}: then its robot (${v === 'redbird' ? 'Robin' : 'Batgirl'})`, bot.bot && bot.kind === who, JSON.stringify(bot));
    check(`${name}: the robot has a cape that streams out behind as it runs`, bot.run > bot.still + 2, `${bot.still.toFixed(1)} -> ${bot.run.toFixed(1)} m`);
    await page.waitForTimeout(800);
    await photo(`${v}-robot-front`, 1);
    await photo(`${v}-robot-back`, -1);
    const back = await page.evaluate(async () => {
      const g = window.__game;
      await new Promise((res) => setTimeout(res, 1500));
      g.transform();
      g.finishMorph();
      return { bot: g.isBot, car: !!g.flight.isCar, kind: g.plane.kind };
    });
    check(`${name}: the robot on the ground changes back into the car`, !back.bot && back.car, JSON.stringify(back));
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
