import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LEGO, legoMaterial, isLego } from './lego.js';
import { carModel, carWheels, wheelGeometry, otherModel } from './vehicles.js';

/** A detailed car (plan 05 part 1g) in the city's style: body, lamps and wheels as one geometry list. */
const carParts = (kind) => (style) => {
  const m = carModel(kind, style);
  const parts = [m.body, m.lamps];
  for (const [x, z, r] of carWheels(kind)) parts.push(wheelGeometry(r, style).translate(x, r, z));
  return parts;
};
const detailed = (kind) => (style) => otherModel(kind, style);

// Loose objects lying around the city that the robot can pick up and throw:
// cars in parking lots, shipping containers in industrial yards, picnic tables
// in parks, boulders and logs in the woods, boats along the shore, kegs outside
// breweries, small planes at the airport and so on. Each kind is one instanced
// mesh; an object that is picked up leaves its instance and comes back as one
// wherever it lands.

const TINTS = [LEGO.red, LEGO.blue, LEGO.yellow, LEGO.white, LEGO.green, LEGO.orange, LEGO.medAzure, LEGO.darkRed];

/** A geometry painted one color (colors are per vertex so a whole object is one mesh). */
function part(geo, hex, x = 0, y = 0, z = 0) {
  const g = geo.toNonIndexed();
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}
const box = (w, h, d, hex, x, y, z) => part(new THREE.BoxGeometry(w, h, d), hex, x, y, z);
const cyl = (r, h, hex, x, y, z, rot) => {
  const g = new THREE.CylinderGeometry(r, r, h, 10);
  if (rot === 'x') g.rotateZ(Math.PI / 2);
  if (rot === 'z') g.rotateX(Math.PI / 2);
  return part(g, hex, x, y, z);
};
const WHITE = 0xffffff; // white parts take the object's own tint
const wheels = (xs, zs, r = 0.5) => xs.flatMap((x) => zs.map((z) => cyl(r, 0.4, LEGO.black, x, r, z, 'x')));

