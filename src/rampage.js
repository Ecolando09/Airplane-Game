import * as THREE from 'three';
import { legoMaterial } from './lego.js';
import { ROBOT_HEIGHT } from './robot.js';

// What the robot does to the city: punching buildings down, stomping, kicking
// and throwing loose objects and cars, and the flying bricks that follow.

const BRICKS = 500;
const REACH = 10; // meters around the fist that a punch breaks
const GRAB = 9; // meters from the robot an object can be picked up
// How tall a building each robot size can knock down (meters); landmarks need 8x.
// Shrunk to 1/2 or 1/4, it is weaker too: only small houses and sheds.
// Mini (1/8, plan 10): person-sized, for walking into the airport; it breaks nothing.
export const ROBOT_SIZES = [0.125, 0.25, 0.5, 1, 2, 4, 8];
const STRENGTH = { 0.125: 0, 0.25: 12, 0.5: 30, 1: 80, 2: 200, 4: Infinity, 8: Infinity };
/** A robot size for messages: ¼, ½, 1, 2, 4, 8. */
export const sizeName = (s) => (s === 0.125 ? '⅛' : s === 0.25 ? '¼' : s === 0.5 ? '½' : String(s));
const LANDMARK_SIZE = 8;
/** The smallest robot size that can break collider c. */
export function sizeToBreak(c) {
  if (c.lm) return LANDMARK_SIZE;
  return ROBOT_SIZES.find((s) => (c.h ?? 0) <= STRENGTH[s]) ?? 4;
}

