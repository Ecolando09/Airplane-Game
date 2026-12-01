import * as THREE from 'three';
import { LEGO, legoMaterial, isLego } from './lego.js';
import { CAR_KINDS, carModel, carWheels, wheelGeometry, trafficKinds } from './vehicles.js';
import { glowPoints } from './nightlights.js';

const DETAIL_RANGE = 320; // meters: nearer cars are drawn in detail (wheels, glass, lamps)

// Lego cars driving on the real streets. Each car follows one street from the
// map data in its right-hand lane, turns around at the end and drives back.
// Busier roads get more cars and drive faster.
const ROADS = {
  motorway: { weight: 6, speed: 30, width: 22 },
  trunk: { weight: 4, speed: 24, width: 18 },
  primary: { weight: 3, speed: 18, width: 14 },
  secondary: { weight: 2.5, speed: 16, width: 12 },
  tertiary: { weight: 1.5, speed: 14, width: 10 },
  residential: { weight: 0.6, speed: 10, width: 7 },
  unclassified: { weight: 0.6, speed: 11, width: 7 },
};
const COLORS = [LEGO.red, LEGO.blue, LEGO.yellow, LEGO.white, LEGO.black, LEGO.green, LEGO.orange,
  LEGO.lightGray, LEGO.medAzure, LEGO.red, LEGO.blue, LEGO.white];

export class Traffic {
  /** @param opts.detail how many nearby cars may be drawn in detail at once; opts.city picks local car kinds */
  constructor(scene, world, count, { detail = 150, city = '', lightCap = null } = {}) {
    this.world = world;
    this.scene = scene;
    this.detailCap = detail;
    // Precompute each usable street's segment lengths.
    const roads = [];
    let total = 0;
    for (const l of world.data.lines) {
      const cfg = ROADS[l.k];
      if (!cfg) continue;
      const cum = [0];
      for (let i = 2; i < l.p.length; i += 2) {
        cum.push(cum[cum.length - 1] + Math.hypot(l.p[i] - l.p[i - 2], l.p[i + 1] - l.p[i - 1]));
      }
      const len = cum[cum.length - 1];
      if (len < 60) continue;
      // More traffic near downtown (Morgan Square), thinning out toward the edges.
      const sq = world.data.landmarks[0];
      const d = Math.hypot(l.p[0] - sq.x, l.p[1] - sq.z);
      total += len * cfg.weight * (0.4 + 3 * Math.exp(-d / 2500));
      roads.push({ p: l.p, cum, len, cfg, w: total });
    }
    this.roads = roads;

    let seed = 99;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = () => {
      const r = rand() * total;
      let lo = 0;
      let hi = roads.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (roads[mid].w < r) lo = mid + 1;
        else hi = mid;
      }
      return roads[lo];
    };
    // Everything about a car comes from the seeded random numbers, one car at a
    // time, so car number i is the same car for every player (a phone with fewer
    // cars just has the first ones). Where it is on its street comes from the
    // clock (see update), so in a room everyone sees the same traffic.
    const kinds = trafficKinds(city);
    this.cars = Array.from({ length: count }, () => {
      const road = pick();
      const car = {
        road,
        s0: rand() * road.len,
        dir0: rand() < 0.5 ? 1 : -1,
        speed: road.cfg.speed * (0.8 + rand() * 0.4),
        truck: rand() < 0.12,
      };
      car.kind = car.truck ? 'van' : kinds[Math.floor(rand() * kinds.length)];
      car.color = car.truck ? LEGO.lightGray : COLORS[Math.floor(rand() * COLORS.length)];
      if (car.kind === 'taxi') car.color = LEGO.yellow;
      car.propKind = car.kind === 'sedan' ? 'car' : car.kind; // what it becomes when a robot grabs it
      car.spin = 0;
      car.s = car.s0;
      car.dir = car.dir0;
      return car;
    });