// name: what the game calls it; r: rough radius in meters (for grabbing and
// hitting things); tint: comes in several colors.
const KINDS = {
  car: { drive: true, name: 'car', r: 3.2, tint: true, model: 'sedan', make: carParts('sedan') },
  suv: { drive: true, name: 'SUV', r: 3.3, tint: true, model: 'suv', make: carParts('suv') },
  pickup: { drive: true, name: 'pickup truck', r: 3.3, tint: true, model: 'pickup', make: carParts('pickup') },
  van: { drive: true, name: 'van', r: 3.3, tint: true, model: 'van', make: carParts('van') },
  sports: { drive: true, name: 'sports car', r: 3.1, tint: true, model: 'sports', make: carParts('sports') },
  taxi: { drive: true, name: 'taxi', r: 3.2, tint: true, model: 'taxi', make: carParts('taxi') },
  kei: { drive: true, name: 'kei van', r: 2.6, tint: true, model: 'kei', make: carParts('kei') },
  bus: { drive: true, name: 'school bus', r: 5.5, make: detailed('bus') },
  container: { name: 'shipping container', r: 5, tint: true, make: () => [
    box(3.2, 3.4, 9.5, WHITE, 0, 1.7, 0), box(3.3, 0.3, 9.6, LEGO.darkGray, 0, 3.3, 0), box(2.6, 2.8, 0.2, LEGO.lightGray, 0, 1.7, 4.8)] },
  dumpster: { name: 'dumpster', r: 2.6, make: () => [
    box(3.6, 2, 2.4, LEGO.green, 0, 1.2, 0), box(3.8, 0.3, 2.6, LEGO.black, 0, 2.3, 0), ...wheels([-1.5, 1.5], [-0.9, 0.9], 0.3)] },
  table: { name: 'picnic table', r: 2.4, make: () => [
    box(4, 0.3, 1.8, LEGO.reddishBrown, 0, 1.6, 0), box(4, 0.25, 0.7, LEGO.reddishBrown, 0, 0.9, -1.5), box(4, 0.25, 0.7, LEGO.reddishBrown, 0, 0.9, 1.5),
    box(0.3, 1.6, 3.6, LEGO.brown, -1.5, 0.8, 0), box(0.3, 1.6, 3.6, LEGO.brown, 1.5, 0.8, 0)] },
  boulder: { name: 'boulder', r: 2.6, make: () => [part(new THREE.DodecahedronGeometry(2.6, 0), 0x8d8f8a, 0, 1.9, 0)] },
  log: { name: 'log', r: 3, make: () => [cyl(0.9, 7, LEGO.reddishBrown, 0, 0.9, 0, 'x'), cyl(0.7, 0.2, LEGO.tan, 3.55, 0.9, 0, 'x'), cyl(0.7, 0.2, LEGO.tan, -3.55, 0.9, 0, 'x')] },
  // Horses (Papa Doug's place): body, legs, neck and head take the coat color; mane, tail and hooves stay dark.
  horse: { name: 'horse', r: 2.6, tint: true, make: () => [
    box(3.2, 1.5, 1.3, WHITE, 0, 2.6, 0),
    ...[[-1.2, -0.42], [-1.2, 0.42], [1.2, -0.42], [1.2, 0.42]].flatMap(([x, z]) => [box(0.38, 1.9, 0.38, WHITE, x, 0.95, z), box(0.42, 0.3, 0.42, LEGO.black, x, 0.15, z)]),
    part(new THREE.BoxGeometry(0.7, 1.8, 0.65).rotateZ(-0.55), WHITE, 1.85, 3.6, 0),
    part(new THREE.BoxGeometry(0.2, 1.8, 0.3).rotateZ(-0.55), LEGO.black, 1.55, 3.85, 0),
    box(1.3, 0.62, 0.6, WHITE, 2.55, 4.3, 0),
    box(0.18, 0.4, 0.14, WHITE, 2.15, 4.75, -0.18), box(0.18, 0.4, 0.14, WHITE, 2.15, 4.75, 0.18),
    part(new THREE.BoxGeometry(0.3, 1.6, 0.3).rotateZ(-0.35), LEGO.black, -1.85, 2.3, 0)] },
  hay: { name: 'hay bale', r: 2, make: () => [cyl(1.8, 2.6, 0xd8b84a, 0, 1.8, 0, 'x'), cyl(1.85, 0.2, 0xb8962a, 0, 1.8, 0, 'x')] },
  cart: { drive: true, name: 'golf cart', r: 2, make: detailed('cart') },
  ball: { name: 'giant soccer ball', r: 2.2, bouncy: true, make: () => [
    part(new THREE.IcosahedronGeometry(2.2, 1), LEGO.white, 0, 2.2, 0), part(new THREE.IcosahedronGeometry(2.24, 0), LEGO.black, 0, 2.2, 0).scale(1, 1, 1)] },
  umbrella: { name: 'beach umbrella', r: 2.4, tint: true, make: () => [
    cyl(0.12, 4, LEGO.lightGray, 0, 2, 0), part(new THREE.ConeGeometry(2.6, 1.2, 8), WHITE, 0, 4.3, 0)] },
  boat: { drive: true, water: true, name: 'boat', r: 3.6, tint: true, floats: true, make: detailed('boat') },
  // One of a kind, on Horsetooth Reservoir in Fort Collins. proper: a name, so no "the";
  // label: a name sign floats over it while it's tied up.
  pontoon: { drive: true, water: true, name: "Nan's pontoon", proper: true, label: "Nan's pontoon", r: 4.4, floats: true, make: detailed('pontoon') },
  keg: { name: 'beer keg', r: 1.6, make: () => [
    cyl(1.3, 2.6, 0xc0c6cc, 0, 1.3, 0), cyl(1.36, 0.25, 0x8d949b, 0, 0.5, 0), cyl(1.36, 0.25, 0x8d949b, 0, 2.1, 0)] },
  plane: { drive: true, fly: true, name: 'parked plane', r: 5, tint: true, make: detailed('plane') },
  tanker: { drive: true, name: 'fuel truck', r: 4.5, make: detailed('tanker') },
  // Helicopters to fly (plan 10 part B): at the airport's helipads and by the hospital's pad.
  heli: { drive: true, fly: true, lift: true, name: 'helicopter', r: 5.5, tint: true, make: detailed('heli') },
  medheli: { drive: true, fly: true, lift: true, name: 'medical helicopter', r: 5.5, make: detailed('medheli') },
  newsheli: { drive: true, fly: true, lift: true, name: 'news helicopter', r: 5.5, make: detailed('newsheli') },
  // The airport (plan 10 parts A and D): jets at the gates (the boardable one flies), and ground vehicles.
  airliner: { drive: true, fly: true, airliner: true, name: 'airliner', r: 16, make: detailed('airliner') },
  jetliner: { drive: true, fly: true, airliner: true, name: 'airliner', r: 16, make: detailed('jetliner') },
  jetliner2: { drive: true, fly: true, airliner: true, name: 'airliner', r: 16, make: detailed('jetliner2') },
  jetliner3: { drive: true, fly: true, airliner: true, name: 'airliner', r: 16, make: detailed('jetliner3') },
  tug: { drive: true, name: 'baggage tug', r: 1.8, make: detailed('tug') },
  pushback: { drive: true, name: 'pushback tractor', r: 3, make: detailed('pushback') },
  stairs: { drive: true, name: 'stairs truck', r: 3.5, make: detailed('stairs') },
  marble: { name: 'marble block', r: 2.4, make: () => [box(3.4, 2.6, 3.4, 0xf2f1ec, 0, 1.3, 0), box(3.45, 0.15, 3.45, 0xd9d6cc, 0, 1.6, 0)] },
  truck: { drive: true, chime: true, name: 'ice cream truck', r: 3.6, make: detailed('truck') },
  // Emergency vehicles: flashing lights and a siren (switched on and off while driving).
  police: { drive: true, emergency: true, name: 'police car', r: 3.2, make: detailed('police') },
  ambulance: { drive: true, emergency: true, name: 'ambulance', r: 3.9, make: detailed('ambulance') },
  firetruck: { drive: true, emergency: true, name: 'fire truck', r: 5.2, make: detailed('firetruck') },
};