export class Rampage {
  /**
   * @param hooks.message(text)  short on-screen line
   * @param hooks.sound(kind)    'break' | 'load' | 'throw'
   * @param hooks.canBreak()     false where buildings can't be knocked down (Google 3D)
   */
  constructor(scene, world, traffic, props, hooks) {
    Object.assign(this, { scene, world, traffic, props, hooks });
    this.stats = { buildings: 0, trees: 0, cars: 0, thrown: 0 };
    this.held = null; // { item, mesh }
    this.flying = []; // thrown or kicked objects
    this.pending = []; // punches about to land

    // Flying bricks: one instanced mesh, recycled.
    this.bricks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), legoMaterial({ studs: 0.8 }), BRICKS);
    this.bricks.frustumCulled = false;
    this.bricks.castShadow = true;
    this.bricks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.brick = Array.from({ length: BRICKS }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 1, spin: 0 }));
    this.nextBrick = 0;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < BRICKS; i++) {
      this.bricks.setMatrixAt(i, m);
      this.bricks.setColorAt(i, new THREE.Color(0xffffff));
    }
    scene.add(this.bricks);

    // Fireballs: a few glowing spheres, recycled.
    const ballGeo = new THREE.SphereGeometry(1, 14, 10);
    this.balls = Array.from({ length: 12 }, () => {
      const m = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, depthWrite: false, fog: false }));
      m.visible = false;
      m.renderOrder = 3;
      scene.add(m);
      return { m, t: 1, size: 1 };
    });
    this.nextBall = 0;
    // A bouncing arrow over the nearest thing the robot can grab.
    this.marker = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffe14d, fog: false }));
    this.marker.visible = false;
    scene.add(this.marker);
    this.driving = null; // { item, mesh } while in a supersized car
    this.time = 0;
    this.power = 1; // the robot's size: decides how big a thing it can break
    this.toughNote = 0; // when the "too strong" hint was last shown
  }

  // ---------------------------------------------------------------- explosions
  /** A fireball with flying bricks, a boom and a camera shake. */
  explode(x, y, z, size) {
    const b = this.balls[this.nextBall];
    this.nextBall = (this.nextBall + 1) % this.balls.length;
    Object.assign(b, { t: 0, size });
    b.m.position.set(x, y, z);
    b.m.visible = true;
    this.burst(x, y, z, size * 0.6, 0xff8a1f, 6);
    this.burst(x, y, z, size * 0.6, 0x3a3a3a, 5);
    this.hooks.boom?.(size, x, z);
  }

  _updateBalls(dt) {
    for (const b of this.balls) {
      if (!b.m.visible) continue;
      b.t += dt / 0.5;
      if (b.t >= 1) {
        b.m.visible = false;
        continue;
      }
      b.m.scale.setScalar(b.size * (0.35 + 0.85 * Math.sqrt(b.t)));
      b.m.material.opacity = 0.75 * (1 - b.t) ** 1.5;
      b.m.material.color.setHSL(0.11 - 0.09 * b.t, 1, 0.6 - 0.25 * b.t); // yellow to deep red
    }
  }

  get total() {
    return this.stats.buildings + this.stats.trees + this.stats.cars;
  }

  // ---------------------------------------------------------------- bricks
  burst(x, y, z, size, hex, n) {
    const col = new THREE.Color(hex);
    for (let k = 0; k < n; k++) {
      const b = this.brick[this.nextBrick];
      this.bricks.setColorAt(this.nextBrick, col);
      this.nextBrick = (this.nextBrick + 1) % BRICKS;
      b.life = 2.2 + Math.random() * 1.5;
      b.s = 0.6 + Math.random() * Math.min(1.6, size * 0.06);
      b.p.set(x + (Math.random() - 0.5) * size, y + Math.random() * size * 0.8, z + (Math.random() - 0.5) * size);
      b.v.set((Math.random() - 0.5) * 30, 8 + Math.random() * 22, (Math.random() - 0.5) * 30);
      b.spin = Math.random() * 6;
    }
    this.bricks.instanceColor.needsUpdate = true;
  }

  _updateBricks(dt) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const axis = new THREE.Vector3(0.6, 0.5, 0.62).normalize();
    let any = false;
    this.brick.forEach((b, i) => {
      if (b.life <= 0) return;
      any = true;
      b.life -= dt;
      b.v.y -= 30 * dt;
      b.p.addScaledVector(b.v, dt);
      const g = this.world.groundAt(b.p.x, b.p.z) + b.s / 2; // (cheap: no Google height tests for bricks)
      if (b.p.y < g) {
        b.p.y = g;
        b.v.y *= -0.35;
        b.v.x *= 0.6;
        b.v.z *= 0.6;
        b.spin *= 0.5;
      }
      const k = b.life <= 0 ? 0 : Math.min(1, b.life * 2) * b.s;
      this.bricks.setMatrixAt(i, m.compose(b.p, q.setFromAxisAngle(axis, b.spin * b.life), s.set(k, k * 0.6, k * 1.6)));
    });
    if (any) this.bricks.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- breaking
  /** Knock down one collider. Returns true if it broke. */
  wreck(c, dir) {
    const w = this.world;
    if (!this.hooks.canBreak()) return false;
    if (c.t !== 'tree' && sizeToBreak(c) > this.power) {
      // Too big for a robot this size: say how big it needs to be (now and then).
      if (this.time - this.toughNote > 3) {
        this.toughNote = this.time;
        const need = sizeToBreak(c);
        this.hooks.message(c.lm ? `🗿 Landmarks only fall to a ${need}× robot. Grow bigger!` : `💪 Too strong! Grow to ${need}× to smash this one`);
        this.hooks.tough?.(c);
      }
      return false;
    }
    if (c.lm) return this._topple(c, dir);
    if (!w.destroy(c, dir)) return false;
    if (c.t === 'tree') {
      this.stats.trees++;
      this.score(2, 'tree');
      this.burst(c.x, c.base + 6, c.z, 5, c.color, 5);
    } else {
      this.stats.buildings++;
      const size = c.t === 'box' ? Math.max(c.hw, c.hd) * 2 : Math.max(c.maxx - c.minx, c.maxz - c.minz);
      const n = Math.round(THREE.MathUtils.clamp(size * 0.5 + c.h * 0.3, 10, 60));
      for (let k = 0; k < 3; k++) this.burst(c.x, c.base + (c.h * k) / 3, c.z, Math.min(size, 40), k === 1 ? 0x9a9a94 : c.color, Math.ceil(n / 3));
      this.explode(c.x, c.base + Math.min(c.h, 30) * 0.5, c.z, THREE.MathUtils.clamp(size * 0.6, 7, 20));
      this.score(Math.round(10 + c.h * 1.5), 'building');
      this.hooks.wrecked?.(c);
    }
    return true;
  }

  /** A giant robot knocks down a whole landmark. */
  _topple(c, dir) {
    const g = c.lm;
    if (!this.world.destroyLandmark(g, dir)) return false;
    this.stats.buildings++;
    const p = g.position;
    for (let k = 0; k < 4; k++) this.explode(p.x + (Math.random() - 0.5) * 40, p.y + 10 + k * 25, p.z + (Math.random() - 0.5) * 40, 22);
    this.burst(p.x, p.y + 20, p.z, 40, 0x9a9a94, 60);
    this.score(2000, 'landmark');
    this.hooks.message('🗿💥 You knocked down a LANDMARK!');
    this.hooks.wrecked?.(c);
    return true;
  }

  /**
   * Break everything within `r` of a point (a punch, a stomp, a thrown bus).
   * kind ('punch' | 'stomp' | 'car') and size (the robot's) tell the giant squid what hit it.
   */
  blast(x, y, z, r, from, kind = null, size = 1) {
    if (kind) this.hooks.blasted?.(x, y, z, r, kind, size);
    const w = this.world;
    let n = 0;
    let tough = false;
    for (const c of w.collidersNear(x, z, r)) {
      if (!w.inFootprint(c, x, z, r)) continue;
      if (c.top < y - r - 3 || (c.base ?? c.bottom ?? -1e9) > y + r) continue;
      const dir = { x: c.x - from.x || 1, z: c.z - from.z };
      if (this.wreck(c, dir)) n++;
      else if (c.t !== 'tree') tough = true;
    }
    for (const car of this.traffic.near(x, z, r + 3)) {
      this.traffic.remove(car);
      this.stats.cars++;
      this.score(15, 'car');
      this.explode(car.x, car.y + 2, car.z, 7);
      const it = this.props.add(car.propKind || 'car', car.x, car.z, car.yaw, car.color);
      if (it) this._launch(it, new THREE.Vector3(car.x - from.x, 0, car.z - from.z).setLength(22).setY(18));
      n++;
    }
    for (const it of this.props.within(x, z, r)) {
      this._launch(it, new THREE.Vector3(it.x - from.x, 0, it.z - from.z).setLength(26).setY(16));
    }
    if (n) this.hooks.hit?.(n);
    else if (tough) this.hooks.message(this.hooks.canBreak() ? "That one's too tough to break!" : 'Buildings only break in the Lego and Realistic looks');
    return n;
  }

  /** Points for the Rampage game (the game adds combos); always counted. */
  score(points, what) {
    this.points = (this.points || 0) + points;
    this.hooks.scored?.(points, what);
  }

  // ---------------------------------------------------------------- supersizer
  /** What the supersizer is pointed at: the thing in hand, else the nearest object or car ahead. */
  _aim(bot) {
    if (this.held) return this.held.item;
    if (this.driving) return this.driving.item;
    const f = bot.forward;
    const cx = bot.pos.x + f.x * 8;
    const cz = bot.pos.z + f.z * 8;
    let it = this.props.nearest(cx, cz, 16);
    const car = this.traffic.near(cx, cz, 16)[0];
    if (car && (!it || Math.hypot(car.x - cx, car.z - cz) < Math.hypot(it.x - cx, it.z - cz))) {
      this.traffic.remove(car);
      it = this.props.add(car.propKind || 'car', car.x, car.z, car.yaw, car.color) || it;
    }
    return it;
  }

  /** A toilet the supersizer is pointed at (closer than any loose object), or null. */
  _aimToilet(bot) {
    const f = bot.forward;
    const k = bot.size || 1;
    const cx = bot.pos.x + f.x * 8 * k;
    const cz = bot.pos.z + f.z * 8 * k;
    let best = null;
    let bestD = Infinity;
    for (const t of this.world.toilets || []) {
      const d = Math.hypot(t.x - cx, t.z - cz) - 6 * (t.scale || 1);
      if (d < 10 + 6 * k && d < bestD) {
        best = t;
        bestD = d;
      }
    }
    if (!best) return null;
    const it = this.props.nearest(cx, cz, 16);
    if (it && Math.hypot(it.x - cx, it.z - cz) - this.props.radius(it) < bestD) return null;
    return best;
  }

  /** Grow or shrink a toilet: 1x (robot-sized) up to 8x, the biggest robot. */
  _resizeToilet(t, factor) {
    const scale = THREE.MathUtils.clamp((t.scale || 1) * factor, 1, 8);
    if (scale === (t.scale || 1)) return this.hooks.message(factor > 1 ? "The toilet can't get any bigger!" : 'The toilet is already robot-sized.');
    this.world.resizeToilet(t, scale);
    this.hooks.toilet?.(t);
    this.hooks.sound(factor > 1 ? 'grow' : 'shrink');
    this.burst(t.x, t.y + 5 * scale, t.z, 4 * scale, factor > 1 ? 0x4fd8ff : 0xc06bff, 8);
    this.hooks.message(`${factor > 1 ? '🔍 Supersized' : '🔬 Shrunk'} the toilet: ${scale === 1 ? 'robot-sized' : `${scale}× bigger`}. Fits a ${scale}× robot.`);
    return true;
  }

  /** Grow (factor 2) or shrink (factor 0.5) what the supersizer is pointed at. */
  resize(bot, factor) {
    const t = !this.held && !this.driving ? this._aimToilet(bot) : null;
    if (t) return this._resizeToilet(t, factor);
    const it = this._aim(bot);
    if (!it) return this.hooks.message('Point the supersizer at a car or another object nearby');
    const scale = THREE.MathUtils.clamp((it.scale || 1) * factor, 0.25, 4);
    const info = this.props.info(it.kind);
    if (scale === (it.scale || 1)) return this.hooks.message(factor > 1 ? `The ${info.name} can't get any bigger!` : `The ${info.name} can't get any smaller!`);
    this.props.resize(it, scale);
    this.hooks.shared?.('prop', it);
    if (this.held?.item === it) this.held.mesh.scale.setScalar(scale);
    if (this.driving?.item === it) this.driving.mesh.scale.setScalar(scale / (bot.size || 1));
    if (this.driving) bot.driving = scale;
    if (this.driving && scale < (bot.size || 1)) this.exitCar(bot); // shrunk smaller than the robot: out you get
    this.hooks.sound(factor > 1 ? 'grow' : 'shrink');
    const y = it.held ? bot.pos.y + 8 : it.y + 2;
    this.burst(it.held ? bot.pos.x : it.x, y, it.held ? bot.pos.z : it.z, 4 * scale, factor > 1 ? 0x4fd8ff : 0xc06bff, 8);
    const size = scale === 1 ? 'normal size' : scale > 1 ? `${scale}× bigger` : `${1 / scale}× smaller`;
    const tip = info.drive && scale >= 2 * (bot.size || 1) && !it.held && !this.driving ? ` Big enough to drive: press ${this._keys().drive} to get in!` : '';
    this.hooks.message(`${factor > 1 ? '🔍 Supersized' : '🔬 Shrunk'} ${info.proper ? '' : 'the '}${info.name}: ${size}.${tip}`);
    return true;
  }

  // ---------------------------------------------------------------- driving
  enterCar(bot, it) {
    const dm = this.props.driveMesh(it); // cars: separate wheels that spin and steer
    const mesh = dm ? dm.group : this.props.lift(it);
    bot.plane.group.add(mesh);
    // The robot's model is drawn at its own size; undo that so the car keeps its real size.
    mesh.scale.setScalar((it.scale || 1) / (bot.size || 1));
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    bot.plane.body.visible = false;
    this.driving = { item: it, mesh, wheels: dm?.wheels, body: dm?.body, lean: 0, dip: 0, lastSpeed: 0 };
    bot.driving = it.scale || 1;
    bot.boat = !!this.props.info(it.kind).water; // boats only go on water
    bot.yaw = it.yaw;
    bot.pos.set(it.x, it.y, it.z);
    bot.vel.set(0, 0, 0);
    bot.onExit = () => this.exitCar(bot);
    this.hooks.shared?.('pick', it);
    this.hooks.sound('load');
    const k = this._keys();
    const info = this.props.info(it.kind);
    const big = (it.scale || 1) >= 2;
    this.hooks.message(`${info.water ? '⛵' : '🚗'} Driving ${info.proper ? '' : 'the '}${info.name}!${info.water ? ' Water only.' : big ? ' Nothing can stop you.' : ''} ${k.horn} for a boost, ${k.exit} to get out`);
    this.hooks.driving?.(true);
  }

  exitCar(bot) {
    if (!this.driving) return;
    const { item, mesh } = this.driving;
    this.driving = null;
    mesh.removeFromParent();
    bot.driving = 0;
    bot.plane.body.visible = true;
    this.props.drop(item, bot.pos.x, bot.pos.z, bot.yaw);
    this.hooks.shared?.('prop', item);
    const r = bot.right;
    bot.pos.x += r.x * (this.props.radius(item) + 4);
    bot.pos.z += r.z * (this.props.radius(item) + 4);
    bot.vel.set(0, 0, 0);
    bot.boost = 0;
    this.hooks.driving?.(false);
  }

  /** While driving, SMASH honks and gives a short burst of speed. */
  honk(bot) {
    if (!this.driving) return false;
    this.hooks.sound('horn');
    bot.boost = 1.5;
    return true;
  }

  /** A supersized car (or other drivable thing) close enough to get into, or null. */
  driveTarget(bot) {
    if (this.driving || this.held) return null;
    let best = null;
    let bestD = 12;
    for (const it of this.props.items) {
      if (it.held || !this.props.info(it.kind).drive) continue;
      if (Math.abs(it.y - bot.pos.y) > ROBOT_HEIGHT * (bot.size || 1)) continue;
      const d = Math.hypot(it.x - bot.pos.x, it.z - bot.pos.z) - this.props.radius(it);
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    return best;
  }

  /** The nearest thing lying around, for the "nothing here" hint: { name, dist, side }. */
  nearestHint(bot) {
    const it = this.props.nearest(bot.pos.x, bot.pos.z, 4000);
    if (!it) return null;
    const dx = it.x - bot.pos.x;
    const dz = it.z - bot.pos.z;
    const f = bot.forward;
    const r = bot.right;
    const ahead = dx * f.x + dz * f.z;
    const right = dx * r.x + dz * r.z;
    const side = Math.abs(ahead) > Math.abs(right) ? (ahead > 0 ? 'ahead' : 'behind you') : right > 0 ? 'to your right' : 'to your left';
    return { name: this.props.info(it.kind).name, dist: Math.round(Math.hypot(dx, dz)), side };
  }

  // ---------------------------------------------------------------- actions
  /** Punch: the hit lands a moment after the swing starts. */
  smash(bot) {
    if (this.honk(bot)) return;
    if (this.held || this.pending.length) return;
    bot.plane.punch();
    this.pending.push({ t: 0.16, bot });
  }

  /** Landing hard from a jump shakes down everything around the feet. */
  slam(bot, speed) {
    const r = THREE.MathUtils.clamp(speed * 0.3, 10, 22) * (bot.size || 1);
    this.burst(bot.pos.x, bot.pos.y, bot.pos.z, 8, 0xb5b0a4, 14);
    this.explode(bot.pos.x, bot.pos.y + 2, bot.pos.z, r * 0.8);
    return this.blast(bot.pos.x, bot.pos.y + 3, bot.pos.z, r, bot.pos, 'stomp', bot.size || 1);
  }

  /** How the drive, horn and exit controls are named on this device (hooks.keys). */
  _keys() {
    return this.hooks.keys?.() || { drive: '🚗 DRIVE', horn: 'HORN', exit: 'EXIT (jump)' };
  }

  /** Pick up the nearest loose object or car, or throw the one being carried. */
  grabOrThrow(bot) {
    if (this.driving) return this.exitCar(bot);
    if (this.held) return this._throw(bot);
    const ride = this.driveTarget(bot);
    // Big enough to ride in (twice the robot's size or more: a 2x car for a normal robot, a normal car for a 1/2x one).
    if (ride && !this.noDrive && (ride.scale || 1) >= 2 * (bot.size || 1) && !this.props.info(ride.kind).fly) return this.enterCar(bot, ride);
    const f = bot.forward;
    const cx = bot.pos.x + f.x * 4 * (bot.size || 1);
    const cz = bot.pos.z + f.z * 4 * (bot.size || 1);
    let it = this.props.nearest(cx, cz, GRAB * (bot.size || 1));
    // A game's own object (Car Toss) wins when it's in reach.
    const pref = this.prefer;
    if (pref && !pref.held && Math.hypot(pref.x - cx, pref.z - cz) - this.props.radius(pref) < GRAB * (bot.size || 1) + 2) it = pref;
    const car = it === pref && pref ? null : this.traffic.near(cx, cz, GRAB + 2)[0];
    if (car && (!it || Math.hypot(car.x - cx, car.z - cz) < Math.hypot(it.x - cx, it.z - cz))) {
      this.traffic.remove(car);
      const added = this.props.add(car.propKind || 'car', car.x, car.z, car.yaw, car.color);
      if (added) this.hooks.shared?.('prop', added);
      it = added || it;
    }
    if (!it || Math.abs(it.y - bot.pos.y) > ROBOT_HEIGHT * (bot.size || 1)) {
      const h = this.nearestHint(bot);
      this.hooks.message(h ? `Nothing in reach. Nearest: ${h.name}, ${h.dist} m ${h.side} (yellow arrow)` : 'Nothing to grab here');
      return false;
    }
    if (this.props.info(it.kind).drive && it.scale >= 2 && !this.props.info(it.kind).fly && !this.noDrive) return this.enterCar(bot, it);
    if (it.scale > 2 * (bot.size || 1)) {
      this.hooks.message(`That ${this.props.info(it.kind).name} is too big to lift now. Shrink it first!`);
      return false;
    }
    const mesh = this.props.lift(it);
    bot.plane.hands.add(mesh);
    mesh.position.set(0, 0, 0);
    this.held = { item: it, mesh };
    this.hooks.shared?.('pick', it);
    this.hooks.sound('load');
    const name = this.props.info(it.kind).name;
    this.hooks.message(`Picked up ${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}!`);
    return true;
  }

  _throw(bot) {
    const { item, mesh } = this.held;
    this.held = null;
    const f = bot.forward;
    this.scene.add(mesh);
    mesh.position.set(bot.pos.x + f.x * 1.2, bot.pos.y + ROBOT_HEIGHT + 2.2, bot.pos.z + f.z * 1.2);
    mesh.quaternion.copy(bot.quat);
    const v = new THREE.Vector3(f.x * 52 + bot.vel.x, 20 + Math.max(0, bot.vel.y), f.z * 52 + bot.vel.z);
    this.flying.push({ item, mesh, v, spin: 4, thrown: true, from: bot.pos.clone(), hits: 0 });
    this.hooks.shared?.('throw', item, { p: mesh.position, v });
    this.hooks.threw?.();
    this.stats.thrown++;
    this.hooks.sound('throw');
    return true;
  }

  /** Let go of whatever is carried (when changing back into the vehicle). */
  release(bot) {
    this.exitCar(bot);
    if (!this.held) return;
    const { item, mesh } = this.held;
    this.held = null;
    mesh.removeFromParent();
    const f = bot.forward;
    this.props.drop(item, bot.pos.x + f.x * 7, bot.pos.z + f.z * 7, bot.yaw);
    this.hooks.shared?.('prop', item);
  }

  _launch(it, v) {
    if (it.held) return;
    const mesh = this.props.lift(it);
    mesh.position.set(it.x, it.y + 1, it.z);
    mesh.rotation.y = it.yaw;
    if ((it.scale || 1) > 1) v.multiplyScalar(1 / Math.sqrt(it.scale)); // big things don't fly as far
    this.scene.add(mesh);
    this.flying.push({ item: it, mesh, v, spin: 3 + Math.random() * 3, from: new THREE.Vector3(it.x, it.y, it.z), hits: 0 });
    this.hooks.shared?.('throw', it, { p: mesh.position, v });
  }

  /**
   * Another player in the room threw or kicked something: fly it along the same
   * path here (just for show: their game does the smashing and tells us).
   */
  remoteThrow(it, p, v) {
    if (this.held?.item === it) {
      this.held.mesh.removeFromParent();
      this.held = null;
    }
    for (const o of this.flying.filter((f) => f.item === it)) {
      this.scene.remove(o.mesh);
      this.flying.splice(this.flying.indexOf(o), 1);
    }
    it.held = true;
    this.props._write(it);
    const mesh = this.props.mesh(it.kind, it.tint);
    mesh.scale.setScalar(it.scale || 1);
    mesh.position.set(p.x, p.y, p.z);
    this.scene.add(mesh);
    this.flying.push({ item: it, mesh, v: new THREE.Vector3(v.x, v.y, v.z), spin: 4, remote: true, from: new THREE.Vector3(p.x, p.y, p.z), hits: 0 });
  }

  // ---------------------------------------------------------------- per frame
  /**
   * The Batmobile driving into loose things and traffic: they are knocked out
   * of the way (like the robot's car does), but buildings are left alone.
   */
  bump(car) {
    if (car.speed < 6) return;
    for (const it of this.props.within(car.pos.x, car.pos.z, 3.2)) {
      if (it.held || (it.scale || 1) >= 2 || Math.abs(it.y - car.pos.y) > 4) continue;
      this._launch(it, new THREE.Vector3(car.vel.x, 0, car.vel.z).multiplyScalar(1.2).setY(8 + car.speed * 0.2));
    }
    for (const t of this.traffic.near(car.pos.x, car.pos.z, 4.5)) {
      if (Math.abs(t.y - car.pos.y) > 4) continue;
      this.traffic.remove(t);
      const it = this.props.add(t.propKind || 'car', t.x, t.z, t.yaw, t.color);
      if (it) this._launch(it, new THREE.Vector3(car.vel.x, 0, car.vel.z).multiplyScalar(1.1).setY(9));
      this.hooks.sound?.('break');
    }
  }

  update(dt, bot) {
    this.time += dt;
    this._updateBricks(dt);
    this._updateBalls(dt);
    // Point out the nearest thing to grab (within 150 m) while the robot's hands are free.
    const ride = bot ? this.driveTarget(bot) : null;
    const near = ride || (bot && !this.held && !this.driving ? this.props.nearest(bot.pos.x, bot.pos.z, 150) : null);
    this.marker.visible = !!near;
    this.marker.material.color.setHex(ride ? 0x3ee06a : 0xffe14d);
    this.marker.scale.setScalar(ride ? 2 : 1);
    if (near) {
      this.marker.position.set(near.x, near.y + this.props.radius(near) * 2 + 6 + Math.sin(this.time * 4) * 1.2, near.z);
      this.marker.rotation.y = this.time * 2;
    }
    // Punches landing.
    for (const p of [...this.pending]) {
      p.t -= dt;
      if (p.t > 0) continue;
      this.pending.splice(this.pending.indexOf(p), 1);
      const f = p.bot.forward;
      const k = p.bot.size || 1; // a bigger robot's fist lands farther out and hits a wider area
      const x = p.bot.pos.x + f.x * 7 * k;
      const z = p.bot.pos.z + f.z * 7 * k;
      this.blast(x, p.bot.pos.y + 8 * k, z, REACH * k, p.bot.pos, 'punch', k);
    }
    // The car being driven: wheels roll and steer, the body leans into turns and dips when braking.
    const dr = this.driving;
    if (dr?.wheels && bot) {
      const along = bot.vel.x * bot.forward.x + bot.vel.z * bot.forward.z;
      const steer = -(bot.ctrl?.roll || 0) * 0.5;
      for (const w of dr.wheels) {
        w.mesh.rotation.x -= (along * dt) / w.r;
        if (w.front) w.pivot.rotation.y = steer;
      }
      const accel = (Math.abs(along) - dr.lastSpeed) / Math.max(dt, 1e-3);
      dr.lastSpeed = Math.abs(along);
      dr.lean += ((bot.ctrl?.roll || 0) * Math.min(1, Math.abs(along) / 20) * 0.09 - dr.lean) * (1 - Math.exp(-dt * 5));
      dr.dip += (THREE.MathUtils.clamp(-accel * 0.004, -0.05, 0.05) - dr.dip) * (1 - Math.exp(-dt * 6));
      dr.body.rotation.z = dr.lean;
      dr.body.rotation.x = dr.dip;
    }
    if (bot) {
      // Walking through trees knocks them over; walking into things kicks them.
      if (bot.speed > 3 || !bot.onGround) {
        for (const c of this.world.collidersNear(bot.pos.x, bot.pos.z, 4)) {
          if (c.t === 'tree' && c.top > bot.pos.y && Math.hypot(c.x - bot.pos.x, c.z - bot.pos.z) < 4.5) {
            this.wreck(c, { x: bot.vel.x || 1, z: bot.vel.z });
          }
        }
      }
      // Supersized things (2x and up) are solid to a walking robot: it stops at
      // them instead of kicking them away, so it can climb into a big car.
      if (!bot.driving) {
        for (const it of this.props.within(bot.pos.x, bot.pos.z, 3)) {
          if ((it.scale || 1) < 2 || Math.abs(it.y - bot.pos.y) > 6) continue;
          const dx = bot.pos.x - it.x;
          const dz = bot.pos.z - it.z;
          const d = Math.hypot(dx, dz) || 1;
          const keep = this.props.radius(it) + 3;
          if (d < keep) {
            bot.pos.x = it.x + (dx / d) * keep;
            bot.pos.z = it.z + (dz / d) * keep;
            const into = (bot.vel.x * -dx + bot.vel.z * -dz) / d;
            if (into > 0) {
              bot.vel.x += (dx / d) * into;
              bot.vel.z += (dz / d) * into;
            }
          }
        }
      }
      if (bot.onGround && bot.speed > 6) {
        const reach = bot.driving ? 2 * bot.driving : 0;
        for (const it of this.props.within(bot.pos.x, bot.pos.z, 2.5 + reach)) {
          if (it === this.driving?.item) continue;
          if (!bot.driving && (it.scale || 1) >= 2) continue;
          if (Math.abs(it.y - bot.pos.y) < 4) this._launch(it, new THREE.Vector3(bot.vel.x, 0, bot.vel.z).multiplyScalar(1.5).setY(10 + bot.speed * 0.3));
        }
        for (const car of this.traffic.near(bot.pos.x, bot.pos.z, 4.5 + reach)) {
          if (Math.abs(car.y - bot.pos.y) > 4) continue;
          this.traffic.remove(car);
          this.stats.cars++;
          this.score(15, 'car');
          this.explode(car.x, car.y + 2, car.z, 6);
          const it = this.props.add(car.propKind || 'car', car.x, car.z, car.yaw, car.color);
          if (it) this._launch(it, new THREE.Vector3(bot.vel.x, 0, bot.vel.z).multiplyScalar(1.5).setY(14));
        }
      }
    }
    // Things in the air.
    const w = this.world;
    for (const o of [...this.flying]) {
      const info = { ...this.props.info(o.item.kind), r: this.props.radius(o.item) };
      o.v.y -= 30 * dt;
      const steps = Math.max(1, Math.ceil((o.v.length() * dt) / 2.5));
      let done = false;
      for (let i = 0; i < steps && !done; i++) {
        o.mesh.position.addScaledVector(o.v, dt / steps);
        const p = o.mesh.position;
        // Thrown things smash what they hit and lose most of their speed.
        if (o.thrown && !o.remote && w.hitsObstacle({ x: p.x, y: p.y + info.r, z: p.z }, info.r)) {
          this.explode(p.x, p.y + info.r, p.z, info.r * 2.2 + 4);
          const n = this.blast(p.x, p.y + info.r, p.z, info.r + 3, o.from, 'car');
          o.hits += n;
          if (!n || o.hits > 3) {
            o.v.multiplyScalar(-0.15);
            o.thrown = false;
          } else {
            o.v.multiplyScalar(0.55);
          }
        }
        // Lands on a bridge deck if it comes down onto one (not if it's already below it).
        const deck = w.deckAt?.(p.x, p.z);
        const g = deck !== null && deck !== undefined && p.y >= deck - 1.5 ? deck : w.heightAt(p.x, p.z);
        if (p.y <= g) {
          p.y = g;
          if (o.thrown) {
            this.explode(p.x, p.y + 2, p.z, info.r * 2 + 3);
            this.blast(p.x, p.y + 2, p.z, info.r + 2, o.from, 'car'); // cars and props it lands on
            this.hooks.landed?.(o.item, p.x, p.z); // in the water by an awake squid: it's eaten instead of you
          }
          o.thrown = false;
          if (Math.abs(o.v.y) > 9 && (o.bounces = (o.bounces || 0) + 1) < (info.bouncy ? 6 : 2)) {
            o.v.y *= info.bouncy ? -0.7 : -0.3;
            o.v.x *= 0.6;
            o.v.z *= 0.6;
          } else {
            done = true;
          }
        }
      }
      o.mesh.rotation.x += o.spin * dt;
      o.mesh.rotation.z += o.spin * 0.6 * dt;
      if (done || Math.abs(o.mesh.position.x) > w.halfX + 2000 || Math.abs(o.mesh.position.z) > w.halfZ + 2000) {
        this.scene.remove(o.mesh);
        this.flying.splice(this.flying.indexOf(o), 1);
        this.props.drop(o.item, o.mesh.position.x, o.mesh.position.z, o.mesh.rotation.y);
        if (!o.remote) this.hooks.shared?.('prop', o.item);
      }
    }
  }

  /** Put the city back together and forget the score. */
  reset() {
    this.world.repair();
    this.traffic.restore();
    for (const o of this.flying) {
      this.scene.remove(o.mesh);
      this.props.drop(o.item, o.mesh.position.x, o.mesh.position.z, 0);
    }
    this.flying = [];
    this.pending = [];
    this.points = 0;
    for (const it of this.props.items) if (it.scale !== 1) this.props.resize(it, 1);
    for (const t of this.world.toilets || []) if ((t.scale || 1) !== 1) this.world.resizeToilet(t, 1);
    this.stats = { buildings: 0, trees: 0, cars: 0, thrown: 0 };
  }

  /** Things lying around near (x, z), for the minimap in robot mode. */
  mapMarks(x, z, r) {
    return this.props.items.filter((it) => !it.held && Math.abs(it.x - x) < r && Math.abs(it.z - z) < r);
  }

  dispose() {
    this.scene.remove(this.bricks);
  }
}
