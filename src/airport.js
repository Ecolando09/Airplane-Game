import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { LEGO, legoMaterial, NIGHT, isLego } from './lego.js';
import { glowPoints } from './nightlights.js';

// Plans 10 and 11: the city's real airport, from public/cities/<city>-airport.json
// (tools/build_airport.py): runways, taxiways and aprons where they really are, the
// real terminals, concourses, hangars, garages and tower with an architecture per kind,
// jet bridges, floodlight masts and fuel tanks, and the game's walk-in terminal inside
// the real building that has the most gates. Everything here is in world metres.

const GRID = 100; // metres per cell for the "what's here" lookups

function colour(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  const c = new THREE.Color(hex);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/** Colour a geometry by face: upward faces (roofs) one colour, the rest (walls) another. */
function colourByFace(geo, roof, wall) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const cr = new THREE.Color(roof);
  const cw = new THREE.Color(wall);
  const a = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) (n.getY(i) > 0.5 ? cr : cw).toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/**
 * Collects vertex-coloured parts so a whole kind of material is one mesh. Coordinates are
 * the group's local ones: x = a * side, z = s (side is 1 in world groups).
 */
class Parts {
  constructor(side = 1) {
    this.side = side;
    this.lists = { solid: [], glass: [], glow: [], win: [] };
  }

  box(a, s, y, la, ls, h, hex, list = 'solid') {
    this.lists[list].push(colour(new THREE.BoxGeometry(la, h, ls).translate(a * this.side, y + h / 2, s), hex));
  }

  /** A box turned by yaw (about +Y), its bottom at y. */
  obox(x, z, y, lx, lz, h, yaw, hex, list = 'solid') {
    this.lists[list].push(colour(new THREE.BoxGeometry(lx, h, lz).rotateY(yaw).translate(x, y + h / 2, z), hex));
  }

  cyl(a, s, y, r0, r1, h, hex, seg = 16, list = 'solid') {
    this.lists[list].push(colour(new THREE.CylinderGeometry(r1, r0, h, seg).translate(a * this.side, y + h / 2, s), hex));
  }

  add(geo, hex, list = 'solid') {
    this.lists[list].push(hex === null ? geo : colour(geo, hex));
  }

  /** A curved roof: an arch profile across s (s0..s1, from y0 rising rise), length la along a. */
  arch(a, s0, s1, y0, rise, la, thick, hex) {
    this.add(archGeometry(s0, s1, y0, rise, la, thick).translate(a * this.side + la / 2, 0, 0), hex);
  }

  mesh(list, mat) {
    if (!this.lists[list].length) return null;
    const geo = mergeGeometries(this.lists[list]);
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = list === 'solid' || list === 'win';
    m.receiveShadow = true;
    return m;
  }
}

/** An arch profile across local z (z0..z1), extruded along local -x from 0 to -len. */
function archGeometry(z0, z1, y0, rise, len, thick) {
  const sh = new THREE.Shape();
  const n = 12;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([z0 + (z1 - z0) * t, y0 + rise * Math.sin(Math.PI * t)]);
  }
  sh.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) sh.lineTo(x, y);
  for (const [x, y] of pts.reverse()) sh.lineTo(x, y + thick);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 1 });
  g.rotateY(-Math.PI / 2); // profile x (z) -> local z; extrusion -> local -x
  return g;
}

const GLASS = 0x7fb6d1;
const WHITE = 0xf4f4f4;

/** Points of a flat [x, z, x, z, ...] list. */
const ring = (f) => {
  const out = [];
  for (let i = 0; i < f.length; i += 2) out.push([f[i], f[i + 1]]);
  return out;
};

function pointInRing(x, z, f) {
  let inside = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i];
    const zi = f[i + 1];
    const xj = f[j];
    const zj = f[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function bounds(f) {
  let minx = Infinity;
  let minz = Infinity;
  let maxx = -Infinity;
  let maxz = -Infinity;
  for (let i = 0; i < f.length; i += 2) {
    minx = Math.min(minx, f[i]);
    maxx = Math.max(maxx, f[i]);
    minz = Math.min(minz, f[i + 1]);
    maxz = Math.max(maxz, f[i + 1]);
  }
  return { minx, minz, maxx, maxz };
}

/** Distance from (x, z) to segment a-b. */
function segDist(x, z, ax, az, bx, bz) {
  const ex = bx - ax;
  const ez = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}

/** The minimum-area rectangle around a ring, roughly: the longest edge's direction. { cx, cz, ux, uz, L, W } */
function obb(f) {
  const pts = ring(f);
  let best = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dz = pts[i + 1][1] - pts[i][1];
    const l = Math.hypot(dx, dz);
    if (l < 1) continue;
    const ux = dx / l;
    const uz = dz / l;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, z] of pts) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const um = (u0 + u1) / 2;
      const vm = (v0 + v1) / 2;
      best = { area, cx: um * ux - vm * uz, cz: um * uz + vm * ux, ux, uz, L: u1 - u0, W: v1 - v0 };
    }
  }
  if (best && best.W > best.L) {
    // Make L the long side.
    best = { ...best, ux: -best.uz, uz: best.ux, L: best.W, W: best.L };
  }
  return best;
}

/**
 * The airport's pavement and buildings, for quick "what's at (x, z)" questions. Built
 * by the World before the terrain is made (it decides which map buildings and trees
 * are left out), and used by the Airport and the flight model.
 */
export class AirportPlan {
  constructor(data) {
    this.data = data;
    this.cells = new Map();
    const put = (b, item) => {
      for (let gx = Math.floor(b.minx / GRID); gx <= Math.floor(b.maxx / GRID); gx++) {
        for (let gz = Math.floor(b.minz / GRID); gz <= Math.floor(b.maxz / GRID); gz++) {
          const k = gx * 100003 + gz;
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(item);
        }
      }
    };
    // Pavement: taxiway and runway segments with their half-widths, and apron outlines.
    for (const t of [...data.taxiways, ...data.runways]) {
      const p = t.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const hw = t.w / 2 + 2;
        const b = { minx: Math.min(p[i], p[i + 2]) - hw, maxx: Math.max(p[i], p[i + 2]) + hw, minz: Math.min(p[i + 1], p[i + 3]) - hw, maxz: Math.max(p[i + 1], p[i + 3]) + hw };
        put(b, { k: 'seg', ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], hw });
      }
    }
    for (const a of data.aprons) put(bounds(a), { k: 'apron', p: a, ...bounds(a) });
    // Buildings (their whole real footprint) and the walk-in terminal's rectangle.
    data.buildings.forEach((b, i) => put(bounds(b.all), { k: 'bld', p: b.all, i, ...bounds(b.all) }));
    const w = data.walkin;
    if (w) {
      const r = [];
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) r.push(w.x + w.ux * u * (w.len / 2 + 2) + w.vx * v * (w.depth / 2 + 2), w.z + w.uz * u * (w.len / 2 + 2) + w.vz * v * (w.depth / 2 + 2));
      this.walkRect = r;
      put(bounds(r), { k: 'bld', p: r, i: -1, ...bounds(r) });
    }
  }

  _cell(x, z) {
    return this.cells.get(Math.floor(x / GRID) * 100003 + Math.floor(z / GRID)) || [];
  }

  /** On a taxiway, runway or apron? */
  paved(x, z, pad = 0) {
    for (const it of this._cell(x, z)) {
      if (it.k === 'seg') {
        if (segDist(x, z, it.ax, it.az, it.bx, it.bz) < it.hw - 2 + pad) return true;
      } else if (it.k === 'apron' && x >= it.minx - pad && x <= it.maxx + pad && z >= it.minz - pad && z <= it.maxz + pad) {
        if (pointInRing(x, z, it.p)) return true;
      }
    }
    return false;
  }

  /** Inside an airport building's real footprint (or the walk-in terminal)? */
  building(x, z) {
    for (const it of this._cell(x, z)) {
      if (it.k === 'bld' && x >= it.minx && x <= it.maxx && z >= it.minz && z <= it.maxz && pointInRing(x, z, it.p)) return true;
    }
    return false;
  }
}

/** Draw the real airport's pavement and buildings on the street map (the minimap, the Lego ground). */
export function drawAirportMap(g, data, toPx) {
  const path = (f, close = true) => {
    g.beginPath();
    for (let i = 0; i < f.length; i += 2) {
      const [X, Y] = toPx(f[i], f[i + 1]);
      i ? g.lineTo(X, Y) : g.moveTo(X, Y);
    }
    if (close) g.closePath();
  };
  const scale = Math.abs(toPx(1, 0)[0] - toPx(0, 0)[0]);
  g.fillStyle = '#8f9396';
  for (const a of data.aprons) {
    path(a);
    g.fill();
  }
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = '#6b6d70';
  for (const t of data.taxiways) {
    g.lineWidth = Math.max(1, t.w * scale);
    path(t.p, false);
    g.stroke();
  }
  g.strokeStyle = '#4d4f52';
  for (const r of data.runways) {
    g.lineWidth = Math.max(2, r.w * scale);
    path(r.p, false);
    g.stroke();
  }
  g.fillStyle = '#e8e6df';
  for (const b of data.buildings) {
    path(b.all);
    g.fill();
  }
}