    // Instanced meshes: body (per-car color), cabin with windows, and a stud on the roof.
    const n = this.cars.length;
    const bodyGeo = new THREE.BoxGeometry(2.4, 1.1, 5.2).translate(0, 0.85, 0);
    const cabinGeo = new THREE.BoxGeometry(2.1, 0.95, 2.6).translate(0, 1.85, 0.35);
    const wheelGeo = new THREE.BoxGeometry(2.6, 0.7, 4.0).translate(0, 0.35, 0);
    this.body = new THREE.InstancedMesh(bodyGeo, legoMaterial({ studs: 0.8 }), n);
    this.cabin = new THREE.InstancedMesh(cabinGeo, legoMaterial({ color: 0x2a3d4d }), n);
    this.wheels = new THREE.InstancedMesh(wheelGeo, legoMaterial({ color: LEGO.black }), n);
    const c = new THREE.Color();
    this.cars.forEach((car, i) => this.body.setColorAt(i, c.setHex(car.color)));
    for (const m of [this.body, this.cabin, this.wheels]) {
      m.castShadow = true;
      m.frustumCulled = false; // cars are spread across the whole map
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._c = new THREE.Color();
    this._w = new THREE.Matrix4();
    this._r = new THREE.Matrix4();

    // Detailed cars near the camera: per kind, a body, glowing lamps and four spinning wheels.
    const style = isLego() ? 'lego' : 'real';
    const bodyMat = legoMaterial({ vertexColors: true });
    const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const wheelMat = legoMaterial({ vertexColors: true });
    this.detail = {};
    for (const kind of new Set(this.cars.map((c) => c.kind))) {
      if (!CAR_KINDS.includes(kind)) continue;
      const m = carModel(kind, style);
      const wheels = carWheels(kind);
      const cap = this.detailCap;
      const body = new THREE.InstancedMesh(m.body, bodyMat, cap);
      const lamps = new THREE.InstancedMesh(m.lamps, lampMat, cap);
      const wheel = new THREE.InstancedMesh(wheelGeometry(wheels[0][2], style), wheelMat, cap * 4);
      for (const im of [body, lamps, wheel]) {
        im.count = 0;
        im.frustumCulled = false;
        im.castShadow = im !== lamps;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(im);
      }
      body.setColorAt(0, new THREE.Color()); // allocate per-car paint
      this.detail[kind] = { body, lamps, wheel, wheels };
    }
    // Car lights at night: a headlight glow in front and a tail light behind each
    // car, near or far (in Google 3D, where cars aren't drawn, just the lights).
    const lightCars = Math.min(this.cars.length, Math.round(lightCap ?? this.cars.length));
    this.lightCars = lightCars;
    const lp = new Float32Array(lightCars * 6).fill(-1e5);
    const lc = new Float32Array(lightCars * 6);
    for (let i = 0; i < lightCars; i++) lc.set([1, 0.93, 0.75, 1, 0.12, 0.08], i * 6);
    this.lights = glowPoints(lp, lc, 5.5);
    this.lights.visible = false;
    scene.add(this.lights);
    this.update(0);
  }

  /** Show or hide all traffic (the Google 3D look has none). */
  setVisible(on) {
    this.hiddenCars = !on;
    for (const m of [this.body, this.cabin, this.wheels]) m.visible = on;
    for (const d of Object.values(this.detail)) for (const m of [d.body, d.lamps, d.wheel]) m.visible = on;
  }

  /** Google 3D: draw only the detailed cars near the camera, on Google's surface. */
  setGoogle(on) {
    this.google = on;
    this.hiddenCars = false;
    for (const m of [this.body, this.cabin, this.wheels]) m.visible = !on; // no far blocks
  }

  /** 0 = day .. 1 = night: car lights fade in after dark. */
  setNight(v) {
    this.night = v;
    this.lights.visible = v > 0.15;
    this.lights.material.opacity = Math.min(1, v * 1.2);
  }

