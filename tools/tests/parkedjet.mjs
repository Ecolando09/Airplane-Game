// Plan 11: every jet parked at a real stand can be flown, not only the ones at the
// walk-in terminal's gates. A 1x robot beside one gets "✈️ FLY"; pressing it puts
// you in the captain's seat at that stand, in that airline's colours, ready for pushback, and
// the pushback leaves it on the way to the runway.
//
//   npx vite build && node tools/tests/parkedjet.mjs [city ...]
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const cities = process.argv.slice(2).length ? process.argv.slice(2) : ['denver', 'sanfrancisco'];
const stop = await serve();
const { browser, page } = await launch({ width: 900, height: 560 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  for (const city of cities) {
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const r = await page.evaluate(async () => {
      const g = window.__game;
      const { props, walk } = g.bot();
      const jet = props.items.find((x) => x.kind === 'jetliner2');
      g.start(false);
      g.transform();
      g.finishMorph();
      const T = walk.pos.constructor;
      // Stand beside its nose.
      const fx = -Math.sin(jet.yaw);
      const fz = -Math.cos(jet.yaw);
      const x = jet.x + fx * 24;
      const z = jet.z + fz * 24;
      walk.place(new T(x, g.world.heightAt(x, z), z), 0, null);
      walk.onGround = true;
      await new Promise((ok) => setTimeout(ok, 400)); // (a few frames: the FLY button)
      const verb = document.getElementById('driveVerb').textContent;
      const shown = !document.getElementById('driveBtn').hidden;
      g.action();
      const out = { verb, shown, vehicle: g.settings.vehicle, airliner: !!g.plane.airliner, tail: g.plane.tail, stage: g.airOps?.stage, held: !!jet.held };
      // Pushback: the tug pushes it back onto the taxilane, touching nothing.
      g.startPushback();
      for (let i = 0; i < 30 * 15 && g.airOps?.stage === 'push'; i++) g.opsStep(1 / 30, { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttleSet: 0 });
      out.after = g.airOps?.stage;
      out.crashed = !!g.flight.crashed;
      out.route = g.airOps?.route?.length || 0;
      return out;
    });
    console.log('  ', city, JSON.stringify(r));
    check(`${city}: beside a parked jet the robot gets "FLY"`, r.shown && /FLY/.test(r.verb), r.verb);
    check(`${city}: pressing it puts you in the jet, at the stand, ready for pushback`, r.airliner && r.held && r.stage === 'gate', JSON.stringify(r));
    check(`${city}: its pushback ends on the way to the runway, touching nothing`, r.after === 'taxi' && !r.crashed && r.route > 1, `${r.after} crashed=${r.crashed} route=${r.route}`);
    check(`${city}: in that airline's colours (green tail)`, r.tail === 0x237841, String(r.tail));
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