// Wall and roof colours by kind (Lego look; the Realistic look uses the softer second set).
const LOOKS = {
  terminal: { wall: [0x9fc6d8, 0xa9c3cf], roof: [WHITE, 0xe3e1db], win: true },
  concourse: { wall: [0xa8cbdc, 0xb1c7d1], roof: [0xe8e6df, 0xd8d6cf], win: true },
  hangar: { wall: [0xb9bfc4, 0xaab0b5], roof: [LEGO.darkGray, 0x6b6f72], win: false },
  garage: { wall: [0x8d9093, 0x8a8c8c], roof: [0xa9acaf, 0x9a9c9d], win: false },
  hotel: { wall: [LEGO.tan, 0xc8b89a], roof: [LEGO.darkGray, 0x5e5e5e], win: true },
  tower: { wall: [0xe8e4da, 0xd7d3c9], roof: [LEGO.white, 0xcfcfcf], win: true },
  fire: { wall: [WHITE, 0xe0ddd5], roof: [LEGO.red, 0x9c2a22], win: false },
  cargo: { wall: [0xd9d4c4, 0xc9c5b8], roof: [0x9fa3a6, 0x8a8d90], win: true },
  other: { wall: [0xdcd6c8, 0xcdc6b8], roof: [0x8f9396, 0x7b7e80], win: true },
};

/**
 * The airport itself: built last in the World constructor, so its colliders get numbers
 * after every map building (rooms share those numbers).
 */
export class Airport {
  constructor(world, data, plan) {
    this.world = world;
    this.data = data;
    this.plan = plan;
    this.light = !!world.light;
    this.lego = isLego();
    this.colliders = [];
    this.focus = null; // the player's position, set each frame by the game
    this.stands = data.stands.map((s, i) => ({ ...s, i, board: !!data.walkin?.stands.includes(i) }));
    this.group = new THREE.Group(); // world coordinates
    world.scene.add(this.group);
    world.meshes.push(this.group);
    this.mats = {
      solid: legoMaterial({ vertexColors: true, studs: 2.4 }),
      win: legoMaterial({ vertexColors: true, studs: 2.4, windows: true }),
      glass: legoMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      inner: legoMaterial({ vertexColors: true }),
    };
    this.W = new Parts(1);
    this._buildPavement();
    this._buildBuildings();
    this._buildTower();
    this._buildMastsAndTanks();
    this._buildJetBridges();
    this._buildClutter();
    this._buildWindsock();
    if (data.walkin) this._buildWalkIn();
    for (const k of ['solid', 'win', 'glass', 'glow']) {
      const m = this.W.mesh(k, this.mats[k]);
      if (m) this.group.add(m);
    }
    this._buildLights();
    world.animate.push((t) => this._animate(t));
  }

  /** Ground height. */
  h(x, z) {
    return this.world.heightAt(x, z);
  }

  /** Is world point (x, z) on the airport's pavement (taxiways, aprons, runways)? */
  pavedAt(x, z) {
    return this.plan.paved(x, z);
  }

  /** The floor height of the walk-in terminal (its ground is flattened). */
  get y() {
    return this.tf ? this.tf.y : this.world.runway.y;
  }

  /** A solid box in world coordinates (axis ux, uz), half sizes hw, hd; base and top heights in world y. */
  addWorldBox(x, z, ux, uz, hw, hd, base, top, extra = {}) {
    const c = { t: 'box', x, z, c: ux, s: uz, hw, hd, base, top, h: top - base, airport: true, quiet: true, ...extra };
    const R = Math.hypot(hw, hd) + 1;
    const w = this.world;
    w._addCollider(c, x - R + w.halfX, z - R + w.halfZ, x + R + w.halfX, z + R + w.halfZ);
    this.colliders.push(c);
    return c;
  }

  addCyl(x, z, r, base, top) {
    const c = { t: 'cyl', x, z, r, base, top, h: top - base, airport: true, quiet: true };
    const w = this.world;
    w._addCollider(c, x - r + w.halfX, z - r + w.halfZ, x + r + w.halfX, z + r + w.halfZ);
    this.colliders.push(c);
    return c;
  }

  addPoly(f, base, top) {
    const b = bounds(f);
    const c = { t: 'poly', p: f, top, base, h: top - base, ...b, x: (b.minx + b.maxx) / 2, z: (b.minz + b.maxz) / 2, airport: true, quiet: true };
    const w = this.world;
    w._addCollider(c, b.minx + w.halfX, b.minz + w.halfZ, b.maxx + w.halfX, b.maxz + w.halfZ);
    this.colliders.push(c);
    return c;
  }

