// Record what rooms rely on staying the same between game versions: how many
// numbered colliders each city has, a sample of them, and where the first map
// objects lie. Run on the old build to write a snapshot, then on the new one to
// compare (plan 10: the airport must not renumber anything).
//
//   npx vite build && node tools/tests/idsnapshot.mjs write snap.json [city ...]
//   npx vite build && node tools/tests/idsnapshot.mjs check snap.json [city ...]
import { readFileSync, writeFileSync } from 'node:fs';
import { serve, launch, openGame, check, failed } from './helpers.mjs';

const [mode, file, ...rest] = process.argv.slice(2);
const cities = rest.length ? rest : ['spartanburg', 'fortcollins', 'denver', 'carbondale', 'stlouis', 'sanfrancisco', 'tokyo', 'singapore', 'hongkong'];
const stop = await serve();
const { browser, page } = await launch();
const snap = mode === 'check' ? JSON.parse(readFileSync(file, 'utf8')) : {};
try {
  for (const city of cities) {
    await openGame(page, `city=${city}&vehicle=plane&look=lego&mode=free`);
    const s = await page.evaluate(() => {
      const w = window.__game.world;
      const p = window.__game.bot().props;
      const n = w.byId.filter((c) => !c.airport).length;
      const sample = [];
      for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 40))) {
        const c = w.byId[i];
        sample.push(c.gone ? [i, 'gone'] : [i, c.t, Math.round(c.x ?? c.minx), Math.round(c.z ?? c.minz)]);
      }
      const props = p.items.slice(0, 400).filter((it) => typeof it.id === 'number').map((it) => [it.id, it.kind, Math.round(it.x), Math.round(it.z)]);
      return { n, sample, props, count: p.items.filter((it) => typeof it.id === 'number').length };
    });
    if (mode === 'write') {
      snap[city] = s;
      console.log(city, s.n, 'colliders,', s.count, 'map objects');
      continue;
    }
    const o = snap[city];
    if (!o) continue;
    check(`${city}: the same number of map colliders (${o.n})`, s.n === o.n, `${s.n}`);
    const moved = o.sample.filter(([i, t, x, z]) => {
      const now = s.sample.find((q) => q[0] === i);
      if (!now) return true;
      if (now[1] === 'gone') return false; // left out for the airport, number kept
      return now[1] !== t || Math.abs(now[2] - x) > 1 || Math.abs(now[3] - z) > 1;
    });
    check(`${city}: sampled colliders keep their numbers`, moved.length === 0, JSON.stringify(moved.slice(0, 3)));
    const kept = o.props.filter(([id, kind, x, z]) => {
      const now = s.props.find((q) => q[0] === id);
      return now && now[1] === kind;
    });
    check(`${city}: the map's objects keep their ids and kinds (first ${o.props.length})`, kept.length === o.props.length, `${kept.length}/${o.props.length}`);
    const samePlace = o.props.filter(([id, kind, x, z]) => {
      const now = s.props.find((q) => q[0] === id);
      return now && Math.abs(now[2] - x) <= 1 && Math.abs(now[3] - z) <= 1;
    });
    // Airport planes and fuel trucks may move to tie-down spots; nothing else should.
    const movedOther = o.props.filter(([id, kind]) => !samePlace.some((q) => q[0] === id) && !/plane|tanker|police|ambulance|firetruck/.test(kind));
    check(`${city}: only airport objects moved`, movedOther.length === 0, JSON.stringify(movedOther.slice(0, 3)));
  }
  if (mode === 'write') writeFileSync(file, JSON.stringify(snap));
} finally {
  await browser.close();
  stop();
}
process.exit(failed() ? 1 : 0);