// What turns up on each kind of ground, and how many of each ground type at most.
const LAND = {
  paved: { kinds: ['car', 'suv', 'container', 'dumpster', 'pickup', 'car', 'van', 'sports'], max: 260 },
  campus: { kinds: ['bus', 'car', 'table', 'suv'], max: 70 },
  park: { kinds: ['table', 'table', 'truck'], max: 150 },
  forest: { kinds: ['boulder', 'log', 'log'], max: 110 },
  golf: { kinds: ['cart'], max: 40 },
  pitch: { kinds: ['ball'], max: 35 },
  track: { kinds: ['ball'], max: 10 },
  sand: { kinds: ['umbrella', 'ball'], max: 40 },
};
// Emergency vehicles near landmarks whose names fit, placed last so everything else keeps its place.
const EMERGENCY_NAMED = [
  [/hospital|medical|clinic|health/i, 'ambulance', 2], [/fire/i, 'firetruck', 2], [/police|sheriff|court|city hall|capitol|county/i, 'police', 2],
];
// Landmarks whose names hint at what's lying around them.
const NAMED = [
  [/brew|beer|distill|pub\b/i, 'keg', 4], [/quarry|marble/i, 'marble', 6],
  [/stadium|field|arena|dome|coors|oracle|busch/i, 'ball', 3], [/pier|ferry|harbou?r|marina|lake|reservoir|wharf|bay\b/i, 'boat', 4],
  [/market|square|museum|zoo|mall|plaza/i, 'truck', 2], [/airport|airstrip|air base/i, 'plane', 2],
];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class Props {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.items = []; // { id, kind, x, y, z, yaw, tint, idx, held, scale }
    this.byId = new Map(); // shared ids: the same object has the same id for every player in a room
    this.kinds = {};
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._up = new THREE.Vector3(0, 1, 0);
    // The map's objects go where older versions put them (before the airport), so shared ids match.
    world.legacy?.(true);
    try {
      this._place();
    } finally {
      world.legacy?.(false);
    }
    this._placeAirport?.();
    // One instanced mesh per kind, with room for extra ones (cars taken off the road).
    const mat = legoMaterial({ vertexColors: true });
    const counts = {};
    for (const it of this.items) counts[it.kind] = (counts[it.kind] || 0) + 1;
    const style = isLego() ? 'lego' : 'real';
    for (const [key, def] of Object.entries(KINDS)) {
      const geo = mergeGeometries(def.make(style));
      geo.computeVertexNormals();
      const cap = (counts[key] || 0) + (def.model ? 60 : 8); // room for cars taken off the road
      const im = new THREE.InstancedMesh(geo, mat, cap);
      im.count = 0;
      im.castShadow = true;
      im.frustumCulled = false;
      scene.add(im);
      this.kinds[key] = { ...def, key, geo, im, mat, cap };
    }
    const placed = this.items;
    this.items = [];
    this.localN = 0;
    this.localTag = Math.random().toString(36).slice(2, 6); // keeps ids from different players apart
    this.placing = true;
    for (const it of placed) this.add(it.kind, it.x, it.z, it.yaw, it.tint);
    this.placing = false;
  }

  /** Decide where everything lies, the same way every time for a given city. */
  _place() {
    const w = this.world;
    const d = w.data;
    const r = rng(1234);
    const rw = w.runway;
    const ok = (x, z, wet = false) => {
      if (Math.abs(x) > w.halfX - 20 || Math.abs(z) > w.halfZ - 20) return false;
      if (w.isWater(x, z) !== wet || w.isOnRunway(x, z)) return false;
      const y = w.heightAt(x, z);
      if (Math.abs(w.heightAt(x + 4, z) - y) > 2.5 || Math.abs(w.heightAt(x, z + 4) - y) > 2.5) return false; // too steep
      return !w.hitsObstacle({ x, y: y + 2, z }, 5);
    };
    const put = (kind, x, z, spread = 0, wet = false) => {
      for (let tries = 0; tries < 6; tries++) {
        const px = x + (r() - 0.5) * spread * (1 + tries);
        const pz = z + (r() - 0.5) * spread * (1 + tries);
        if (!ok(px, pz, wet)) continue;
        if (this.items.some((it) => Math.abs(it.x - px) < 9 && Math.abs(it.z - pz) < 9)) continue;
        this.items.push({ kind, x: px, z: pz, yaw: r() * Math.PI * 2, tint: TINTS[Math.floor(r() * TINTS.length)] });
        return true;
      }
      return false;
    };
    // By the kind of ground. Bigger areas are more likely to get something.
    const used = {};
    const lands = d.land.map((l, i) => i).sort(() => r() - 0.5);
    for (const i of lands) {
      const l = d.land[i];
      const cfg = LAND[l.k];
      if (!cfg || (used[l.k] || 0) >= cfg.max) continue;
      let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      for (let k = 0; k < l.p.length; k += 2) {
        minx = Math.min(minx, l.p[k]); maxx = Math.max(maxx, l.p[k]);
        minz = Math.min(minz, l.p[k + 1]); maxz = Math.max(maxz, l.p[k + 1]);
      }
      const size = Math.min(maxx - minx, maxz - minz);
      if (size < 25 || r() > size / 150) continue;
      const n = size > 300 ? 3 : size > 120 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const kind = cfg.kinds[Math.floor(r() * cfg.kinds.length)];
        if (put(kind, (minx + maxx) / 2, (minz + maxz) / 2, size * 0.5)) used[l.k] = (used[l.k] || 0) + 1;
      }
    }
    // Around landmarks, by name; kegs outside the Beer Run breweries.
    for (const l of d.landmarks) {
      for (const [re, kind, n] of NAMED) {
        if (re.test(l.name)) for (let k = 0; k < n; k++) put(kind, l.x, l.z, 90, kind === 'boat');
      }
    }
    for (const b of d.beerRun?.breweries || []) for (let k = 0; k < 3; k++) put('keg', b.x, b.z, 50);
    // The airport: parked planes and a fuel truck beside the runway.
    for (let k = 0; k < 6; k++) {
      const along = (r() - 0.5) * rw.length * 0.8;
      const side = (r() < 0.5 ? -1 : 1) * (rw.width / 2 + 45 + r() * 40);
      put(k < 4 ? 'plane' : 'tanker', rw.x + rw.fx * along - rw.fz * side, rw.z + rw.fz * along + rw.fx * side, 10);
    }
    // Boats close to shore, and boulders, logs and hay bales out in the open.
    let boats = 0;
    for (let k = 0; k < 900 && boats < 60; k++) {
      const x = (r() - 0.5) * w.sizeX * 0.95;
      const z = (r() - 0.5) * w.sizeZ * 0.95;
      if (!w.isWater(x, z)) continue;
      const a = r() * Math.PI * 2;
      if (w.isWater(x + Math.cos(a) * 70, z + Math.sin(a) * 70)) continue; // open water
      if (put('boat', x, z, 0, true)) boats++;
    }
    const rural = d.boxes.length < 100000; // hay bales belong in farm country, not Hong Kong
    for (let k = 0; k < 260; k++) {
      put((rural ? ['boulder', 'hay', 'log', 'hay'] : ['boulder', 'log', 'boulder', 'dumpster'])[Math.floor(r() * 4)], (r() - 0.5) * w.sizeX * 0.95, (r() - 0.5) * w.sizeZ * 0.95, 0);
    }
    // Emergency vehicles: a police car, an ambulance and a fire engine by the start of the
    // runway, an ambulance at the helipad, more near fitting landmarks and around town.
    const end = rw.length / 2 - 70;
    const side = rw.width / 2 + 32;
    ['police', 'ambulance', 'firetruck'].forEach((kind, k) => {
      const along = -end + k * 16;
      put(kind, rw.x + rw.fx * along - rw.fz * side, rw.z + rw.fz * along + rw.fx * side, 8);
    });
    if (d.helipad) put('ambulance', d.helipad.x, d.helipad.z, 50);
    for (const l of d.landmarks) {
      for (const [re, kind, n] of EMERGENCY_NAMED) if (re.test(l.name)) for (let k = 0; k < n; k++) put(kind, l.x, l.z, 70);
    }
    const town = ['police', 'police', 'police', 'ambulance', 'firetruck', 'police', 'ambulance', 'firetruck'];
    town.forEach((kind, k) => {
      const l = d.landmarks[k % Math.max(1, d.landmarks.length)];
      if (l) put(kind, l.x, l.z, 120);
    });
    // Nan's pontoon, last so everything else keeps its place (and its shared id).
    const res = d.landmarks.find((l) => /horsetooth reservoir/i.test(l.name));
    const spot = res && this._shoreSpot(res.x, res.z);
    if (spot) this.items.push({ kind: 'pontoon', x: spot.x, z: spot.z, yaw: spot.yaw, tint: LEGO.white });
    // Horses grazing on the north side of Papa Doug's House (north is -z), with a couple of hay bales.
    const doug = (d.locators || []).find((l) => /papa doug/i.test(l.name));
    if (doug) {
      const coats = [LEGO.reddishBrown, LEGO.brown, LEGO.black, LEGO.white, LEGO.tan, LEGO.reddishBrown];
      coats.forEach((tint, k) => {
        const x = doug.x + ((k % 3) - 1) * 22;
        const z = doug.z - 45 - Math.floor(k / 3) * 22;
        if (put('horse', x, z, 8)) this.items[this.items.length - 1].tint = tint;
      });
      for (let k = 0; k < 2; k++) put('hay', doug.x + (k ? 30 : -30), doug.z - 35, 8);
    }
  }

  /**
   * The airport (plan 10), after everything the map places: the small planes, fuel
   * trucks and emergency vehicles that were beside the runway move off the new
   * pavement (same ids, new places), then the airport's own things are added at
   * the end, so every older id stays the same.
   */
  _placeAirport() {
    const w = this.world;
    const ap = w.airport;
    if (!ap) return;
    const d = ap.data;
    const add = (o) => this.items.push(o);
    // The small planes, fuel trucks and emergency vehicles that were beside the runway, if
    // they're now on a taxiway or in a building: to tie-downs, the fuel tanks, the fire station.
    const ties = d.tiedowns.length ? d.tiedowns : d.helipads;
    const fire = d.buildings.find((b) => b.k === 'fire');
    const fireAt = fire ? { x: fire.all[0], z: fire.all[1] } : ties[0];
    const tank = d.tanks[0];
    let tie = 0;
    let truck = 0;
    let em = 0;
    for (const it of this.items) {
      if (!/^(plane|tanker|police|ambulance|firetruck)$/.test(it.kind)) continue;
      if (!w.inAirport(it.x, it.z) && !ap.pavedAt(it.x, it.z)) continue;
      let to;
      if (it.kind === 'plane' && ties.length) to = ties[tie++ % ties.length];
      else if (it.kind === 'tanker' && tank) to = { x: tank.x + tank.r + 8 + truck++ * 9, z: tank.z };
      else if (fireAt) to = { x: fireAt.x + 14 + em++ * 7, z: fireAt.z + 14 };
      if (to) Object.assign(it, { x: to.x, z: to.z, yaw: 0 });
    }
    // Helicopters on the airport's helipads, in assorted colours.
    const heliTints = [LEGO.red, LEGO.yellow, LEGO.white, LEGO.blue];
    d.helipads.forEach((p, k) => add({ kind: 'heli', x: p.x, z: p.z, yaw: k * 0.7, tint: heliTints[k % heliTints.length] }));
    // Jets at the real stands: the boardable ones at the walk-in terminal's gates, parked ones in other colours.
    const OTHERS = ['jetliner', 'jetliner2', 'jetliner3'];
    const cap = w.light ? 40 : 150;
    ap.stands.forEach((st, k) => {
      if (st.board || k < cap) add({ kind: st.board ? 'airliner' : OTHERS[k % OTHERS.length], x: st.x, z: st.z, yaw: st.yaw, tint: LEGO.white });
    });
    // Ground vehicles beside the stands (on the pavement).
    let n = 0;
    for (const st of ap.stands) {
      if (n >= (w.light ? 8 : 40)) break;
      const fx = -Math.sin(st.yaw);
      const fz = -Math.cos(st.yaw);
      const rx = -fz;
      const rz = fx;
      const tug = { x: st.x - fx * 6 + rx * 19, z: st.z - fz * 6 + rz * 19 };
      if (ap.pavedAt(tug.x, tug.z)) add({ kind: 'tug', ...tug, yaw: st.yaw, tint: LEGO.white });
      const other = { x: st.x - fx * 30 - rx * 18, z: st.z - fz * 30 - rz * 18 };
      if (ap.pavedAt(other.x, other.z)) add({ kind: n % 2 ? 'stairs' : 'pushback', ...other, yaw: st.yaw + Math.PI / 2, tint: LEGO.white });
      n++;
    }
    // One beside the city's own helipad (your copter starts on the pad): a news one at a TV station's pad.
    const hp = w.data.helipad;
    if (hp) {
      const kind = /news|tv\b/i.test(hp.name || '') ? 'newsheli' : 'medheli';
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = hp.x + Math.cos(a) * 22;
        const z = hp.z + Math.sin(a) * 22;
        const y = w.heightAt(x, z);
        if (w.isWater(x, z) || w.hitsObstacle({ x, y: y + 3, z }, 6)) continue;
        add({ kind, x, z, yaw: a + Math.PI / 2, tint: LEGO.white });
        break;
      }
    }
  }

  /**
   * Open water just off the shore nearest (x0, z0), close enough to step aboard
   * from the bank: { x, z, yaw } lying alongside the shore, or null.
   */
  _shoreSpot(x0, z0) {
    const w = this.world;
    const T = Math.PI * 2;
    for (let rad = 0; rad < 3000; rad += 10) {
      const n = Math.max(8, Math.round((rad * T) / 10));
      for (let a = 0; a < n; a++) {
        const x = x0 + Math.cos((a / n) * T) * rad;
        const z = z0 + Math.sin((a / n) * T) * rad;
        if (Math.abs(x) > w.halfX - 20 || Math.abs(z) > w.halfZ - 20 || !w.isWater(x, z)) continue;
        let shore = null;
        let clear = true;
        for (let b = 0; b < 16 && clear; b++) {
          const ang = (b / 16) * T;
          const cx = Math.cos(ang);
          const cz = Math.sin(ang);
          if (!w.isWater(x + cx * 7, z + cz * 7)) clear = false; // room for the hull
          else if (shore == null && !w.isWater(x + cx * 14, z + cz * 14)) shore = ang;
        }
        if (!clear || shore == null) continue;
        // Open water to drive off into: out from the bank, and along it both ways.
        const sx = Math.cos(shore);
        const sz = Math.sin(shore);
        const wet = (d, s) => w.isWater(x - sx * d - sz * s, z - sz * d + sx * s);
        if (![[30, 0], [60, 0], [100, 0], [3, 30], [3, -30], [30, 60], [30, -60]].every(([d, s]) => wet(d, s))) continue;
        if (this.items.some((it) => Math.hypot(it.x - x, it.z - z) < 12)) continue;
        if (w.hitsObstacle({ x, y: w.surfaceAt(x, z) + 2, z }, 5)) continue;
        return { x, z, yaw: -shore }; // bow along the shore, side to the bank
      }
    }
    return null;
  }

  /** A name sign over an object that has one (Nan's pontoon), following it while it's on the ground. */
  _sign(it) {
    const text = this.kinds[it.kind].label;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const font = 'bold 64px "Trebuchet MS", sans-serif';
    g.font = font;
    const tw = Math.ceil(g.measureText(text).width);
    c.width = tw + 64;
    c.height = 104;
    g.font = font;
    g.fillStyle = 'rgba(20, 40, 80, 0.85)';
    g.beginPath();
    g.roundRect(4, 4, c.width - 8, c.height - 8, 26);
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#f2c200';
    g.stroke();
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2 + 3);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    const h = 1.8;
    s.scale.set((h * c.width) / c.height, h, 1);
    s.renderOrder = 2;
    this.scene.add(s);
    return s;
  }

  _write(it) {
    const k = this.kinds[it.kind];
    this._q.setFromAxisAngle(this._up, it.yaw);
    const sc = it.scale || 1;
    k.im.setMatrixAt(it.idx, it.held ? this._m.makeScale(0, 0, 0) : this._m.compose(new THREE.Vector3(it.x, it.y, it.z), this._q, new THREE.Vector3(sc, sc, sc)));
    k.im.instanceMatrix.needsUpdate = true;
    if (k.label) {
      it.sign ||= this._sign(it);
      it.sign.visible = !it.held;
      it.sign.position.set(it.x, it.y + 5.2 * sc, it.z);
    }
  }

  /** Lay an object on the ground. Returns it, or null when that kind is full. */
  add(kind, x, z, yaw = 0, tint = LEGO.white, id = null) {
    const k = this.kinds[kind];
    if (!k || k.im.count >= k.cap) return null;
    // Objects the map places get numbers in placement order (the same everywhere);
    // ones added later (a car taken off the road) get an id from whoever added them.
    id ??= this.placing ? this.items.length : `${this.localTag}${++this.localN}`;
    const it = { id, kind, x, z, y: this.world.surfaceAt(x, z), yaw, tint, idx: k.im.count++, held: false, scale: 1 }; // (a car taken off a bridge stays on it)
    this.byId.set(String(id), it);
    k.im.setColorAt(it.idx, new THREE.Color(k.tint ? tint : 0xffffff));
    k.im.instanceColor.needsUpdate = true;
    this.items.push(it);
    this._write(it);
    return it;
  }

  /** The closest object within `r` of (x, z) that is lying on the ground. */
  nearest(x, z, r) {
    let best = null;
    let bestD = r;
    for (const it of this.items) {
      if (it.held) continue;
      const dd = Math.hypot(it.x - x, it.z - z) - this.radius(it);
      if (dd < bestD) {
        bestD = dd;
        best = it;
      }
    }
    return best;
  }

  /** Objects lying within `r` of (x, z). */
  within(x, z, r) {
    return this.items.filter((it) => !it.held && Math.hypot(it.x - x, it.z - z) < r + this.radius(it));
  }

  /** An object's size in meters (its kind's radius times how supersized it is). */
  radius(it) {
    return this.kinds[it.kind].r * (it.scale || 1);
  }

  /** Take an object off the ground; returns a loose mesh of it to carry or throw. */
  lift(it) {
    it.held = true;
    this._write(it);
    const m = this.mesh(it.kind, it.tint);
    m.scale.setScalar(it.scale || 1);
    return m;
  }

  /**
   * A car to drive: body plus four separate wheels (they spin, and the front
   * ones steer). Returns { group, wheels: [{ mesh, front }] }, or null for
   * kinds without separate wheels. Takes the object off the ground.
   */
  driveMesh(it) {
    const def = this.kinds[it.kind];
    if (!def.model) return null;
    it.held = true;
    this._write(it);
    const style = isLego() ? 'lego' : 'real';
    const m = carModel(def.model, style);
    const mat = def.mat.clone();
    mat.onBeforeCompile = def.mat.onBeforeCompile;
    if (def.tint) mat.color.set(it.tint);
    const group = new THREE.Group();
    const body = new THREE.Mesh(mergeGeometries([m.body, m.lamps]), mat);
    body.castShadow = true;
    group.add(body);
    const wheelMat = def.mat.clone();
    wheelMat.onBeforeCompile = def.mat.onBeforeCompile;
    const wheels = carWheels(def.model).map(([x, z, r]) => {
      const pivot = new THREE.Group(); // steering turns the pivot, rolling turns the wheel
      pivot.position.set(x, r, z);
      const mesh = new THREE.Mesh(wheelGeometry(r, style), wheelMat);
      mesh.castShadow = true;
      pivot.add(mesh);
      group.add(pivot);
      return { pivot, mesh, front: z < 0, r };
    });
    group.scale.setScalar(it.scale || 1);
    return { group, body, wheels };
  }

  /** Supersize or shrink an object lying on the ground. */
  resize(it, scale) {
    it.scale = scale;
    if (!it.held) this._write(it);
  }

  /** A parked plane or helicopter without its propeller or rotor (to fly it, with a spinning one added). */
  aircraftBodyMesh(kind, tint) {
    this._bodies ||= {};
    if (!this._bodies[kind]) {
      this._bodies[kind] = mergeGeometries(otherModel(kind, isLego() ? 'lego' : 'real', { noProp: true }));
      this._bodies[kind].computeVertexNormals();
    }
    const m = this.mesh(kind, tint);
    m.geometry = this._bodies[kind];
    return m;
  }

  planeBodyMesh(tint) {
    return this.aircraftBodyMesh('plane', tint);
  }

  /** A loose mesh of a kind (for carrying, throwing and other players' hands). */
  mesh(kind, tint = LEGO.white) {
    const k = this.kinds[kind];
    const mat = k.mat.clone();
    mat.onBeforeCompile = k.mat.onBeforeCompile;
    if (k.tint) mat.color.set(tint);
    const m = new THREE.Mesh(k.geo, mat);
    m.castShadow = true;
    return m;
  }

  /** Put a carried or thrown object back on the ground where it ended up. */
  drop(it, x, z, yaw) {
    Object.assign(it, { x, z, yaw, y: this.world.surfaceAt(x, z), held: false });
    this._write(it);
  }

  /** Re-seat objects near (x, z) on the ground (Google 3D: the real surface loads in late). */
  settle(x, z, r) {
    // A few objects per call (in Google 3D each height test is expensive).
    const n = this.items.length;
    if (!n) return;
    for (let k = 0; k < Math.min(n, 40); k++) {
      this._settleI = ((this._settleI || 0) + 1) % n;
      const it = this.items[this._settleI];
      if (it.held || Math.abs(it.x - x) > r || Math.abs(it.z - z) > r) continue;
      const y = this.world.surfaceAt(it.x, it.z);
      if (Math.abs(y - it.y) > 0.3) {
        it.y = y;
        this._write(it);
      }
    }
  }

  info(kind) {
    return this.kinds[kind];
  }

  dispose() {
    for (const k of Object.values(this.kinds)) this.scene.remove(k.im);
    for (const it of this.items) if (it.sign) this.scene.remove(it.sign);
  }
}
