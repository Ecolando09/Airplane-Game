// Pictures of each city's airport for the owner: from above, from the apron,
// and at night, in the Lego and Realistic looks.
//
//   npx vite build && node tools/tests/shots-airport.mjs <dir> [city ...] [--looks lego,real] [--night]
import { serve, launch, openGame } from './helpers.mjs';

const args = process.argv.slice(2);
const OUT = args[0];
const li = args.indexOf('--looks');
const looks = li >= 0 ? args[li + 1].split(',') : ['lego'];
const night = args.includes('--night');
const cities = args.slice(1).filter((a, i, l) => !a.startsWith('--') && l[i - 1] !== '--looks');
const list = cities.length ? cities : ['spartanburg', 'fortcollins', 'denver', 'carbondale', 'stlouis', 'sanfrancisco', 'tokyo', 'singapore', 'hongkong'];
const stop = await serve();
const { browser, page } = await launch({ width: 1280, height: 760 });
try {
  for (const look of looks) {
    for (const city of list) {
      await openGame(page, `city=${city}&vehicle=plane&look=${look}&mode=free`);
      const views = await page.evaluate(() => {
        const g = window.__game;
        g.start(false);
        const ap = g.world.airport;
        const L = ap.L;
        const y = ap.y;
        const at = (a, s, h) => ({ ...ap.toWorld(a, s), y: y + h });
        return {
          above: [at(L.a0 - 60, -260, 420), at(L.a0, 180, 0)],
          apron: [at(L.a0 - 140, 110, 30), at(L.a0 + 20, 220, 5)],
          front: [at(L.a0 + 60, 330, 25), at(L.a0, 220, 6)],
        };
      });
      const shots = night ? ['apron'] : ['above', 'apron', 'front'];
      if (night) await page.evaluate(() => { window.__game.prefs.sky = 'night'; window.__game.applySky(); });
      for (const v of shots) {
        await page.evaluate(([p, t]) => {
          const g = window.__game;
          const T = g.flight.pos.constructor;
          g.photo = { pos: new T(p.x, p.y, p.z), target: new T(t.x, t.y, t.z) };
        }, views[v]);
        await page.waitForTimeout(3500);
        await page.screenshot({ path: `${OUT}/airport-${city}-${look}-${night ? 'night' : v}.png` });
      }
      if (night) await page.evaluate(() => { window.__game.prefs.sky = 'day'; window.__game.applySky(); });
    }
  }
} finally {
  await browser.close();
  stop();
}
