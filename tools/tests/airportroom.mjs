// Plan 10 parts C and D in a room: two players in the same city. A friend sees you
// as a Mini robot inside the terminal, then as the airliner once you've boarded;
// the two of you get tickets for different gates.
//
//   npx vite build && node tools/tests/airportroom.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const relay = spawn('node', ['server/relay.js'], { cwd: root, stdio: 'ignore', env: { ...process.env, PORT: process.env.RELAY_PORT || '8787', STATE_DIR: mkdtempSync(path.join(tmpdir(), 'relay-')) } });
const stop = await serve();
const { browser, page: a } = await launch({ width: 760, height: 480 });
const b = await browser.newPage({ viewport: { width: 760, height: 480 } });
const errors = [];
for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));
const ROOM = 'JQPZ';
for (const [p, n] of [[a, 'Ann'], [b, 'Bob']]) await p.addInitScript((n) => localStorage.setItem('legosky.name', n), n);
const intoTerminal = (p) => p.evaluate(() => {
  const g = window.__game;
  g.start(false);
  g.transform();
  g.finishMorph();
  const ap = g.world.airport;
  const { walk } = g.bot();
  walk.setSize(0.125);
  const q = ap.toWorld(ap.tu(-18), ap.tv(4.4));
  walk.place(new walk.pos.constructor(q.x, ap.y, q.z), 0, null);
  walk.onGround = true;
  g.updateAirportPrompt(1 / 60);
});
try {
  await openGame(a, `city=fortcollins&vehicle=plane&look=lego&room=${ROOM}`);
  await openGame(b, `city=fortcollins&vehicle=plane&look=lego&room=${ROOM}`);
  for (const p of [a, b]) await p.waitForFunction(() => window.__game.mp.status === 'on', null, { timeout: 60000 });
  await intoTerminal(a);
  await intoTerminal(b);
  // Both get tickets at a kiosk.
  const gates = [];
  for (const p of [a, b]) {
    gates.push(await p.evaluate(() => {
      const g = window.__game;
      const ap = g.world.airport;
      const k = ap.stations.kiosks[0];
      const q = ap.toWorld(ap.tu(k.u), ap.tv(k.v));
      g.bot().walk.place(new g.flight.pos.constructor(q.x, ap.y, q.z), 0, null);
      g.updateAirportPrompt(1 / 60);
      g.action();
      return g.trip.ticket?.gate?.name;
    }));
  }
  // Bob sees Ann as a Mini robot.
  let mini = null;
  for (let i = 0; i < 30 && !mini; i++) {
    await b.waitForTimeout(400);
    mini = await b.evaluate(() => [...window.__game.mp.players.values()].find((p) => p.bot && p.size === 0.125) ? 'mini' : null);
  }
  check('a friend sees you as a Mini robot inside the terminal', mini === 'mini');
  check('two players get tickets for different gates', gates[0] && gates[1] && gates[0] !== gates[1], gates.join(' / '));
  // Ann boards: Bob sees an airliner.
  await a.evaluate(() => {
    const g = window.__game;
    g.boardAirliner(g.trip.ticket.gate);
  });
  let jet = null;
  for (let i = 0; i < 30 && !jet; i++) {
    await b.waitForTimeout(400);
    jet = await b.evaluate(() => [...window.__game.mp.players.values()].map((p) => p.model?.vehicle).find((v) => v === 'airliner') || null);
  }
  check('... then as the airliner once you have boarded', jet === 'airliner', String(jet));
  // Ann's jet is gone from its gate for Bob too.
  const gone = await b.evaluate(() => window.__game.bot().props.items.filter((x) => x.kind === 'airliner' && x.held).length);
  check('the jet Ann took is gone from its gate for Bob', gone === 1, `${gone}`);
  check('no errors in the pages', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  relay.kill();
  stop();
}
process.exit(failed() ? 1 : 0);
