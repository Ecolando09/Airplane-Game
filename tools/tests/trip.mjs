// Plan 10 part C3: the trip through the terminal. The Mini robot is put at each
// station in turn and presses the action button; each step lights the next icon on
// the boarding-pass strip; the security barrier and the gate door open only at
// their steps; the security wall blocks everywhere but its opening; walking down
// the jet bridge boards; a restart resets everything.
//
//   npx vite build && node tools/tests/trip.mjs [city]
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const city = process.argv[2] || 'denver';
const stop = await serve();
const { browser, page } = await launch({ width: 1000, height: 620 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
  const r = await page.evaluate(() => {
    const g = window.__game;
    const ap = g.world.airport;
    const T = g.flight.pos.constructor;
    g.start(false);
    g.transform();
    g.finishMorph();
    const { walk } = g.bot();
    walk.setSize(0.125);
    const trip = g.trip;
    const out = { steps: [] };
    const at = (u, v) => {
      const p = ap.toWorld(ap.tu(u), ap.tv(v));
      walk.place(new T(p.x, ap.y, p.z), 0, null);
      walk.onGround = true;
      walk.vel.set(0, 0, 0);
      g.updateAirportPrompt(1 / 60);
      return g.airportPrompt?.verb || null;
    };
    const strip = () => [...document.querySelectorAll('#tripStrip span')].findIndex((s) => s.classList.contains('now'));
    const walkTo = (u, v, secs = 6) => {
      const p = ap.toWorld(ap.tu(u), ap.tv(v));
      for (let i = 0; i < secs * 60; i++) {
        walk.yaw = Math.atan2(-(p.x - walk.pos.x), -(p.z - walk.pos.z));
        walk.update(1 / 60, { pitch: Math.hypot(p.x - walk.pos.x, p.z - walk.pos.z) > 0.4 ? 1 : 0, roll: 0, yaw: 0, brake: false, run: false });
        g.updateAirportPrompt(1 / 60);
      }
      return ap.toTerm(walk.pos.x, walk.pos.z);
    };
    // 1: come in (the trip starts, the strip shows).
    at(-30, 3);
    out.started = trip.active && !document.getElementById('tripStrip').hidden;
    out.arrows = trip.arrows.count;
    // Before scanning, the barrier stops you in the lane.
    const lane = ap.lanes[0];
    const lu = (lane.u0 + lane.u1) / 2;
    at(lu, 15);
    out.barrierShut = walkTo(lu, 22, 4).v < 17.5;
    // The security wall stops you away from its opening.
    at(-6.2, 14.5); // (between the last desk and the opening)
    out.wallStops = walkTo(-6.2, 19, 4).v < 16;
    // 2: suitcase.
    const S = ap.stations;
    const rackP = at(S.rack[0].u, S.rack[0].v);
    g.action();
    out.steps.push({ at: 'rack', prompt: rackP, hasCase: !!trip.caseColour, strip: strip() });
    // 3: ticket.
    const kP = at(S.kiosks[0].u, S.kiosks[0].v);
    g.action();
    out.steps.push({ at: 'kiosk', prompt: kP, ticket: trip.ticket?.gate?.name, strip: strip() });
    // 4: check the bag.
    const dP = at(S.desks[0].u, S.desks[0].v);
    g.action();
    out.steps.push({ at: 'desk', prompt: dP, checked: trip.checked, strip: strip() });
    // 5: scan the pass: the barrier opens (only now).
    const barrierBefore = ap.barriers.every((b) => !b.c.dead);
    const sP = at(S.scan[0].u, S.scan[0].v);
    g.action();
    out.steps.push({ at: 'scan', prompt: sP, barrierBefore, open: ap.barriers.every((b) => b.c.dead), strip: strip() });
    // 6: walk through the arch: all clear (after the wand, if it beeps).
    at(lu, 18.5);
    walkTo(lu, 23, 5);
    out.steps.push({ at: 'arch', cleared: trip.cleared, strip: strip() });
    // The gate door is shut before boarding.
    const gate = trip.ticket.gate;
    out.doorShut = !gate.door.dead;
    at(gate.u, 40);
    out.doorStops = walkTo(gate.u, 44, 3).v < 41.2;
    // 7: board at the gate desk: the door opens.
    const bP = at(gate.desk.u, gate.desk.v);
    g.action();
    out.steps.push({ at: 'gate', prompt: bP, open: gate.door.dead, strip: strip() });
    // 8: walk down to the plane.
    at(gate.u, 40);
    walkTo(gate.u, 44.6, 5);
    out.boarded = trip.done;
    out.trips = g.logbook.trips || 0;
    // A restart resets everything.
    g.start(false);
    out.reset = !trip.active && !trip.ticket && !gate.door.dead && ap.barriers.every((b) => !b.c.dead) && document.getElementById('tripStrip').hidden;
    return out;
  });
  console.log('  ', JSON.stringify(r));
  const [rack, kiosk, desk, scan, arch, board] = r.steps;
  check('coming in starts the trip: the strip shows and arrows lead on', r.started && r.arrows > 3, `${r.arrows} arrows`);
  check('the security gate is shut until the pass is scanned', r.barrierShut);
  check('the security wall stops you away from its opening', r.wallStops);
  check('the rack: TAKE A SUITCASE', /TAKE A SUITCASE/.test(rack.prompt || '') && rack.hasCase, JSON.stringify(rack));
  check('a kiosk: GET TICKET (a gate with a jet)', /GET TICKET/.test(kiosk.prompt || '') && !!kiosk.ticket, JSON.stringify(kiosk));
  check('... the strip lights the bag next', kiosk.strip === 1, `${kiosk.strip}`);
  check('a desk: CHECK BAG', /CHECK BAG/.test(desk.prompt || '') && desk.checked && desk.strip === 2, JSON.stringify(desk));
  check('security: SCAN PASS opens the barrier (shut before)', /SCAN PASS/.test(scan.prompt || '') && scan.barrierBefore && scan.open, JSON.stringify(scan));
  check('walking through the arch: all clear, the strip lights the gate', arch.cleared && arch.strip === 3, JSON.stringify(arch));
  check('the gate door is shut (and solid) before boarding', r.doorShut && r.doorStops);
  check('the gate desk: BOARD opens the door', /BOARD/.test(board.prompt || '') && board.open && board.strip === 4, JSON.stringify(board));
  check('walking down the jet bridge boards (counted in the logbook)', r.boarded && r.trips >= 1);
  check('a restart resets the trip, the barriers and the gate door', r.reset);
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