  // ------------------------------------------------------------- pavement and paint
  /** A ribbon along a polyline, draped on the ground. */
  _ribbon(p, w, lift, out, { dash = 0, gap = 0, step = 14 } = {}) {
    const pts = [];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i];
      const az = p[i + 1];
      const bx = p[i + 2];
      const bz = p[i + 3];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L / step));
      for (let k = i ? 1 : 0; k <= n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    if (pts.length < 2) return;
    const pos = [];
    const half = w / 2;
    let run = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / L;
      const nz = (bx - ax) / L;
      if (dash) {
        // Dashed: only the "on" stretches.
        const per = dash + gap;
        const on = run % per < dash;
        run += L;
        if (!on) continue;
      }
      const corners = [[ax + nx * half, az + nz * half], [ax - nx * half, az - nz * half], [bx - nx * half, bz - nz * half], [bx + nx * half, bz + nz * half]];
      const ys = corners.map(([x, z]) => this.h(x, z) + lift);
      const v = (k) => [corners[k][0], ys[k], corners[k][1]];
      pos.push(...v(0), ...v(1), ...v(2), ...v(0), ...v(2), ...v(3));
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.push(g);
  }

  _buildPavement() {
    const d = this.data;
    const asphalt = [];
    const concrete = [];
    const lines = [];
    const white = [];
    // Aprons: the outline triangulated, cut into small triangles, then laid on the ground.
    const tess = new TessellateModifier(28, 6);
    for (const a of d.aprons) {
      const sh = new THREE.Shape(ring(a).map(([x, z]) => new THREE.Vector2(x, -z)));
      let g = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      g = tess.modify(g);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, this.h(p.getX(i), p.getZ(i)) + 0.07);
      concrete.push(g);
    }
    for (const t of d.taxiways) {
      this._ribbon(t.p, t.w, 0.09, asphalt);
      this._ribbon(t.p, 0.5, 0.14, lines);
    }
    // The other runways (the game's own is drawn by the World): asphalt, edge lines, centre dashes, numbers.
    for (const r of d.runways) {
      if (r.main) continue;
      this._ribbon(r.p, r.w, 0.1, asphalt);
      this._ribbon(r.p, 0.9, 0.15, white, { dash: 36, gap: 24 });
      const p = r.p;
      const ex = p[p.length - 2] - p[0];
      const ez = p[p.length - 1] - p[1];
      const L = Math.hypot(ex, ez) || 1;
      const nx = -ez / L;
      const nz = ex / L;
      for (const e of [-1, 1]) this._ribbon(p.map((v, i) => v + (i % 2 ? nz : nx) * e * (r.w / 2 - 1.5)), 0.9, 0.15, white);
      this._runwayNumbers(r);
    }
    const flat = (list, hex, offset) => {
      if (!list.length) return;
      const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: hex, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset }));
      m.receiveShadow = true;
      this.group.add(m);
    };
    flat(concrete, this.lego ? 0x9a9d9f : 0x8e8f8c, -2);
    flat(asphalt, this.lego ? 0x55575a : 0x4c4d4c, -3);
    flat(lines, LEGO.yellow, -5);
    flat(white, 0xf4f4f4, -5);
    // Stand markings: a T bar where the nose stops.
    const tbar = [];
    for (const s of this.stands) {
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const nx = s.x + fx * 17;
      const nz = s.z + fz * 17;
      this._ribbon([nx - fz * 3, nz + fx * 3, nx + fz * 3, nz - fx * 3], 0.6, 0.16, tbar);
      this._ribbon([s.x - fx * 20, s.z - fz * 20, nx, nz], 0.35, 0.16, tbar);
    }
    flat(tbar, LEGO.yellow, -6);
  }

  _runwayNumbers(r) {
    if (this.light || !r.ref) return;
    const [a, b] = r.ref.split('/');
    const p = r.p;
    const ends = [[p[0], p[1], p[2], p[3], a], [p[p.length - 2], p[p.length - 1], p[p.length - 4], p[p.length - 3], b]];
    for (const [x, z, nx2, nz2, txt] of ends) {
      if (!txt) continue;
      const dx = nx2 - x;
      const dz = nz2 - z;
      const L = Math.hypot(dx, dz) || 1;
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 160;
      const g = cv.getContext('2d');
      g.fillStyle = '#f4f4f4';
      g.font = 'bold 96px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, 64, 84);
      const tex = new THREE.CanvasTexture(cv);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w * 0.5, r.w * 0.62).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -6, depthWrite: false }));
      const px = x + (dx / L) * 40;
      const pz = z + (dz / L) * 40;
      m.position.set(px, this.h(px, pz) + 0.2, pz);
      m.rotation.y = Math.atan2(-dx, -dz) + Math.PI; // (read from a plane landing on it)
      this.group.add(m);
    }
  }

  // ------------------------------------------------------------- buildings
  _buildBuildings() {
    const W = this.W;
    const look = (k) => LOOKS[k] || LOOKS.other;
    const pick = (pair) => (this.lego ? pair[0] : pair[1]);
    for (const b of this.data.buildings) {
      const L = look(b.k);
      // Base: the lowest ground under the footprint (as the map's buildings), less a metre.
      let base = Infinity;
      for (const f of b.p) for (const [x, z] of ring(f)) base = Math.min(base, this.h(x, z));
      if (!Number.isFinite(base)) continue;
      base -= 1;
      const h = b.h;
      const style = b.s || (b.k === 'hangar' ? 'hangar' : b.k === 'garage' ? 'garage' : '');
      const wallTop = style === 'hangar' ? Math.max(6, h - 4) : style === 'tent' ? Math.min(h, 14) : h;
      for (const f of b.p) {
        if (f.length < 6) continue;
        if (style === 'garage') this._garage(f, base, h);
        else {
          const g = this._extrude(f, base, base + 1 + wallTop);
          W.add(colourByFace(g, pick(L.roof), pick(L.wall)), null, L.win ? 'win' : 'solid');
        }
        this.addPoly(f, base, base + 1 + h);
      }
      const box = obb(b.all);
      if (!box) continue;
      if (style === 'hangar') this._hangarRoof(b, box, base + 1 + wallTop, h - wallTop, pick(L.roof));
      else if (style === 'tent') this._tentRoof(b, box, base + 1 + wallTop);
      else if (style === 'vault') this._vaultRoof(b, box, base + 1 + h);
      else if (style === 'dome') this._domeRoof(b, box, base + 1 + h);
      else if (style === 'curved') this._terminalRoof(b, box, base + 1 + h, true);
      else if ((b.k === 'terminal' || b.k === 'concourse') && !b.walkin) this._terminalRoof(b, box, base + 1 + h);
      if (b.k === 'fire' && !this.light) this._fireDoors(b, box, base + 1);
    }
  }

  /** A prism from a footprint ring, from y0 to y1. */
  _extrude(f, y0, y1) {
    const sh = new THREE.Shape(ring(f).map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.5, y1 - y0), bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y0, 0);
    return g;
  }

  /** A parking garage: open floors (a dark core) between concrete slabs. */
  _garage(f, base, h) {
    const W = this.W;
    const levels = Math.max(2, Math.round(h / 3.2));
    const c = ring(f).reduce((s, [x, z]) => [s[0] + x, s[1] + z], [0, 0]).map((v) => v / (f.length / 2));
    const core = f.map((v, i) => c[i % 2] + (v - c[i % 2]) * 0.97);
    W.add(colour(this._extrude(core, base, base + 1 + h), 0x3a3d40), null);
    for (let k = 0; k <= levels; k++) {
      const y = base + 1 + (h * k) / levels - 0.5;
      W.add(colourByFace(this._extrude(f, y, y + 0.9), 0xb3b5b7, this.lego ? 0xc9c6bd : 0xb8b6b0), null);
    }
  }

  /** A gentle arched roof over a terminal or concourse, along its length (where the footprint fills its box). */
  _terminalRoof(b, box, top, force = false) {
    const area = b.p.reduce((s, f) => s + polyArea(f), 0);
    if (!force && (area < 1500 || area / (box.L * box.W) < 0.6 || box.W > 140)) {
      // An irregular one: a roof slab with skylight ridges along it.
      return;
    }
    const g = archGeometry(-box.W / 2 - 2, box.W / 2 + 2, 0, Math.min(6, box.W * 0.12), box.L + 2, 0.6);
    g.translate(box.L / 2 + 1, top, 0);
    g.rotateY(0);
    this._place(g, box, WHITE);
  }

  /** Put a local-frame geometry (x along the box's length, z across) at the box. */
  _place(g, box, hex, list = 'solid') {
    const yaw = Math.atan2(-box.uz, box.ux);
    const top = new THREE.Matrix4().makeRotationY(yaw);
    g.applyMatrix4(top);
    g.translate(box.cx, 0, box.cz);
    this.W.add(g, hex, list);
  }

  /** DIA's Jeppesen Terminal: rows of white tent peaks over its great hall, with masts. */
  _tentRoof(b, box, top) {
    const span = Math.min(box.W - 10, 70);
    const len = box.L * 0.78;
    const rows = 2;
    const n = Math.max(4, Math.round(len / 20));
    const peaks = [];
    const masts = [];
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < n; k++) {
        const u = -len / 2 + (k + 0.5) * (len / n);
        const v = (r - (rows - 1) / 2) * (span / rows);
        const rad = Math.min(len / n, span / rows) * 0.62;
        const g = new THREE.ConeGeometry(rad, 16, this.lego ? 6 : 12, 1, true).translate(u, top + 8, v);
        peaks.push(g);
        masts.push(new THREE.CylinderGeometry(0.4, 0.4, 7, 6).translate(u, top + 18.5, v));
      }
    }
    // The fabric between the peaks (a low white skirt round the edge).
    peaks.push(new THREE.BoxGeometry(len + 6, 1.5, span + 6).translate(0, top + 0.75, 0));
    this._place(mergeGeometries(peaks), box, WHITE);
    this._place(mergeGeometries(masts), box, 0xd8d8d8);
  }

  /** Barrel vaults across the building, repeated along it (Hong Kong's Terminal 1, Lambert's Terminal 1). */
  _vaultRoof(b, box, top) {
    // Only where the building mostly fills its box (a roof over a Y-shaped one would cover the apron).
    const area = b.p.reduce((s, f) => s + polyArea(f), 0);
    if (area / (box.L * box.W) < 0.6) return;
    const bay = 36;
    const n = Math.max(1, Math.round(box.L / bay));
    const parts = [];
    for (let k = 0; k < n; k++) {
      const u = -box.L / 2 + k * (box.L / n);
      const g = archGeometry(-box.W / 2, box.W / 2, 0, Math.min(9, box.W * 0.15), box.L / n - 0.6, 0.5);
      g.translate(u + box.L / n - 0.3, top, 0);
      parts.push(g);
    }
    this._place(mergeGeometries(parts), box, 0xe9e7e0);
  }

  /** A glass dome (Changi's Jewel). */
  _domeRoof(b, box, top) {
    const r = Math.min(box.L, box.W) / 2;
    const g = new THREE.SphereGeometry(r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(box.L / 2 / r, 0.45, box.W / 2 / r).translate(0, top - 2, 0);
    this._place(g, box, 0x9fd3e8, 'glass');
  }

  /** A hangar: an arched roof across its width, and big doors on the side facing the pavement. */
  _hangarRoof(b, box, top, rise, hex) {
    const g = archGeometry(-box.W / 2 - 0.5, box.W / 2 + 0.5, 0, Math.max(2.5, rise), box.L + 1, 0.5);
    g.translate(box.L / 2 + 0.5, top, 0);
    this._place(g, box, hex);
    // Doors: on whichever long side is nearer pavement.
    const vx = -box.uz;
    const vz = box.ux;
    const side = this.plan.paved(box.cx + vx * (box.W / 2 + 20), box.cz + vz * (box.W / 2 + 20)) ? 1 : -1;
    const doorH = Math.max(4, Math.max(6, b.h - 4) - 1.5);
    const g2 = new THREE.BoxGeometry(box.L * 0.8, doorH, 0.4);
    g2.translate(0, top - Math.max(6, b.h - 4) + doorH / 2, side * (box.W / 2 + 0.25));
    this._place(colour(g2, LEGO.lightBlue), box, null);
    const stripe = new THREE.BoxGeometry(box.L * 0.85, 0.8, 0.5).translate(0, top - 0.6, side * (box.W / 2 + 0.3));
    this._place(colour(stripe, LEGO.yellow), box, null);
  }

  _fireDoors(b, box, base) {
    const vx = -box.uz;
    const vz = box.ux;
    const side = this.plan.paved(box.cx + vx * (box.W / 2 + 15), box.cz + vz * (box.W / 2 + 15)) ? 1 : -1;
    const g = new THREE.BoxGeometry(Math.min(box.L * 0.7, 30), 4.5, 0.3).translate(0, base + 2.25, side * (box.W / 2 + 0.2));
    this._place(colour(g, LEGO.red), box, null);
  }

  // ------------------------------------------------------------- the control tower
  _buildTower() {
    const t = this.data.tower;
    if (!t) return;
    const W = this.W;
    const y = this.h(t.x, t.z) - 0.5;
    const H = t.h;
    const r = Math.max(3.5, t.r || 5);
    W.cyl(t.x, t.z, y, r * 0.8, r * 0.5, H - 6, 0xe8e4da, 16);
    W.cyl(t.x, t.z, y + H - 6, r * 0.6, r, 1.2, 0xd8d4c8, 16);
    W.cyl(t.x, t.z, y + H - 4.8, r * 0.95, r * 0.95, 0.3, LEGO.darkGray, 20); // walkway
    W.cyl(t.x, t.z, y + H - 4.5, r * 0.88, r * 0.93, 3.6, GLASS, 20, 'glass');
    W.cyl(t.x, t.z, y + H - 0.9, r * 1.03, r * 1.03, 0.6, LEGO.white, 20);
    W.cyl(t.x, t.z, y + H - 0.3, r * 0.57, r * 0.3, 0.8, LEGO.lightGray, 12);
    for (const [dx, dz, hh] of [[1.2, 0.5, 6], [-1, -0.8, 4]]) W.cyl(t.x + dx, t.z + dz, y + H + 0.5, 0.08, 0.08, hh, LEGO.darkGray, 6);
    W.box(t.x, t.z + r + 2, y, 8, 6, 4, 0xd8d4c8); // the base building
    this.addCyl(t.x, t.z, r * 1.05, y, y + H + 0.5);
    this.addWorldBox(t.x, t.z + r + 2, 1, 0, 4, 3, y, y + 4);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 10), new THREE.MeshBasicMaterial({ color: 0x9cff9c }));
    b.position.set(t.x, y + H + 1, t.z);
    this.group.add(b);
    this.beacon = b;
  }

  // ------------------------------------------------------------- floodlight masts, fuel tanks
  _buildMastsAndTanks() {
    const W = this.W;
    const masts = this.data.masts.slice(0, this.light ? 40 : 200);
    for (const m of masts) {
      const y = this.h(m.x, m.z);
      const h = Math.max(12, Math.min(40, m.h || 22));
      W.cyl(m.x, m.z, y, 0.35, 0.25, h, LEGO.lightGray, 6);
      W.box(m.x, m.z, y + h, 3, 1, 1.2, 0x3b3e42);
      m.top = y + h;
    }
    this.masts = masts;
    for (const t of this.data.tanks) {
      const y = this.h(t.x, t.z) - 0.3;
      const hh = Math.max(6, Math.min(18, t.r * 1.1));
      W.cyl(t.x, t.z, y, t.r, t.r, hh, LEGO.white, 20);
      W.cyl(t.x, t.z, y + hh, t.r, t.r * 0.8, 0.8, LEGO.lightGray, 20);
      this.addCyl(t.x, t.z, t.r, y, y + hh + 0.8);
    }
  }

  // ------------------------------------------------------------- jet bridges (the static ones)
  _buildJetBridges() {
    const W = this.W;
    const walkStands = new Set(this.data.walkin?.stands || []);
    const tube = (ax, az, bx, bz, y) => {
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1) return;
      const yaw = Math.atan2(-(bx - ax), -(bz - az));
      W.obox((ax + bx) / 2, (az + bz) / 2, y, 3, L, 2.8, yaw, 0xd8d4c8);
      if (!this.light) W.obox((ax + bx) / 2, (az + bz) / 2, y + 1.7, 3.08, L, 0.8, yaw, 0x4f7f9a);
    };
    const used = new Set();
    // Real jet bridges, as mapped: tunnels along their lines, a leg at the plane end.
    for (const br of this.data.bridges) {
      const p = br;
      const ex = p[p.length - 2];
      const ez = p[p.length - 1];
      // Skip the ones at the walk-in's own gates (those move; see the walk-in).
      const near = this.stands.find((s) => Math.hypot(s.x - ex, s.z - ez) < 26 || Math.hypot(s.x - p[0], s.z - p[1]) < 26);
      if (near && walkStands.has(near.i)) continue;
      if (near) used.add(near.i);
      const y = this.h(p[0], p[1]) + 3.6;
      for (let i = 0; i + 3 < p.length; i += 2) tube(p[i], p[i + 1], p[i + 2], p[i + 3], y);
      W.box(ex, ez, y - 3.6, 0.5, 0.5, 3.6, LEGO.darkGray);
    }
    // Stands at a terminal wall with no mapped bridge: one from the wall to the plane's door.
    for (const s of this.stands) {
      if (used.has(s.i) || walkStands.has(s.i) || s.b < 0) continue;
      const kind = this.data.buildings[s.b]?.k;
      if (kind !== 'terminal' && kind !== 'concourse') continue;
      const door = this.doorOf(s);
      const y = this.h(s.wx, s.wz) + 3.6;
      tube(s.wx, s.wz, door.x, door.z, y);
      W.box(door.x, door.z, y - 3.6, 0.5, 0.5, 3.6, LEGO.darkGray);
    }
  }

  /** Where a parked jet's front left door is (the jet bridge docks there). */
  doorOf(s) {
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    // Left of the facing direction: (fz, -fx).
    return { x: s.x + fx * 10.5 + fz * 2.3, z: s.z + fz * 10.5 - fx * 2.3 };
  }

  // ------------------------------------------------------------- clutter on the aprons
  _buildClutter() {
    const W = this.W;
    const list = this.stands.slice(0, this.light ? 12 : 60);
    for (const s of list) {
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const rx = -fz;
      const rz = fx;
      const at = (f, r) => [s.x + fx * f + rx * r, s.z + fz * f + rz * r];
      for (const r of [-16, 16]) {
        const [x, z] = at(-6, r);
        const y = this.h(x, z);
        W.cyl(x, z, y, 0.35, 0.05, 0.9, LEGO.orange, 8);
      }
      if (this.light) continue;
      const [gx, gz] = at(19, 7);
      W.obox(gx, gz, this.h(gx, gz), 2.2, 1.6, 1.3, s.yaw, LEGO.yellow);
      for (let k = 0; k < 3; k++) {
        const [cx, cz] = at(-8 - k * 3.6, -13);
        const y = this.h(cx, cz);
        W.obox(cx, cz, y + 0.5, 1.8, 3, 0.15, s.yaw, LEGO.darkGray);
        W.obox(cx, cz, y + 0.65, 1.7, 2.8, 1.2, s.yaw, [LEGO.red, LEGO.blue, LEGO.green][k]);
      }
    }
  }

  _buildWindsock() {
    const rw = this.world.runway;
    const back = rw.length / 2 - 330;
    let pos = null;
    for (const side of [1, -1]) {
      for (const off of [70, 95, 120]) {
        const x = rw.x - rw.fx * back - rw.fz * off * side;
        const z = rw.z - rw.fz * back + rw.fx * off * side;
        if (!this.plan.paved(x, z, 8) && !this.plan.building(x, z)) {
          pos = { x, z };
          break;
        }
      }
      if (pos) break;
    }
    pos ||= { x: rw.x - rw.fx * back - rw.fz * 70, z: rw.z - rw.fz * back + rw.fx * 70 };
    const y = this.h(pos.x, pos.z);
    this.W.cyl(pos.x, pos.z, y, 0.15, 0.12, 7, LEGO.white, 8);
    const sock = new THREE.Group();
    sock.position.set(pos.x, y + 6.8, pos.z);
    sock.add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 3.4, 10, 1, true).rotateZ(Math.PI / 2).translate(1.7, 0, 0),
      new THREE.MeshLambertMaterial({ color: LEGO.orange, side: THREE.DoubleSide })));
    this.group.add(sock);
    this.sock = sock;
  }

  // ------------------------------------------------------------- the walk-in terminal
  // Its own frame: u along the building from the middle, v from the landside wall (0) to
  // the airside wall (42 in the layout's units, scaled to the real building's depth).
  // tgroup's local x is u; local z runs across (sign sgn: + toward the airside or not).
  tu(u) {
    return u;
  }

  tv(v) {
    const tf = this.tf;
    return tf.sgn * (v * tf.kv - tf.D / 2);
  }

  /** Terminal coordinates { u, v } of world point (x, z). */
  toTerm(x, z) {
    const tf = this.tf;
    const dx = x - tf.x;
    const dz = z - tf.z;
    return { u: dx * tf.ux + dz * tf.uz, v: ((dx * tf.vx + dz * tf.vz) + tf.D / 2) / tf.kv };
  }

  /** World point of terminal coordinates (u, v). */
  termWorld(u, v) {
    const tf = this.tf;
    const o = v * tf.kv - tf.D / 2;
    return { x: tf.x + tf.ux * u + tf.vx * o, z: tf.z + tf.uz * u + tf.vz * o };
  }

  /** World point at u, `out` metres outside the landside wall (negative: the airside). */
  landside(u, out) {
    const tf = this.tf;
    const o = -tf.D / 2 - out;
    return { x: tf.x + tf.ux * u + tf.vx * o, z: tf.z + tf.uz * u + tf.vz * o };
  }

  /** A solid box in terminal coordinates (centre u, v; half sizes hu, hv). Heights above the floor. */
  tBox(u, v, hu, hv, top, extra = {}) {
    const { base = 0, ...rest } = extra;
    const tf = this.tf;
    const p = this.termWorld(u, v);
    if (rest.bottom !== undefined) rest.bottom += tf.y;
    return this.addWorldBox(p.x, p.z, tf.ux, tf.uz, hu, hv > 1.5 ? hv * tf.kv : hv, tf.y + base, tf.y + top, rest);
  }

  get gateLetter() {
    return 'G';
  }

  _buildWalkIn() {
    const w = this.data.walkin;
    // The floor: the ground at the middle (the World flattened it there).
    const y = this.h(w.x, w.z);
    const sgn = Math.sign(w.vx * -w.uz + w.vz * w.ux) || 1;
    const rot = Math.atan2(-w.uz, w.ux);
    this.tf = { x: w.x, z: w.z, y, ux: w.ux, uz: w.uz, vx: w.vx, vz: w.vz, len: w.len, half: w.len / 2, D: w.depth, kv: w.depth / 42, sgn, rot,
      rot0: rot + (sgn > 0 ? Math.PI : 0), H: Math.max(10, w.built ? 10 : (this.data.buildings[w.b]?.h || 14)) };
    this.tgroup = new THREE.Group();
    this.tgroup.position.set(w.x, y, w.z);
    this.tgroup.rotation.y = rot;
    this.group.add(this.tgroup);
    this.T = new Parts(1); // the shell, in the terminal's frame
    this._buildShell();
    this._buildInterior();
    this._buildGateBridges();
    for (const k of ['solid', 'win', 'glass', 'glow']) {
      const m = this.T.mesh(k, this.mats[k]);
      if (m) this.tgroup.add(m);
    }
  }

  /** The walk-in terminal's outside: walls with two doorways on the landside, a glass airside wall, the roof. */
  _buildShell() {
    const P = this.T;
    const tf = this.tf;
    const h = tf.half;
    const H = tf.H;
    const land = (d) => tf.sgn * (-tf.D / 2 - d); // local z, d metres outside the landside wall
    const air = (d) => tf.sgn * (tf.D / 2 + d);
    const doors = (h > 40 ? [-30, 30] : [-Math.min(20, h - 8), Math.min(20, h - 8)]).filter((d) => Math.abs(d) < h - 4);
    this.doors = doors.map((d, k) => ({ u: d, ...this.landside(d, 0.5), name: k ? 'Arrivals' : 'Departures', open: 0 }));
    const wallZ = land(-0.5);
    let from = -h;
    for (const d of [...doors, h + 2.5]) {
      const to = d - 2.5;
      if (to > from) {
        P.box((from + to) / 2, wallZ, 0, to - from, 1, H, LEGO.lightGray, 'win');
        this.tBox((from + to) / 2, 0.5 / tf.kv, (to - from) / 2, 0.5, H);
      }
      from = d + 2.5;
    }
    for (const d of doors) {
      P.box(d, wallZ, 3, 5, 1, H - 3, LEGO.lightGray);
      this.tBox(d, 0.5 / tf.kv, 2.5, 0.5, H, { bottom: 3, base: 3 });
      P.box(d, land(0.2), 3, 5.6, 0.3, 0.5, LEGO.darkGray);
    }
    for (const e of [-1, 1]) {
      P.box(e * (h - 0.5), 0, 0, 1, tf.D, H, LEGO.lightGray, 'win');
      this.tBox(e * (h - 0.5), 21, 0.5, 21, H);
    }
    // The airside: a glass wall on a low base, with mullions (the gates are cut in the inside).
    const az = air(-0.5);
    P.box(0, az, 0, h * 2, 1, 0.8, LEGO.darkGray);
    P.box(0, az, 0.8, h * 2, 0.3, H - 0.8, GLASS, 'glass');
    for (let u = -h; u <= h; u += 6) P.box(u, az, 0.8, 0.3, 0.5, H - 0.8, LEGO.white);
    P.box(0, az, H - 0.6, h * 2, 0.6, 0.6, LEGO.white);
    // The roof: a slab (the collider: from the hall's ceiling, 8 m, to the top), curved on a built one.
    P.box(0, 0, H, h * 2 + 2, tf.D + 4, 0.5, 0xdedbd2);
    if (this.data.walkin.built) P.arch(0, land(4), air(4), H + 0.4, 2.2, h * 2 + 4, 0.5, WHITE);
    this.roof = this.tBox(0, 21, h + 1, 21 + 2 / tf.kv, H + 2.6, { bottom: 8 });
    // A canopy over the doors.
    P.box(0, land(4), 4.6, h * 2 - 4, 7, 0.35, WHITE);
    for (let u = -h + 4; u <= h - 4; u += 12) P.cyl(u, land(7), 0, 0.2, 0.2, 4.6, LEGO.lightGray, 8);
    // Sliding glass doors.
    this.doorMeshes = [];
    for (const d of this.doors) {
      const pair = [];
      for (const e of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 0.15), new THREE.MeshLambertMaterial({ color: GLASS, transparent: true, opacity: 0.5 }));
        m.position.set(d.u + e * 1.25, 1.5, land(0.1));
        this.tgroup.add(m);
        pair.push({ m, e, x0: m.position.x });
      }
      this.doorMeshes.push({ d, pair });
    }
    this._nameSign(land(4.3), air(4.3));
  }

  /** The airport's name on the roof edge, both sides. */
  _nameSign(zLand, zAir) {
    const tf = this.tf;
    const name = (this.world.data.airport || 'Airport').toUpperCase();
    const cv = document.createElement('canvas');
    cv.width = 2048;
    cv.height = 160;
    const g = cv.getContext('2d');
    g.fillStyle = '#1d3f73';
    g.fillRect(0, 0, 2048, 160);
    g.fillStyle = '#ffffff';
    let size = 110;
    g.font = `bold ${size}px Arial, sans-serif`;
    while (g.measureText(name).width > 1960 && size > 30) g.font = `bold ${(size -= 4)}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 1024, 84);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 });
    this.signMat = mat;
    const w = Math.min(tf.half * 2 - 6, 70);
    const hgt = (w * 160) / 2048;
    for (const [z, rot] of [[zLand, tf.sgn > 0 ? Math.PI : 0], [zAir, tf.sgn > 0 ? 0 : Math.PI]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), mat);
      m.position.set(0, tf.H + 2.2 + hgt / 2, z);
      m.rotation.y = rot;
      this.tgroup.add(m);
    }
  }

  _buildInterior() {
    const tf = this.tf;
    const h = tf.half;
    const H = 8; // the halls' ceiling
    const intl = tf.len > 160;
    const I = (this.inner = new Parts(1));
    this.innerGroup = new THREE.Group();
    this.tgroup.add(this.innerGroup);
    // (Long sizes across the building scale with its depth; walls stay a metre thick.)
    const sv = (lv) => (lv > 3 ? lv * tf.kv : lv);
    const ib = (u, v, y, lu, lv, hh, hex, list) => I.box(this.tu(u), this.tv(v), y, lu, sv(lv), hh, hex, list);
    const icyl = (u, v, y, r0, r1, hh, hex, seg) => I.cyl(this.tu(u), this.tv(v), y, r0, r1, hh, hex, seg);
    const S = (this.stations = {});
    // Floor slab, then tiles: lighter in the halls, a blue carpet at the gates.
    ib(0, 21, 0, h * 2, 42, 0.12, 0xd8d4c8);
    ib(0, 8, 0.13, h * 2 - 2, 16, 0.02, 0xe6e2d6);
    ib(0, 29, 0.13, h * 2 - 2, 26, 0.02, 0xd6d9dc);
    ib(0, 39, 0.15, h * 2 - 2, 5, 0.02, 0x5b7bb5);
    // ---- security wall (v = 16), one 12 m opening at u -4 .. +8
    const wv = 16;
    const open0 = -4;
    const open1 = 8;
    ib((-h + open0) / 2, wv, 0, open0 + h, 1, H, 0xd8d4c8);
    ib((open1 + h) / 2, wv, 0, h - open1, 1, H, 0xd8d4c8);
    this.tBox((-h + open0) / 2, wv, (open0 + h) / 2, 0.5, H);
    this.tBox((open1 + h) / 2, wv, (h - open1) / 2, 0.5, H);
    ib((open0 + open1) / 2, wv, 3.2, open1 - open0, 1, H - 3.2, 0xd8d4c8); // a header over the opening (a robot can't get over it either)
    this.tBox((open0 + open1) / 2, wv, (open1 - open0) / 2, 0.5, H, { bottom: 3.2 });
    // A big sign over it.
    ib(2, wv - 0.6, 3.6, 10, 0.2, 1.2, 0x1d3f73);
    // ---- check-in hall (v 0 .. 16)
    // Suitcase rack by the Departures door.
    const du = -30;
    ib(du - 7, 2.2, 0, 4, 1.2, 0.4, LEGO.darkGray);
    const cases = [LEGO.red, LEGO.blue, LEGO.yellow, LEGO.green, LEGO.orange, LEGO.medAzure];
    cases.forEach((c, k) => ib(du - 8.6 + (k % 3) * 1.1, 2.2, 0.4 + Math.floor(k / 3) * 0.9, 0.9, 0.6, 0.8, c));
    this.tBox(du - 7, 2.2, 2, 0.6, 2.2);
    S.rack = [{ u: du - 7, v: 3.6 }];
    // Ticket kiosks (yellow) in a row.
    S.kiosks = [];
    const nk = intl ? 6 : 4;
    for (let k = 0; k < nk; k++) {
      const u = -22 + k * 4;
      ib(u, 5.5, 0, 1, 0.8, 1.6, LEGO.yellow);
      ib(u, 5.08, 1.0, 0.8, 0.05, 0.5, 0x22323f); // its screen
      this.tBox(u, 5.5, 0.5, 0.4, 1.6);
      S.kiosks.push({ u, v: 4.4 });
    }
    // Check-in desks with a scale and a bag belt behind each, against the security wall.
    S.desks = [];
    const nd = intl ? 10 : 6;
    for (let k = 0; k < nd; k++) {
      const u = open0 - 6 - k * 5.5 + (intl ? 0 : 0);
      const uu = intl && k >= 5 ? open1 + 6 + (k - 5) * 5.5 : u;
      if (Math.abs(uu) > h - 4) continue;
      ib(uu, 12.4, 0, 3, 1.1, 1.1, LEGO.white);
      ib(uu, 12.4, 1.1, 3.1, 1.2, 0.08, LEGO.blue);
      ib(uu + 2, 12.4, 0, 0.9, 1, 0.45, LEGO.darkGray); // the scale
      ib(uu, 14.8, 0, 3.2, 1.2, 0.7, 0x3b3e42); // bag belt to the flap in the wall
      ib(uu, 15.45, 0.7, 1.4, 0.1, 0.9, LEGO.black); // the flap
      this.tBox(uu, 13.6, 1.8, 2.3, 1.2);
      S.desks.push({ u: uu + 2, v: 10.9 });
    }
    // Queue ropes in front of the desks (posts only block a little).
    for (let u = -h + 6; u < open0 - 4; u += 3) icyl(u, 9.2, 0, 0.08, 0.08, 1, LEGO.lightGray, 6);
    ib((-h + 6 + open0 - 4) / 2, 9.2, 0.9, open0 - 10 + h, 0.06, 0.06, LEGO.red);
    // Luggage trolleys inside the door.
    for (let k = 0; k < 4; k++) ib(du + 4 + k * 0.7, 2, 0, 0.6, 1.4, 0.9, LEGO.lightGray);
    // ---- security (v 16 .. 24): two lanes through the opening, each with a pass gate, an x-ray belt and an arch
    // [-4,-3] belt | [-3,0.5] lane 1 | [0.5,3.5] x-ray | [3.5,7] lane 2 | [7,8] belt
    for (const [u0, u1] of [[-4, -3], [0.5, 3.5], [7, 8]]) {
      const um = (u0 + u1) / 2;
      ib(um, 20, 0, u1 - u0, 6, 0.9, 0x3b3e42);
      this.tBox(um, 20, (u1 - u0) / 2, 3, 1.2);
    }
    ib(2, 20, 0.9, 2.4, 2, 1.4, 0xb9bfc4); // the x-ray tunnel
    ib(2, 18.9, 2.3, 1.6, 0.1, 1, 0x22323f); // its screen (the silly x-ray picture is a sign)
    this.lanes = [{ u0: -3, u1: 0.5 }, { u0: 3.5, u1: 7 }];
    this.barriers = this.lanes.map((ln) => {
      const um = (ln.u0 + ln.u1) / 2;
      ib(ln.u0 - 0.1, 17.2, 0, 0.3, 0.5, 1.1, LEGO.lightGray);
      return { c: this.tBox(um, 17.2, (ln.u1 - ln.u0) / 2, 0.15, 1.4, { gate: true }), u: um, v: 17.2 };
    });
    for (const ln of this.lanes) {
      // Walk-through arch.
      ib(ln.u0 + 0.15, 20.5, 0, 0.3, 0.6, 2.4, LEGO.lightGray);
      ib(ln.u1 - 0.15, 20.5, 0, 0.3, 0.6, 2.4, LEGO.lightGray);
      ib((ln.u0 + ln.u1) / 2, 20.5, 2.4, ln.u1 - ln.u0, 0.6, 0.3, LEGO.lightGray);
    }
    S.scan = this.lanes.map((ln) => ({ u: (ln.u0 + ln.u1) / 2, v: 16.2 }));
    S.arch = this.lanes.map((ln) => ({ u: (ln.u0 + ln.u1) / 2, v: 20.5 }));
    // A bench after it.
    ib(13, 23.5, 0, 5, 0.8, 0.5, LEGO.reddishBrown);
    this.tBox(13, 23.5, 2.5, 0.4, 0.6);
    // ---- concourse (v 24 .. 42): seats, a café, a toy shop, a newsstand, plants
    for (const v of [30, 34.5]) {
      for (const [u0, u1] of [[-h + 10, -10], [14, h - 10]]) {
        if (u1 - u0 < 4) continue;
        ib((u0 + u1) / 2, v, 0, u1 - u0, 1, 0.5, LEGO.darkGray);
        ib((u0 + u1) / 2, v + 0.4, 0.5, u1 - u0, 0.2, 0.6, LEGO.blue);
        this.tBox((u0 + u1) / 2, v, (u1 - u0) / 2, 0.6, 1.1);
      }
    }
    const shop = (u, w, color, label) => {
      ib(u, 26.5, 0, w, 1.2, 1.1, color);
      ib(u, 26.5, 1.1, w + 0.2, 1.4, 0.08, LEGO.white);
      ib(u, 25.2, 3.5, w, 0.2, 1, color); // its sign board
      this.tBox(u, 26.5, w / 2, 0.6, 1.2);
      return { u, label };
    };
    this.shops = [shop(-h + 6, 7, LEGO.reddishBrown, 'CAFÉ'), shop(h - 6, 7, LEGO.red, 'TOYS'), shop(-h + 15, 5, LEGO.blue, 'NEWS')];
    // Tiny planes in the toy shop window.
    for (let k = 0; k < 4; k++) ib(h - 8.5 + k * 1.6, 26.5, 1.25, 1.2, 0.2, 0.15, [LEGO.yellow, LEGO.red, LEGO.blue, LEGO.white][k]);
    for (const u of [-12, 12]) {
      icyl(u, 25, 0, 0.5, 0.6, 0.8, LEGO.reddishBrown, 8);
      I.add(new THREE.SphereGeometry(0.9, 8, 6).translate(this.tu(u), 1.5, this.tv(25)), LEGO.green);
      this.tBox(u, 25, 0.6, 0.6, 1.4);
    }
    // ---- gates on the airfield wall, in line with each stand's jet bridge
    this.gates = this.stands.filter((st) => st.board).map((st, k) => {
      const door = this.doorOf(st);
      const u = Math.max(-h + 5, Math.min(h - 5, this.toTerm(door.x, door.z).u)); // the jet bridge's rotunda, by the plane's door
      return { st, u, n: k + 1, name: st.ref || `${this.gateLetter}${k + 1}` };
    });
    // (Two gates too close together: spread them out.)
    this.gates.sort((p, q) => p.u - q.u);
    for (let k = 1; k < this.gates.length; k++) this.gates[k].u = Math.max(this.gates[k].u, this.gates[k - 1].u + 12);
    // The airfield wall, with a 3 m door at each gate (a door collider that opens), and a
    // short corridor out to the jet bridge behind it.
    const gaps = this.gates.map((g) => g.u).sort((p, q) => p - q);
    let from = -h;
    for (const gu of [...gaps, h + 1.5]) {
      const to = gu - 1.5;
      if (to > from) this.tBox((from + to) / 2, 41.5, (to - from) / 2, 0.5, H);
      from = gu + 1.5;
    }
    for (const g of this.gates) {
      g.door = this.tBox(g.u, 41.5, 1.5, 0.5, H, { gate: true });
      this.tBox(g.u, 41.5, 1.5, 0.5, H, { bottom: 3, base: 3 });
      ib(g.u, 41.5, 0, 3, 1.1, 3, 0x2f3a46); // the door (opens: hidden)
      // Corridor out to the rotunda: side walls, an end, a roof.
      const cv = 42 + 1.8;
      for (const e of [-1, 1]) {
        ib(g.u + e * 1.75, cv, 0, 0.5, 3.6, 3.2, 0xd8d4c8);
        this.tBox(g.u + e * 1.75, cv, 0.25, 1.8, 3.2);
      }
      ib(g.u, cv, 3.2, 4, 3.6, 0.3, 0xd8d4c8);
      this.tBox(g.u, cv + 1.9, 1.5, 0.15, 3.2);
      this.tBox(g.u, cv, 1.8, 1.8, 3.6, { bottom: 3.2, base: 3.2 });
      // Gate desk and sign.
      ib(g.u - 4.5, 38.6, 0, 2, 0.9, 1.1, LEGO.white);
      ib(g.u - 4.5, 38.6, 1.1, 2.1, 1, 0.08, LEGO.blue);
      this.tBox(g.u - 4.5, 38.6, 1, 0.45, 1.2);
      ib(g.u, 41, 3.4, 2.4, 0.2, 1, 0x1d3f73);
      g.desk = { u: g.u - 4.5, v: 37.2 };
      g.end = { u: g.u, v: 44.6 };
    }
    this.gateDoorMeshes = [];
    S.gates = this.gates.map((g) => g.desk);
    // Rooms for the camera (u0, u1, v0, v1): the check-in hall and the airside.
    this.rooms = [
      { u0: -h + 0.8, u1: h - 0.8, v0: 0.8, v1: wv - 0.8 },
      { u0: -h + 0.8, u1: h - 0.8, v0: wv + 0.8, v1: 41.2 },
    ];
    this._buildSignsInside();
    this._buildPeople();
    // A bright ceiling with strip lights (the sky light makes downward faces look dark).
    ib(0, 21, H - 0.12, h * 2 - 1, 41, 0.05, 0xe9e6dd, 'glow');
    for (let v = 4; v < 42; v += 6) ib(0, v, H - 0.2, h * 2 - 6, 0.5, 0.06, 0xfffbe8, 'glow');
    const solid = I.mesh('solid', this.mats.inner);
    if (solid) this.innerGroup.add(solid);
    const glow = I.mesh('glow', this.mats.glow);
    if (glow) this.innerGroup.add(glow);
    // The gate doors as their own meshes, so they can open.
    for (const g of this.gates) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.9, 0.3), new THREE.MeshLambertMaterial({ color: 0x5d6d7e }));
      m.position.set(this.tu(g.u), 1.45, this.tv(41.5) - this.tf.sgn * 0.6);
      m.rotation.y = this.tf.rot0;
      this.innerGroup.add(m);
      g.mesh = m;
    }
    this.closeAll();
  }

  /** Signs inside: the departures boards, the security sign, shop names, gate numbers, the x-ray screen. */
  _buildSignsInside() {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 512;
    this.boardCanvas = cv;
    this.boardTex = new THREE.CanvasTexture(cv);
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.drawBoard();
    const mat = new THREE.MeshBasicMaterial({ map: this.boardTex });
    const plane = (u, v, y, w, hgt, m) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), m);
      p.position.set(this.tu(u), y, this.tv(v));
      p.rotation.y = this.tf.rot0; // facing the road side (where the signs are read from)
      this.innerGroup.add(p);
      return p;
    };
    // Boards: on the security wall facing the hall, and in the concourse facing the gates.
    plane(-14, 15.4, 4.2, 6, 3, mat, 0);
    plane(0, 41.0 - 0.2, 5.2, 6, 3, mat, 0);
    const label = (txt, bg = '#1d3f73', fg = '#fff') => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = bg;
      g.fillRect(0, 0, 512, 128);
      g.fillStyle = fg;
      g.font = 'bold 72px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, 256, 68);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map: t });
    };
    plane(2, 15.35, 4.2, 9.6, 1.1, label('🛂 SECURITY'), 0);
    for (const sh of this.shops) plane(sh.u, 25.05, 4.0, 4, 1, label(sh.label, '#ffffff', '#1b2a34'), 0);
    for (const g of this.gates) plane(g.u, 40.85, 3.9, 2.2, 0.9, label(`GATE ${g.name}`), 0);
    this.xray = label('🦆', '#0d2236', '#9cf');
    this.xrayFaces = ['🦆', '🍌', '✈️', '🍉', '🧸', '🦖'];
    plane(2, 18.82, 2.8, 1.5, 0.9, this.xray, 0);
  }

  /** The departures board: made-up flights to the game's other cities (yours marked once you have a ticket). */
  drawBoard(mine = null) {
    const g = this.boardCanvas.getContext('2d');
    g.fillStyle = '#10161f';
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = '#f2cd37';
    g.font = 'bold 44px monospace';
    g.fillText('DEPARTURES', 30, 56);
    g.font = 'bold 34px monospace';
    const cities = ['TOKYO', 'DENVER', 'HONG KONG', 'SINGAPORE', 'ST. LOUIS', 'SAN FRANCISCO', 'FORT COLLINS', 'SPARTANBURG', 'ASPEN'];
    const rows = (this.flights ||= cities.slice(0, 7).map((c, k) => ({ no: `LS ${21 + k * 7}`, city: c, gate: this.gates?.[k % Math.max(1, this.gates.length)]?.name || 'A1', status: k % 3 ? 'ON TIME' : 'BOARDING' })));
    rows.forEach((r, k) => {
      const y = 116 + k * 54;
      const me = mine && r.no === mine.no;
      g.fillStyle = me ? '#2b5d2b' : k % 2 ? '#141c27' : '#10161f';
      g.fillRect(16, y - 38, 992, 50);
      g.fillStyle = me ? '#ffffff' : '#e8e8e8';
      g.fillText(r.no.padEnd(8), 30, y);
      g.fillText(r.city.slice(0, 13).padEnd(14), 210, y);
      g.fillText((r.gate || '').padEnd(4), 560, y);
      g.fillStyle = (me ? mine.status : r.status) === 'BOARDING' ? '#7CFC00' : '#f2cd37';
      g.fillText(me ? mine.status : r.status, 700, y);
    });
    if (this.boardTex) this.boardTex.needsUpdate = true;
  }

  /** Minifigure-style passengers and staff (one instanced mesh for bodies, one for heads). */
  _buildPeople() {
    const tf = this.tf;
    const n = this.light ? 8 : tf.len > 160 ? 40 : 20;
    const body = mergeGeometries([
      colour(new THREE.BoxGeometry(0.42, 0.55, 0.26).translate(0, 0.28, 0), 0x2a3550), // legs
      colour(new THREE.BoxGeometry(0.5, 0.55, 0.3).translate(0, 0.83, 0), 0xffffff), // torso (takes the colour)
      colour(new THREE.BoxGeometry(0.14, 0.45, 0.14).translate(-0.32, 0.85, 0), 0xffffff),
      colour(new THREE.BoxGeometry(0.14, 0.45, 0.14).translate(0.32, 0.85, 0), 0xffffff),
    ]);
    body.computeVertexNormals();
    const head = mergeGeometries([colour(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10).translate(0, 1.28, 0), LEGO.yellow), colour(new THREE.CylinderGeometry(0.19, 0.19, 0.1, 10).translate(0, 1.46, 0), LEGO.reddishBrown)]);
    head.computeVertexNormals();
    const mat = legoMaterial({ vertexColors: true });
    const bodies = new THREE.InstancedMesh(body, mat, n);
    const heads = new THREE.InstancedMesh(head, mat, n);
    const COLS = [LEGO.red, LEGO.blue, LEGO.green, LEGO.yellow, LEGO.orange, LEGO.medAzure, LEGO.white, LEGO.darkRed];
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const spots = [];
    for (const d of this.stations.desks) spots.push({ u: d.u - 2, v: 14.1, face: Math.PI, staff: true }); // agents behind the desks
    for (const g of this.gates) spots.push({ u: g.desk.u, v: 39.6, face: Math.PI, staff: true });
    for (const b of this.barriers) spots.push({ u: b.u + 2.6, v: 19, face: -Math.PI / 2, staff: true }); // an officer by each lane
    while (spots.length < n) {
      const k = spots.length;
      if (k % 3 === 0) spots.push({ u: -24 + rand() * 20, v: 8.2 + rand() * 0.6, face: 0 }); // queueing
      else if (k % 3 === 1) spots.push({ u: (rand() < 0.5 ? -1 : 1) * (14 + rand() * Math.max(2, tf.half - 26)), v: 30.8, face: 0, sit: true });
      else spots.push({ u: (rand() - 0.5) * (tf.half * 2 - 20), v: 27 + rand() * 10, face: rand() * 6 });
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const Yv = new THREE.Vector3(0, 1, 0);
    this.people = spots.slice(0, n).map((sp, i) => {
      const x = this.tu(sp.u);
      const z = this.tv(sp.v);
      q.setFromAxisAngle(Yv, this.tf.rot0 + sp.face);
      m.compose(new THREE.Vector3(x, sp.sit ? 0.15 : 0, z), q, new THREE.Vector3(1, sp.sit ? 0.85 : 1, 1));
      bodies.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      bodies.setColorAt(i, new THREE.Color(sp.staff ? LEGO.blue : COLS[Math.floor(rand() * COLS.length)]));
      return { ...sp, x, z, i };
    });
    this.peopleMeshes = [bodies, heads];
    this._peopleM = m;
    this.innerPeople = new THREE.Group();
    this.innerPeople.add(bodies, heads);
  }


  /** Close the security barriers and the gate doors (a restart, or a new trip). */
  closeAll() {
    for (const b of this.barriers || []) b.c.dead = false;
    for (const g of this.gates || []) {
      g.door.dead = false;
      if (g.mesh) g.mesh.visible = true;
    }
  }

  openBarriers() {
    for (const b of this.barriers || []) b.c.dead = true;
  }

  openGate(g) {
    g.door.dead = true;
    if (g.mesh) g.mesh.visible = false;
  }

  /** Is a position inside the walk-in terminal (under its roof, in a hall or a gate's corridor)? */
  inside(p) {
    if (!this.rooms) return false;
    if (p.y > this.tf.y + 8) return false;
    const { u, v } = this.toTerm(p.x, p.z);
    const h = this.tf.half;
    if (u > -h && u < h && v > 0 && v < 42) return true;
    return this.gates.some((g) => Math.abs(u - g.u) < 1.6 && v >= 42 && v < 42 + 3.6 / this.tf.kv);
  }

  roomAt(p) {
    if (!this.rooms) return null;
    const { u, v } = this.toTerm(p.x, p.z);
    return this.rooms.find((r) => u > r.u0 - 1 && u < r.u1 + 1 && v > r.v0 - 1 && v < r.v1 + 1) || this.rooms[1];
  }

  clampCamera(cam, player) {
    const r = this.roomAt(player);
    if (!r) return;
    const t = this.toTerm(cam.x, cam.z);
    const u = Math.min(r.u1, Math.max(r.u0, t.u));
    const v = Math.min(r.v1, Math.max(r.v0, t.v));
    const w = this.termWorld(u, v);
    cam.x = w.x;
    cam.z = w.z;
    cam.y = Math.min(cam.y, this.tf.y + 8 - 0.6);
  }

  stationPos(st) {
    const p = this.termWorld(st.u, st.v);
    return { x: p.x, y: this.tf.y, z: p.z };
  }

  doorOutside() {
    const d = this.doors[0];
    const p = this.landside(d.u, 6);
    return { x: p.x, y: this.tf.y, z: p.z };
  }

  /** Where your own vehicle waits while you fly the jet: outside the walk-in's doors. */
  parkSpot() {
    const d = this.doors[this.doors.length - 1];
    const p = this.landside(d.u + 14, 22);
    return { ...p, yaw: Math.atan2(this.tf.vx, this.tf.vz) };
  }

  /** The map's "Airport" pin. */
  pinPos() {
    return this.tf ? { x: this.tf.x, z: this.tf.z } : { x: this.world.runway.x, z: this.world.runway.z };
  }

  // ------------------------------------------------------------- the walk-in's jet bridges (they move)
  _buildGateBridges() {
    this.bridges = [];
    const mat = this.mats.inner;
    const tunnelGeo = mergeGeometries([
      colour(new THREE.BoxGeometry(3, 2.8, 1).translate(0, 0, -0.5), 0xd8d4c8),
      colour(new THREE.BoxGeometry(3.08, 1, 1).translate(0, 0.4, -0.5), 0x4f7f9a),
    ]);
    const hoodGeo = mergeGeometries([
      colour(new THREE.BoxGeometry(3.6, 3.2, 1.2), LEGO.darkGray),
      colour(new THREE.BoxGeometry(0.5, 4.9, 0.5).translate(0, -2.45, 2), LEGO.darkGray),
      colour(new THREE.BoxGeometry(2.6, 0.8, 1).translate(0, -4.6, 2), LEGO.darkGray),
    ]);
    tunnelGeo.computeVertexNormals();
    hoodGeo.computeVertexNormals();
    const tf = this.tf;
    for (const g of this.gates || []) {
      // Rotunda just outside the gate's corridor; the tunnel reaches to the plane's left door.
      const r = this.termWorld(g.u, 42 + 4.5 / tf.kv);
      this.W.cyl(r.x, r.z, tf.y + 3.9, 2.6, 2.6, 3.4, 0xd8d4c8, 16);
      this.W.cyl(r.x, r.z, tf.y, 0.6, 0.6, 3.9, LEGO.darkGray, 8);
      const pivot = new THREE.Group();
      pivot.position.set(r.x, tf.y + 5.0, r.z);
      const tunnel = new THREE.Mesh(tunnelGeo, mat);
      const hood = new THREE.Mesh(hoodGeo, mat);
      tunnel.castShadow = hood.castShadow = true;
      pivot.add(tunnel, hood);
      this.group.add(pivot);
      const br = { st: g.st, rx: r.x, rz: r.z, pivot, tunnel, hood, out: 1, want: 1 };
      this._aimBridge(br, 1);
      this.bridges.push(br);
    }
  }

  /** Point a jet bridge at the plane's door (out = 1) or pulled back against the terminal (0). */
  _aimBridge(br, out) {
    const d = this.doorOf(br.st);
    const dx = d.x - br.rx;
    const dz = d.z - br.rz;
    const full = Math.hypot(dx, dz);
    const len = 4 + Math.max(0, full - 4) * out;
    br.pivot.rotation.y = Math.atan2(-dx, -dz);
    br.tunnel.scale.z = len;
    br.hood.position.z = -len;
    br.out = out;
  }

  // ------------------------------------------------------------- the airliner's taxi route
  /**
   * The shortest way along the real taxiways from (x, z) to the hold point by the runway's
   * start: a list of world points [[x, z], ...] ending at the hold point.
   */
  taxiRoute(x, z, yaw = null) {
    const net = this.data.net;
    const N = net.nodes;
    if (!N.length || this.data.hold == null) return [[x, z]];
    if (!this._adj) {
      this._adj = N.map(() => []);
      for (const [i, j, l] of net.edges) {
        this._adj[i].push([j, l]);
        this._adj[j].push([i, l]);
      }
    }
    // Start at the nearest node that's reachable in a straight line without crossing a building
    // or leaving the pavement for long (a taxiway on the far side of a concourse is no good).
    const clear = (nx, nz) => {
      const L = Math.hypot(nx - x, nz - z);
      let off = 0;
      for (let d = 0; d <= L; d += 8) {
        const px = x + ((nx - x) * d) / L;
        const pz = z + ((nz - z) * d) / L;
        if (this.plan.building(px, pz) || this.world.hitsObstacle({ x: px, y: this.h(px, pz) + 4, z: pz }, 8)) return false;
        if (!this.plan.paved(px, pz, 4) && (off += 8) > 40) return false;
      }
      return true;
    };
    if (!this._reach) {
      // The nodes joined to the hold point (little separate bits of taxiway are no use).
      this._reach = new Uint8Array(N.length);
      const stack = [this.data.hold];
      this._reach[this.data.hold] = 1;
      while (stack.length) for (const [j] of this._adj[stack.pop()]) if (!this._reach[j]) (this._reach[j] = 1), stack.push(j);
    }
    const order = N.map((p, i) => [Math.hypot(p[0] - x, p[1] - z), i]).filter(([, i]) => this._reach[i]).sort((p, q) => p[0] - q[0]);
    // Facing a way (after a pushback): a node ahead of the nose is much better than one behind.
    const fx = yaw === null ? 0 : -Math.sin(yaw);
    const fz = yaw === null ? 0 : -Math.cos(yaw);
    const cost = ([d, i]) => d + (yaw === null ? 0 : Math.max(0, -((N[i][0] - x) * fx + (N[i][1] - z) * fz)) * 4);
    let s = order[0]?.[1] ?? 0;
    let bc = Infinity;
    for (const c of order.slice(0, 80)) {
      const k = cost(c);
      if (k < bc && clear(N[c[1]][0], N[c[1]][1])) {
        bc = k;
        s = c[1];
      }
    }
    const goal = this.data.hold;
    // Search over directed edges (which way you arrive at a junction), so sharp turns cost
    // extra and U-turns are out: a jet can't turn tighter than about 23 m.
    if (!this._dir) {
      const from = [];
      const to = [];
      const len = [];
      const out = N.map(() => []);
      for (const [i, j, l] of net.edges) {
        for (const [a, b] of [[i, j], [j, i]]) {
          out[a].push(from.length);
          from.push(a);
          to.push(b);
          len.push(l);
        }
      }
      this._dir = { from, to, len, out };
    }
    const { from, to, len, out } = this._dir;
    const turnCost = (ea, eb) => {
      const ax = N[to[ea]][0] - N[from[ea]][0];
      const az = N[to[ea]][1] - N[from[ea]][1];
      const bx = N[to[eb]][0] - N[from[eb]][0];
      const bz = N[to[eb]][1] - N[from[eb]][1];
      const c = (ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1);
      const ang = Math.acos(Math.max(-1, Math.min(1, c)));
      if (ang > 2.4) return Infinity; // a U-turn
      return ang > 1.2 ? (ang - 1.2) * 400 : 0;
    };
    const dist = new Float64Array(from.length).fill(Infinity);
    const prev = new Int32Array(from.length).fill(-1);
    const heap = [];
    const fx0 = yaw === null ? 0 : -Math.sin(yaw);
    const fz0 = yaw === null ? 0 : -Math.cos(yaw);
    for (const e of out[s]) {
      const dx = N[to[e]][0] - N[s][0];
      const dz = N[to[e]][1] - N[s][1];
      const back = yaw === null ? 0 : Math.max(0, -(dx * fx0 + dz * fz0) / (Math.hypot(dx, dz) || 1)) * 600;
      dist[e] = len[e] + back;
      heap.push([dist[e], e]);
    }
    heap.sort((p, q) => p[0] - q[0]);
    const push = (e) => {
      heap.push(e);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    let end = -1;
    while (heap.length) {
      const [d, e] = pop();
      if (d > dist[e]) continue;
      if (to[e] === goal) {
        end = e;
        break;
      }
      for (const e2 of out[to[e]]) {
        const tc = turnCost(e, e2);
        if (!Number.isFinite(tc)) continue;
        const nd = d + len[e2] + tc;
        if (nd < dist[e2]) {
          dist[e2] = nd;
          prev[e2] = e;
          push([nd, e2]);
        }
      }
    }
    if (s === goal) return [[x, z], N[goal]];
    if (end < 0) return [[x, z], N[goal]];
    const path = [N[to[end]]];
    for (let e = end; e >= 0; e = prev[e]) path.push(N[from[e]]);
    path.reverse();
    // Thin out points closer than 4 m.
    const pts = [[x, z]];
    for (const p of path) {
      const q = pts[pts.length - 1];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 4) pts.push(p);
    }
    return pts;
  }

  /** The hold point by the runway's start. */
  get holdPoint() {
    const h = this.data.net.nodes[this.data.hold];
    return h ? { x: h[0], z: h[1] } : null;
  }

  // ------------------------------------------------------------- lights
  _buildLights() {
    const pos = [];
    const col = [];
    const add = (x, z, dy, c) => {
      pos.push(x, this.h(x, z) + dy, z);
      col.push(...c);
    };
    const W1 = [1, 1, 0.9];
    const along = (p, step, fn) => {
      let carry = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
        for (let d = carry; d < L; d += step) fn(p[i] + ((p[i + 2] - p[i]) * d) / L, p[i + 1] + ((p[i + 3] - p[i + 1]) * d) / L, (p[i + 2] - p[i]) / L, (p[i + 3] - p[i + 1]) / L);
        carry = (carry - L) % step;
        if (carry < 0) carry += step;
      }
    };
    const rws = this.data.runways.slice();
    if (!rws.some((r) => r.main)) {
      const rw = this.world.runway;
      rws.push({ p: [rw.x - rw.fx * rw.length / 2, rw.z - rw.fz * rw.length / 2, rw.x + rw.fx * rw.length / 2, rw.z + rw.fz * rw.length / 2], w: rw.width, main: true });
    }
    for (const r of rws) {
      along(r.p, 60, (x, z, dx, dz) => {
        for (const e of [-1, 1]) add(x - dz * e * (r.w / 2 + 1), z + dx * e * (r.w / 2 + 1), 0.5, W1);
      });
    }
    const budget = this.light ? 800 : 4000;
    let n = 0;
    for (const t of this.data.taxiways) {
      if (n > budget) break;
      along(t.p, 30, (x, z) => {
        add(x, z, 0.25, [0.2, 1, 0.4]);
        n++;
      });
    }
    for (const m of this.masts) {
      pos.push(m.x, m.top + 0.5, m.z);
      col.push(1, 0.95, 0.8);
    }
    this.lights = glowPoints(pos, col, 6);
    this.world.scene.add(this.lights);
    this.world.meshes.push(this.lights);
    // Soft cones of floodlight under the masts.
    const cone = new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.coneMat = cone;
    const cones = this.masts.slice(0, this.light ? 10 : 60).map((m) => new THREE.ConeGeometry(14, m.top - this.h(m.x, m.z), 16, 1, true).translate(m.x, (m.top + this.h(m.x, m.z)) / 2, m.z));
    if (cones.length) this.group.add(new THREE.Mesh(mergeGeometries(cones), cone));
  }

  // ------------------------------------------------------------- moving parts
  _animate(t) {
    const night = NIGHT.value;
    this.lights.visible = night > 0.05;
    this.lights.material.opacity = Math.min(1, night * 1.5);
    this.coneMat.opacity = night * 0.12;
    if (this.signMat) this.signMat.emissiveIntensity = 0.15 + night * 0.7;
    const f = this.focus;
    const dt = this._t === undefined ? 0 : Math.min(0.1, t - this._t);
    this._t = t;
    if (this.beacon) {
      const flash = (t * 0.8) % 1;
      this.beacon.material.color.setHex(flash < 0.5 ? 0x9cff9c : 0xffffff);
      this.beacon.visible = night > 0.05 ? flash % 0.5 < 0.12 : true;
    }
    if (this.sock) {
      this.sock.rotation.y = 0.6 + Math.sin(t * 0.7) * 0.25;
      this.sock.rotation.z = -0.15 + Math.sin(t * 1.9) * 0.05;
    }
    if (!this.tf) return;
    const local = f ? this.toTerm(f.x, f.z) : null;
    const near = local && Math.abs(local.u) < this.tf.half + 300 && local.v > -300 && local.v < 42 + 300;
    if (this.innerGroup) {
      this.innerGroup.visible = !!near;
      if (near && this.innerPeople.parent !== this.innerGroup) this.innerGroup.add(this.innerPeople);
    }
    if (!near) return;
    // Sliding doors: open while someone stands within 8 m.
    for (const { d, pair } of this.doorMeshes || []) {
      const close = f && Math.hypot(f.x - d.x, f.z - d.z) < 8;
      d.open += ((close ? 1 : 0) - d.open) * Math.min(1, dt * 4);
      for (const p of pair) p.m.position.x = p.x0 + p.e * d.open * 2.4;
    }
    for (const br of this.bridges || []) {
      if (Math.abs(br.want - br.out) > 0.001) this._aimBridge(br, br.out + Math.sign(br.want - br.out) * Math.min(Math.abs(br.want - br.out), dt * 0.25));
    }
  }
}

function polyArea(f) {
  let a = 0;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) a += (f[j] + f[i]) * (f[j + 1] - f[i + 1]);
  return Math.abs(a / 2);
}