  /** @param now shared clock in ms (the room's server time), so every player's cars line up */
  update(dt, focus = null, now = Date.now()) {
    const { _m: m, _q: q, _p: p, _s: sc } = this;
    this._frame = (this._frame || 0) + 1;
    const nearList = [];
    this._gFree = true; // one Google height test available this frame for a new car
    for (const d of Object.values(this.detail)) d.n = 0;
    let detailed = 0;
    const hidden = this._hide || (this._hide = new THREE.Matrix4().makeScale(0, 0, 0));
    this.cars.forEach((car, i) => {
      if (car.gone) return;
      const r = car.road;
      // Back and forth along the street: position from the clock, the same everywhere.
      // Unfold the out-and-back trip into one loop of length 2L: a car starting
      // backwards is on the return leg.
      const L2 = 2 * r.len;
      const p0 = car.dir0 > 0 ? car.s0 : L2 - car.s0;
      const u = (p0 + car.speed * ((now / 1000) % 86400)) % L2;
      car.s = u < r.len ? u : L2 - u;
      car.dir = u < r.len ? 1 : -1;
      // Find the segment the car is on.
      let k = car.seg ?? 0;
      while (k < r.cum.length - 2 && r.cum[k + 1] < car.s) k++;
      while (k > 0 && r.cum[k] > car.s) k--;
      car.seg = k;
      const x0 = r.p[k * 2];
      const z0 = r.p[k * 2 + 1];
      const x1 = r.p[k * 2 + 2];
      const z1 = r.p[k * 2 + 3];
      const segLen = r.cum[k + 1] - r.cum[k] || 1;
      const t = (car.s - r.cum[k]) / segLen;
      let dx = (x1 - x0) / segLen;
      let dz = (z1 - z0) / segLen;
      if (car.dir < 0) {
        dx = -dx;
        dz = -dz;
      }
      // Keep right: offset a quarter of the road width to the right of travel.
      const lane = r.cfg.width * 0.25;
      const x = x0 + (x1 - x0) * t - dz * lane;
      const z = z0 + (z1 - z0) * t + dx * lane;
      // Google 3D: only nearby cars are drawn, sitting on Google's real surface
      // (checked for a few cars each frame); everything else uses the cheap grid.
      const nearG = this.google && focus && Math.abs(x - focus.x) < DETAIL_RANGE && Math.abs(z - focus.z) < DETAIL_RANGE;
      let gy;
      if (nearG) {
        // One car per frame re-checks Google's surface (those tests are expensive).
        const turn = this._gTurn === i;
        if (turn || (car.gy === undefined && this._gFree)) {
          car.gy = this.world.heightAt(x, z) - this.world.groundAt(x, z);
          if (!turn) this._gFree = false;
        }
        nearList.push(i);
        gy = this.world.groundAt(x, z) + Math.max(-4, Math.min(car.gy || 0, 6)); // (not up on trees or roofs over the road)
      } else gy = this.google ? this.world.groundAt(x, z) : this.world.heightAt(x, z);
      const deck = this.world.deckAt(x, z); // on a bridge: on its deck, not in the river
      if (deck !== null) gy = deck;
      if (this.world.inAirport?.(x, z, 8)) gy = -500; // the road under the airport is gone: out of sight (car numbers stay the same)
      p.set(x, gy + 0.2, z);
      car.x = x;
      car.z = z;
      car.y = p.y;
      car.yaw = Math.atan2(-dx, -dz);
      q.setFromAxisAngle(this._up, Math.atan2(-dx, -dz));
      car.spin += (car.speed * dt) / 0.5;
      if (this.lights.visible && i < this.lightCars) {
        const a = this.lights.geometry.attributes.position.array;
        const y = p.y + 1.1;
        a[i * 6] = x + dx * 3.3;
        a[i * 6 + 1] = y;
        a[i * 6 + 2] = z + dz * 3.3;
        a[i * 6 + 3] = x - dx * 3.1;
        a[i * 6 + 4] = y;
        a[i * 6 + 5] = z - dz * 3.1;
      }
      if (this.hiddenCars) return; // lights only
      if (this.google && !nearG) return; // Google 3D: far cars aren't drawn (only their lights, at night)
      // Near the camera: the detailed model. Farther away: three simple blocks.
      const d = this.detail[car.kind];
      const near = d && focus && detailed < this.detailCap && Math.abs(x - focus.x) < DETAIL_RANGE && Math.abs(z - focus.z) < DETAIL_RANGE;
      if (near) {
        detailed++;
        sc.set(1.12, 1.12, 1.12);
        m.compose(p, q, sc);
        const k = d.n++;
        d.body.setMatrixAt(k, m);
        d.body.setColorAt(k, this._c.setHex(car.color));
        d.lamps.setMatrixAt(k, m);
        d.wheels.forEach(([wx, wz, wr], j) => {
          this._w.makeTranslation(wx, wr, wz).multiply(this._r.makeRotationX(-car.spin * car.dir));
          d.wheel.setMatrixAt(k * 4 + j, this._w.premultiply(m));
        });
        if (this.body.visible) {
          this.body.setMatrixAt(i, hidden);
          this.wheels.setMatrixAt(i, hidden);
          this.cabin.setMatrixAt(i, hidden);
        }
        return;
      }
      // Slightly chunkier than life so they read from the air.
      sc.set(1.3, car.truck ? 1.75 : 1.3, car.truck ? 2.2 : 1.3);
      m.compose(p, q, sc);
      this.body.setMatrixAt(i, m);
      this.wheels.setMatrixAt(i, m);
      this.cabin.setMatrixAt(i, m);
    });
    if (this.google && nearList.length) this._gTurn = nearList[this._frame % nearList.length]; // next frame's turn
    if (this.lights.visible) this.lights.geometry.attributes.position.needsUpdate = true;
    if (this.body.visible) {
      this.body.instanceMatrix.needsUpdate = true;
      this.cabin.instanceMatrix.needsUpdate = true;
      this.wheels.instanceMatrix.needsUpdate = true;
    }
    for (const d of Object.values(this.detail)) {
      d.body.count = d.lamps.count = d.n;
      d.wheel.count = d.n * 4;
      d.body.instanceMatrix.needsUpdate = d.lamps.instanceMatrix.needsUpdate = d.wheel.instanceMatrix.needsUpdate = true;
      if (d.body.instanceColor) d.body.instanceColor.needsUpdate = true;
    }
  }

  /** Cars within `r` of (x, z) that are still driving. */
  near(x, z, r) {
    return this.cars.filter((car) => !car.gone && car.x !== undefined && Math.hypot(car.x - x, car.z - z) < r);
  }

  /** Take a car off the road (grabbed, kicked or squashed). */
  remove(car, { quiet = false } = {}) {
    if (car.gone) return;
    car.gone = true;
    const i = this.cars.indexOf(car);
    if (i < this.lightCars) {
      this.lights.geometry.attributes.position.array.fill(-1e5, i * 6, i * 6 + 6);
      this.lights.geometry.attributes.position.needsUpdate = true;
    }
    if (!quiet) this.onRemove?.(i); // tell the room
    this._m.makeScale(0, 0, 0);
    for (const m of [this.body, this.cabin, this.wheels]) {
      m.setMatrixAt(i, this._m);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  /** Put every removed car back on its street. */
  restore() {
    for (const car of this.cars) car.gone = false;
  }

  /** A car another player took off the road. */
  removeIndex(i) {
    const car = this.cars[i];
    if (car) this.remove(car, { quiet: true });
  }
}
