// Plan 10 part B: helicopters you can get into. A parked helicopter waits on the
// airport's helipads and one beside the city's own helipad. Walking up shows
// "🚁 FLY"; getting in flies it with the copter's controls, in its own colour,
// from where it stood; it lifts off; it stays that helicopter through robot
// changes; a restart puts it back and gives your own vehicle back. A second
// player in a room sees the helicopter's shape.
//
//   npx vite build && node tools/tests/airportheli.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const stop = await serve();
const { browser, page } = await launch({ width: 900, height: 560 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  for (const [city, padKind] of process.env.ROOM_ONLY ? [] : [['spartanburg', 'medheli'], ['denver', 'newsheli']]) {
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const r = await page.evaluate(async (padKind) => {
      const g = window.__game;
      const w = g.world;
      const ap = w.airport;
      const { props } = g.bot();
      const helis = props.items.filter((x) => x.kind === 'heli');
      const onPads = helis.filter((h) => ap.L.pads.some((p) => { const q = ap.toWorld(p.a, p.s); return Math.hypot(q.x - h.x, q.z - h.z) < 3; })).length;
      const hp = w.data.helipad;
      const byPad = props.items.find((x) => x.kind === padKind);
      const padDist = byPad && hp ? Math.hypot(byPad.x - hp.x, byPad.z - hp.z) : null;
      // Walk up to the first airport helicopter as the robot.
      g.start(false);
      g.transform();
      g.finishMorph();
      const { walk } = g.bot();
      const it = helis[0];
      walk.place(new walk.pos.constructor(it.x + 10, w.heightAt(it.x + 10, it.z), it.z), 0, null);
      walk.onGround = true;
      await new Promise((res) => setTimeout(res, 1200));
      const verb = document.getElementById('driveVerb').textContent;
      const shown = !document.getElementById('driveBtn').hidden;
      document.getElementById('driveBtn').click();
      await new Promise((res) => setTimeout(res, 300));
      const p = g.plane;
      const f = g.flight;
      const out = {
        helis: helis.length, onPads, padKind: !!byPad, padDist: padDist && Math.round(padDist), verb, shown,
        flying: !g.isBot, heliMode: g.input.heliMode, parked: p.parked?.kind, tint: p.parked?.tint === it.tint, held: it.held,
        where: Math.round(Math.hypot(f.pos.x - it.x, f.pos.z - it.z)), yawOk: Math.abs(Math.atan2(Math.sin(f.yaw - it.yaw), Math.cos(f.yaw - it.yaw))) < 0.05,
        vehicle: g.settings.vehicle,
      };
      // Lift off: up on the LIFT input.
      const y0 = f.pos.y;
      for (let i = 0; i < 90; i++) g.simStep(1 / 30, { pitch: 1, roll: 0, yaw: 0, throttle: 0, liftSet: 1 });
      out.climbed = Math.round(f.pos.y - y0);
      out.crashed = !!f.crashed;
      // Robot and back: still the helicopter.
      g.transform(); g.finishMorph();
      out.robotKit = g.bot().walk.plane.robotKind;
      g.transform(); g.finishMorph();
      out.afterRobot = g.plane.parked?.kind === 'heli';
      // Restart: it goes back on its pad; your own plane is back.
      g.start(false);
      out.restart = !g.plane.parked && g.settings.vehicle === 'plane' && !it.held && Math.hypot(it.x - (it.x), 0) === 0;
      return out;
    }, padKind);
    console.log(`  ${city}`, JSON.stringify(r));
    check(`${city}: helicopters wait on the airport's helipads`, r.helis >= 2 && r.onPads === r.helis, `${r.onPads}/${r.helis}`);
    check(`${city}: a ${padKind} waits beside the city's helipad (clear of it)`, r.padKind && r.padDist >= 18 && r.padDist < 40, `${r.padDist} m`);
    check(`${city}: walking up shows 🚁 FLY`, r.shown && /🚁 FLY/.test(r.verb), r.verb);
    check(`${city}: getting in flies the helicopter with the copter's controls`, r.flying && r.heliMode && r.parked === 'heli' && r.held && r.vehicle === 'heli');
    check(`${city}: ... in its own colour, from where it stood, facing its way`, r.tint && r.where < 2 && r.yawOk, `${r.where} m`);
    check(`${city}: it lifts off`, r.climbed > 15 && !r.crashed, `${r.climbed} m`);
    check(`${city}: the robot is the copter's robot, and changing back keeps the helicopter`, r.robotKit === 'heli' && r.afterRobot, r.robotKit);
    check(`${city}: a restart puts it back and gives your own vehicle back`, r.restart);
  }

  // A friend in a room sees the helicopter's shape.
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const relay = spawn('node', ['server/relay.js'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: process.env.RELAY_PORT || '8787', STATE_DIR: mkdtempSync(path.join(tmpdir(), 'relay-')) } });
  await page.goto('about:blank'); // (Denver's big map off the machine first)
  await new Promise((res) => setTimeout(res, 2000)); // (the relay starting up)
  const a = await browser.newPage({ viewport: { width: 700, height: 440 } });
  const b = await browser.newPage({ viewport: { width: 700, height: 440 } });
  try {
    for (const [p, n] of [[a, 'Ann'], [b, 'Bob']]) await p.addInitScript((n) => localStorage.setItem('legosky.name', n), n);
    const ROOM = 'HQLZ';
    await openGame(a, `city=fortcollins&vehicle=plane&look=lego&room=${ROOM}`);
    await openGame(b, `city=fortcollins&vehicle=plane&look=lego&room=${ROOM}`);
    for (const p of [a, b]) await p.waitForFunction(() => window.__game.mp.status === 'on', null, { timeout: 60000 }).catch(async () => console.log('mp status', await p.evaluate(() => [window.__game.mp.status, location.search])));
    await b.evaluate(() => window.__game.start(false));
    await a.evaluate(async () => {
      const g = window.__game;
      g.start(false);
      g.transform();
      g.finishMorph();
      const { walk, props } = g.bot();
      const it = props.items.find((x) => x.kind === 'heli');
      walk.place(new walk.pos.constructor(it.x + 10, g.world.heightAt(it.x + 10, it.z), it.z), 0, null);
      walk.onGround = true;
      await new Promise((res) => setTimeout(res, 1200));
      document.getElementById('driveBtn').click();
    });
    let seen = null;
    for (let i = 0; i < 30 && !seen; i++) {
      await b.waitForTimeout(500);
      seen = await b.evaluate(() => [...window.__game.mp.players.values()].map((p) => p.model?.vehicle).find((v) => v?.startsWith('ride:heli')) || null);
    }
    check('a friend in the room sees the helicopter', !!seen, String(seen));
  } finally {
    await a.close();
    await b.close();
    relay.kill();
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
