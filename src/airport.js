import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LEGO, legoMaterial, NIGHT } from './lego.js';
import { glowPoints } from './nightlights.js';

// Plan 10: the airport beside each city's runway. Everything is laid out in a
// frame tied to the runway, so one layout works in every city:
//   a: metres along the runway from its centre, + in the takeoff direction
//   s: metres out from the centreline, on the side the airport is on
//   side: +1 = right of the takeoff direction, -1 = left
// world (x, z) = rw + rw.f * a + (right of f) * s * side

/** Per city: the airport's size and which side of the runway it sits on (from the satellite photos). */
export const AIRPORTS = {
  denver: { tier: 'intl', side: -1 },
  tokyo: { tier: 'intl', side: 1 },
  singapore: { tier: 'intl', side: -1 },
  stlouis: { tier: 'intl', side: 1 },
  sanfrancisco: { tier: 'intl', side: -1 },
  hongkong: { tier: 'intl', side: -1 },
  fortcollins: { tier: 'regional', side: 1 },
  spartanburg: { tier: 'regional', side: 1 },
  carbondale: { tier: 'regional', side: 1 },
};

/** halfLen: half the apron/terminal stretch along the runway. stands: jet stands (board: with a jet you can board). */
export const TIERS = {
  intl: { halfLen: 230, termHalf: 105, stands: 5, board: 3, hangars: 3, pads: 3 },
  regional: { halfLen: 130, termHalf: 48, stands: 2, board: 2, hangars: 2, pads: 2 },
  field: { halfLen: 70, termHalf: 0, stands: 0, board: 0, hangars: 1, pads: 2 },
};

export const CAMPUS = { back: 200, ahead: 240, depth: 345, blend: 250 }; // the cleared, flattened site around the layout

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** World position of airport point (a, s). */
export function toWorld(site, a, s) {
  const rw = site.rw;
  return { x: rw.x + rw.fx * a - rw.fz * s * site.side, z: rw.z + rw.fz * a + rw.fx * s * site.side };
}

/** Airport coordinates { a, s } of world point (x, z). */
export function toLocal(site, x, z) {
  const rw = site.rw;
  const ox = x - rw.x;
  const oz = z - rw.z;
  return { a: ox * rw.fx + oz * rw.fz, s: (-ox * rw.fz + oz * rw.fx) * site.side };
}

/** Yaw (the game's convention: rotation about +Y, 0 = facing -Z) of a direction given in airport coordinates. */
export function yawOf(site, da, ds) {
  const rw = site.rw;
  const dx = rw.fx * da - rw.fz * ds * site.side;
  const dz = rw.fz * da + rw.fx * ds * site.side;
  return Math.atan2(-dx, -dz);
}

/**
 * Pick where the airport goes beside the runway: { tier, side, a0, halfLen, rect }.
 * rect is the campus in airport coordinates: { a0, a1, s0, s1 }.
 */
export function planAirport(world, city) {
  const rw = world.runway;
  const cfg = AIRPORTS[city] || {};
  const startA = -(rw.length / 2 - 70); // where planes line up
  let tier = cfg.tier || 'regional';
  const fits = (side, a0, t) => {
    const T = TIERS[t];
    const site = { rw, side };
    const rect = { a0: a0 - T.halfLen - CAMPUS.back, a1: a0 + T.halfLen + CAMPUS.ahead, s0: 0, s1: CAMPUS.depth };
    let wet = 0;
    let edge = 0;
    let n = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let a = rect.a0; a <= rect.a1; a += 40) {
      for (let s = 60; s <= rect.s1; s += 40) {
        const p = toWorld(site, a, s);
        n++;
        if (Math.abs(p.x) > world.halfX - 60 || Math.abs(p.z) > world.halfZ - 60) edge++;
        else if (world.isWater(p.x, p.z)) wet++;
        else {
          const y = world._rawHeight(p.x, p.z);
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
      }
    }
    // (A creek or two is fine: it goes into a culvert. Not the sea or a lake.)
    return { ok: !edge && wet < n * 0.15, wet, edge, slope: hi - lo, rect };
  };
  const tryAt = (a0, t) => {
    const sides = cfg.side ? [cfg.side, -cfg.side] : [1, -1];
    const all = sides.map((side) => ({ side, ...fits(side, a0, t) }));
    tried.push(...all.map((r) => ({ t, a0: Math.round(a0), side: r.side, wet: r.wet, edge: r.edge })));
    const res = all.filter((r) => r.ok);
    if (!cfg.side) res.sort((p, q) => p.wet - q.wet || p.slope - q.slope);
    return res[0] ? { side: res[0].side, rect: res[0].rect } : null;
  };
  const tried = [];
  const T0 = TIERS[tier];
  const a0s = [cfg.a0 ?? startA + 320 + Math.max(0, T0.halfLen - 130), 0, -startA - 320];
  let pick = null;
  let a0 = a0s[0];
  for (const t of [tier, 'field']) {
    for (const a of a0s) {
      pick = tryAt(a, t);
      if (pick) {
        a0 = a;
        tier = t;
        break;
      }
    }
    if (pick) break;
  }
  if (!pick) {
    tier = 'field';
    pick = { side: cfg.side || 1, rect: fits(cfg.side || 1, a0, 'field').rect };
  }
  return { tier, side: pick.side, a0, halfLen: TIERS[tier].halfLen, rect: pick.rect, rw, T: TIERS[tier], tried };
}

/** Flatten the campus to the runway's height, blending out (on the elevation grid h, like the runway). */
export function flattenCampus(world, site) {
  const { n, h } = world;
  const r = site.rect;
  const y = site.rw.y;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = -world.halfX + i * world.dx;
      const z = -world.halfZ + j * world.dz;
      const { a, s } = toLocal(site, x, z);
      const cell = Math.max(world.dx, world.dz) * 1.5; // (a grid cell more, so the ground between grid points is flat too)
      const d = Math.max(r.a0 - cell - a, a - r.a1 - cell, r.s0 - s, s - r.s1 - cell, 0);
      if (d >= CAMPUS.blend) continue;
      const t = smoothstep(0, CAMPUS.blend, d);
      h[j * n + i] = y * (1 - t) + h[j * n + i] * t;
    }
  }
}

/** Is world point (x, z) inside the campus (map buildings and trees there are cleared)? */
export function inCampus(site, x, z, pad = 0) {
  if (!site) return false;
  const { a, s } = toLocal(site, x, z);
  const r = site.rect;
  return a > r.a0 - pad && a < r.a1 + pad && s > r.s0 - pad && s < r.s1 + pad;
}



// ------------------------------------------------------------------ layout
/**
 * Where everything goes, in airport coordinates (a along the runway, s out from
 * its centreline). Shared by the buildings, the map, the props and the taxi route.
 */
export function layout(site) {
  const rw = site.rw;
  const T = site.T;
  const intl = site.tier === 'intl';
  const a0 = site.a0;
  const H = site.halfLen;
  const startA = -(rw.length / 2 - 70);
  const edge = rw.width / 2;
  const tw = intl ? 23 : 18; // taxiway width
  const L = {
    a0, H, startA, edge, tw, intl,
    taxiS: 95, laneS: 122, apron: [95 + tw / 2, 190], standS: 165, noseS: 182,
    term: { a: a0, half: T.termHalf, s0: 195, s1: 237, h: 8, roof: 10 },
    connA: startA, connB: a0 + H + 60,
    taxiA: [startA - tw / 2, site.rect.a1 - 30],
    tower: { a: a0 + H + 40, s: 215, h: intl ? 55 : 32 },
    stands: [], hangars: [], pads: [], tanks: [], fire: null, paved: [],
  };
  if (site.tier === 'field') {
    L.term = { a: a0, half: 10, s0: 200, s1: 214, h: 4, roof: 5 };
    L.tower.h = 16;
  }
  for (let k = 0; k < T.stands; k++) L.stands.push({ a: a0 + (k - (T.stands - 1) / 2) * 42, s: L.standS, n: k + 1, board: k < T.board });
  const hangar0 = a0 - H - 60;
  for (let k = 0; k < T.hangars; k++) L.hangars.push({ a: hangar0 - k * 44, s: 170, w: 36, d: 30, h: 12 });
  const hangarEnd = hangar0 - (T.hangars - 1) * 44 - 22;
  for (let k = 0; k < T.pads; k++) L.pads.push({ a: a0 + H + 90 + k * 40, s: 140 });
  if (site.tier !== 'field') {
    for (let k = 0; k < 3; k++) L.tanks.push({ a: hangar0 - 30 - k * 16, s: 232 });
    L.fire = { a: hangar0 + 6, s: 232, w: 22, d: 16, h: 7 };
  }
  // Tie-down spots for the small planes, in front of the hangars.
  L.tiedowns = [];
  for (let k = 0; k < 8; k++) L.tiedowns.push({ a: hangar0 + 20 - k * 22, s: 125 + (k % 2) * 0 });
  // Pavement: [a0, a1, s0, s1, kind]
  const P = L.paved;
  P.push([L.taxiA[0], L.taxiA[1], L.taxiS - tw / 2, L.taxiS + tw / 2, 'taxi']);
  for (const a of [L.connA, L.connB]) P.push([a - tw / 2, a + tw / 2, edge - 2, L.taxiS, 'taxi']);
  // Widened corners ("fillets") where a jet turns: it can't turn tighter than about 23 m.
  P.push([L.connA - tw / 2, L.connA + 34, L.taxiS - 36, L.taxiS + tw / 2, 'taxi']); // taxiway onto the connector
  P.push([L.connA - tw / 2, L.connA + 44, edge - 2, edge + 34, 'taxi']); // connector onto the runway
  P.push([L.connB - 34, L.connB + tw / 2, edge - 2, edge + 34, 'taxi']); // off the runway after landing
  P.push([L.connB - 34, L.connB + tw / 2, L.taxiS - 36, L.taxiS + tw / 2, 'taxi']);
  P.push([a0 - H, a0 + H, L.apron[0], L.apron[1], 'apron']);
  P.push([Math.min(hangarEnd, a0 - H), a0 - H, L.apron[0], L.apron[1] - 2, 'apron']); // in front of the hangars
  P.push([L.taxiS, L.taxiS, 0, 0, 'none']);
  const padEnd = a0 + H + 90 + (T.pads - 1) * 40 + 18;
  P.push([a0 + H, padEnd, L.apron[0], 160, 'apron']); // to the helipads
  const th = L.term.half;
  P.push([a0 - th - 40, a0 + th + 40, 241, 262, 'road']); // the road past the doors
  P.push([a0 - th - 40, a0 - th - 28, 190, 241, 'road']); // (round the ends of the terminal)
  P.push([a0 + th + 28, a0 + th + 40, 190, 241, 'road']);
  P.push([a0 - th - 28, a0 + th + 28, 237, 241, 'walk']); // the curb
  P.push([a0 - th, a0 + th, 265, 330, 'park']);
  P.push([a0 - 6, a0 + 6, 262, 265, 'road']);
  P.push([a0 - th - 40, a0 - th - 28, 262, site.rect.s1, 'road']); // out to the city's roads
  if (L.fire) P.push([L.fire.a - 14, L.fire.a + 14, 190, L.fire.s - L.fire.d / 2, 'apron']);
  L.paved = P.filter((p) => p[4] !== 'none');
  return L;
}

/** Is airport point (a, s) on pavement a plane can roll on (taxiways, aprons; not roads or the car park)? */
export function pavedAt(L, a, s) {
  for (const [a0, a1, s0, s1, k] of L.paved) {
    if ((k === 'taxi' || k === 'apron') && a >= a0 && a <= a1 && s >= s0 && s <= s1) return true;
  }
  return false;
}

const PAINT = { taxi: '#55575a', apron: '#8f9396', road: '#4d4f4b', walk: '#c9c4b5', park: '#5b5d5c' };

/** Draw the airport's pavement on the street map canvas (the minimap, and the Lego look's ground). */
export function drawAirportMap(g, site, toPx) {
  const L = layout(site);
  for (const [a0, a1, s0, s1, k] of L.paved) {
    g.fillStyle = PAINT[k];
    g.beginPath();
    [[a0, s0], [a1, s0], [a1, s1], [a0, s1]].forEach(([a, s], i) => {
      const p = toWorld(site, a, s);
      const [X, Y] = toPx(p.x, p.z);
      i ? g.lineTo(X, Y) : g.moveTo(X, Y);
    });
    g.closePath();
    g.fill();
  }
  // The terminal, tower and hangars as grey blocks.
  g.fillStyle = '#e8e6df';
  const blocks = [[L.term.a - L.term.half, L.term.a + L.term.half, L.term.s0, L.term.s1]];
  for (const h of L.hangars) blocks.push([h.a - h.w / 2, h.a + h.w / 2, h.s - h.d / 2, h.s + h.d / 2]);
  for (const [a0, a1, s0, s1] of blocks) {
    g.beginPath();
    [[a0, s0], [a1, s0], [a1, s1], [a0, s1]].forEach(([a, s], i) => {
      const p = toWorld(site, a, s);
      const [X, Y] = toPx(p.x, p.z);
      i ? g.lineTo(X, Y) : g.moveTo(X, Y);
    });
    g.closePath();
    g.fill();
  }
}

// ------------------------------------------------------------------ geometry helpers
function colour(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/**
 * Collects vertex-coloured parts in the airport's local frame (x = a * side, z = s,
 * y up from the runway's height), so a whole kind of material is one mesh.
 */
class Parts {
  constructor(side) {
    this.side = side;
    this.lists = { solid: [], glass: [], glow: [] };
  }

  /** A box la long (along the runway), ls deep, h tall, its bottom at y. */
  box(a, s, y, la, ls, h, hex, list = 'solid') {
    this.lists[list].push(colour(new THREE.BoxGeometry(la, h, ls).translate(a * this.side, y + h / 2, s), hex));
  }

  cyl(a, s, y, r0, r1, h, hex, seg = 16, list = 'solid') {
    this.lists[list].push(colour(new THREE.CylinderGeometry(r1, r0, h, seg).translate(a * this.side, y + h / 2, s), hex));
  }

  /** Any geometry, already built in local coordinates (x along a * side). */
  add(geo, hex, list = 'solid') {
    this.lists[list].push(colour(geo, hex));
  }

  /** A curved roof: an arch profile across s (s0..s1, from y0 rising rise), length la along a. */
  arch(a, s0, s1, y0, rise, la, thick, hex) {
    const sh = new THREE.Shape();
    const n = 12;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([s0 + (s1 - s0) * t, y0 + rise * Math.sin(Math.PI * t)]);
    }
    sh.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) sh.lineTo(x, y);
    for (const [x, y] of pts.reverse()) sh.lineTo(x, y + thick);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: la, bevelEnabled: false, curveSegments: 1 });
    g.rotateY(-Math.PI / 2); // profile x (s) -> local z; extrusion -> local -x
    g.translate(a * this.side + la / 2, 0, 0);
    this.add(g, hex);
  }

  mesh(list, mat) {
    if (!this.lists[list].length) return null;
    const geo = mergeGeometries(this.lists[list]);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = list === 'solid';
    m.receiveShadow = true;
    return m;
  }
}

const GLASS = 0x7fb6d1;
const WHITE = 0xf4f4f4;
const CONCRETE = 0xc9c6bd;

/**
 * The airport itself: built last in the World constructor, so its colliders get
 * numbers after every map building (rooms share those numbers).
 */
export class Airport {
  constructor(world) {
    this.world = world;
    this.site = world.airportSite;
    this.L = layout(this.site);
    this.light = !!world.light;
    this.group = new THREE.Group();
    this.colliders = [];
    this.moving = []; // fn(t, near)
    this.focus = null; // the player's position, set each frame by the game
    const rw = this.site.rw;
    const side = this.site.side;
    // Local frame: x along the runway (times side), z out toward the airport, y up from the runway.
    const sx = -rw.fz * side;
    const sz = rw.fx * side;
    this.group.position.set(rw.x, rw.y, rw.z);
    this.group.rotation.y = Math.atan2(sx, sz);
    this.group.updateMatrixWorld(true);
    world.scene.add(this.group);
    world.meshes.push(this.group);
    this.mats = {
      solid: legoMaterial({ vertexColors: true, studs: 2.4 }),
      glass: legoMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    };
    this._build();
    world.animate.push((t) => this._animate(t));
  }

  toWorld(a, s) {
    return toWorld(this.site, a, s);
  }

  toLocal(x, z) {
    return toLocal(this.site, x, z);
  }

  /** Yaw (facing, about +Y) for a direction given in airport coordinates. */
  yaw(da, ds) {
    return yawOf(this.site, da, ds);
  }

  /** Ground height at the airport (it's all flat, at the runway's height). */
  get y() {
    return this.site.rw.y;
  }

  /** Is world point (x, z) on the airport's pavement (taxiways, aprons)? */
  pavedAt(x, z) {
    const { a, s } = this.toLocal(x, z);
    return pavedAt(this.L, a, s);
  }

  /**
   * A solid box in airport coordinates: centre (a, s), half sizes ha (along the
   * runway) and hs, from base to top above the runway (bottom: open space under it).
   * It can't be knocked down and doesn't flash when it blocks the robot.
   */
  addBox(a, s, ha, hs, base, top, extra = {}) {
    const p = this.toWorld(a, s);
    const rw = this.site.rw;
    const c = { t: 'box', x: p.x, z: p.z, c: rw.fx, s: rw.fz, hw: ha, hd: hs, base: this.y + base, top: this.y + top, h: top - base, airport: true, quiet: true, ...extra };
    if (extra.bottom !== undefined) c.bottom = this.y + extra.bottom;
    const R = Math.hypot(ha, hs) + 1;
    const w = this.world;
    w._addCollider(c, p.x - R + w.halfX, p.z - R + w.halfZ, p.x + R + w.halfX, p.z + R + w.halfZ);
    this.colliders.push(c);
    return c;
  }

  addCyl(a, s, r, top) {
    const p = this.toWorld(a, s);
    const c = { t: 'cyl', x: p.x, z: p.z, r, base: this.y, top: this.y + top, h: top, airport: true, quiet: true };
    const w = this.world;
    w._addCollider(c, p.x - r + w.halfX, p.z - r + w.halfZ, p.x + r + w.halfX, p.z + r + w.halfZ);
    this.colliders.push(c);
    return c;
  }

  _build() {
    const L = this.L;
    const P = (this.parts = new Parts(this.site.side));
    this._buildGround();
    this._buildTerminal(P);
    this._buildTower(P);
    for (const h of L.hangars.slice(0, this.light ? 1 : L.hangars.length)) this._buildHangar(P, h);
    this._buildService(P);
    this._buildSigns(P);
    this._buildClutter(P);
    this._buildBridges();
    if (this.site.tier !== 'field') this._buildInterior();
    for (const k of ['solid', 'glass', 'glow']) {
      const m = P.mesh(k, this.mats[k]);
      if (m) this.group.add(m);
    }
    this._buildLights();
  }

  // ------------------------------------------------------------- pavement and paint
  _buildGround() {
    const L = this.L;
    const site = this.site;
    const side = site.side;
    const r = site.rect;
    const S0 = L.edge - 3;
    const S1 = r.s1;
    const xs = [r.a0 * side, r.a1 * side];
    const X0 = Math.min(...xs);
    const X1 = Math.max(...xs);
    const K = Math.min(this.light ? 2 : 4, 4096 / (X1 - X0)); // pixels per metre
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((X1 - X0) * K);
    cv.height = Math.ceil((S1 - S0) * K);
    const g = cv.getContext('2d');
    const X = (a) => (a * side - X0) * K;
    const Y = (s) => (s - S0) * K;
    const rect = (a0, a1, s0, s1) => {
      const x0 = X(a0);
      const x1 = X(a1);
      g.fillRect(Math.min(x0, x1), Y(s0), Math.abs(x1 - x0), (s1 - s0) * K);
    };
    const line = (pts, w, color, dash = null) => {
      g.strokeStyle = color;
      g.lineWidth = w * K;
      g.setLineDash(dash ? dash.map((d) => d * K) : []);
      g.beginPath();
      pts.forEach(([a, s], i) => (i ? g.lineTo(X(a), Y(s)) : g.moveTo(X(a), Y(s))));
      g.stroke();
      g.setLineDash([]);
    };
    for (const [a0, a1, s0, s1, k] of L.paved) {
      g.fillStyle = PAINT[k];
      rect(a0, a1, s0, s1);
    }
    // Car park bays.
    g.fillStyle = '#f4f4f4';
    const th = L.term.half;
    for (let a = L.a0 - th + 2; a < L.a0 + th - 2; a += 2.7) {
      if (Math.abs(a - L.a0) < 7) continue;
      for (const [s0, s1] of [[268, 274], [282, 288], [302, 308], [316, 322]]) rect(a, a + 0.15, s0, s1);
    }
    // Zebra crossings from the doors to the car park.
    for (const da of [-30, 30]) {
      if (Math.abs(da) > th) continue;
      for (let s = 242; s < 262; s += 1.6) rect(L.a0 + da - 3, L.a0 + da + 3, s, s + 0.8);
    }
    // Taxiway centrelines (yellow) and edge lines.
    const Y1 = '#f2cd37';
    const tw = L.tw;
    line([[L.taxiA[0] + tw / 2, L.taxiS], [L.taxiA[1], L.taxiS]], 0.4, Y1);
    for (const a of [L.connA, L.connB]) {
      line([[a, L.edge], [a, L.taxiS - tw / 2], [a + Math.sign(L.a0 - a) * tw / 2 * 0 , L.taxiS]], 0.4, Y1);
      // Hold-short bars: two solid, two dashed, 12 m from the runway edge.
      const hs = L.edge + 12;
      for (const [ds, dash] of [[0, null], [0.6, null], [1.5, [1, 1]], [2.1, [1, 1]]]) line([[a - tw / 2, hs + ds], [a + tw / 2, hs + ds]], 0.3, Y1, dash);
    }
    line([[L.a0 - L.H, L.laneS], [L.a0 + L.H, L.laneS]], 0.4, Y1);
    line([[L.a0 - L.H - 10, L.laneS], [L.a0 - L.H, L.laneS], [L.a0 - L.H, L.taxiS]], 0.4, Y1);
    line([[L.a0 + L.H, L.laneS], [L.a0 + L.H, L.taxiS]], 0.4, Y1);
    // Stands: lead-in line, T stop bar, number, and a red box in front of the jet bridge.
    g.font = `bold ${Math.round(4 * K)}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const st of L.stands) {
      line([[st.a, L.laneS], [st.a, L.noseS]], 0.35, Y1);
      line([[st.a - 3, L.noseS], [st.a + 3, L.noseS]], 0.6, Y1);
      g.strokeStyle = '#c91a09';
      g.lineWidth = 0.5 * K;
      g.strokeRect(Math.min(X(st.a + 4), X(st.a + 14)), Y(185), 10 * K, 8 * K);
      g.fillStyle = Y1;
      g.save();
      g.translate(X(st.a), Y(L.laneS + 8));
      g.rotate(Math.PI); // (reads the right way up for a pilot taxiing in)
      g.fillText(`${this.gateLetter}${st.n}`, 0, 0);
      g.restore();
    }
    // Helipads: a circle and an H.
    for (const p of L.pads) {
      g.strokeStyle = '#f4f4f4';
      g.lineWidth = 0.8 * K;
      g.beginPath();
      g.arc(X(p.a), Y(p.s), 9 * K, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#f4f4f4';
      g.font = `bold ${Math.round(11 * K)}px Arial, sans-serif`;
      g.fillText('H', X(p.a), Y(p.s) + 0.5 * K);
    }
    // Tie-down T marks for the small planes.
    for (const t of L.tiedowns) {
      line([[t.a - 2, t.s - 2], [t.a + 2, t.s - 2]], 0.3, '#f4f4f4');
      line([[t.a, t.s - 2], [t.a, t.s + 2]], 0.3, '#f4f4f4');
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(X1 - X0, S1 - S0).rotateX(-Math.PI / 2).translate((X0 + X1) / 2, 0.1, (S0 + S1) / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false }));
    m.receiveShadow = true;
    m.renderOrder = -1;
    this.group.add(m);
  }

  /** Gate letters: A at a regional airport, B at a big one (just for fun). */
  get side() {
    return this.site.side;
  }

  get gateLetter() {
    return this.L.intl ? 'B' : 'A';
  }

  // ------------------------------------------------------------- terminal (outside)
  _buildTerminal(P) {
    const T = this.L.term;
    const a = T.a;
    const h = T.half;
    if (this.site.tier === 'field') {
      // A small hut.
      P.box(a, (T.s0 + T.s1) / 2, 0, h * 2, T.s1 - T.s0, T.h, LEGO.tan);
      P.box(a, (T.s0 + T.s1) / 2, T.h, h * 2 + 1, T.s1 - T.s0 + 1, 0.6, LEGO.red);
      this.addBox(a, (T.s0 + T.s1) / 2, h, (T.s1 - T.s0) / 2, 0, T.h + 0.6);
      return;
    }
    const s0 = T.s0;
    const s1 = T.s1;
    const H = T.h;
    // Road-side wall with two doorways (Departures at -30, Arrivals at +30): 5 m wide, 3 m high.
    const doors = [-30, 30].filter((d) => Math.abs(d) < h - 4);
    this.doors = doors.map((d) => ({ a: a + d, s: s1 - 0.5, name: d < 0 ? 'Departures' : 'Arrivals', open: 0 }));
    let from = -h;
    for (const d of [...doors, h + 2.5]) {
      const to = d - 2.5;
      if (to > from) {
        P.box(a + (from + to) / 2, s1 - 0.5, 0, to - from, 1, H, LEGO.lightGray);
        this.addBox(a + (from + to) / 2, s1 - 0.5, (to - from) / 2, 0.5, 0, H);
      }
      from = d + 2.5;
    }
    for (const d of doors) {
      P.box(a + d, s1 - 0.5, 3, 5, 1, H - 3, LEGO.lightGray); // lintel
      this.addBox(a + d, s1 - 0.5, 2.5, 0.5, 3, H, { bottom: 3 });
      P.box(a + d, s1 + 0.2, 3, 5.6, 0.3, 0.5, LEGO.darkGray);
    }
    // End walls.
    for (const e of [-1, 1]) {
      P.box(a + e * (h - 0.5), (s0 + s1) / 2, 0, 1, s1 - s0, H, LEGO.lightGray);
      this.addBox(a + e * (h - 0.5), (s0 + s1) / 2, 0.5, (s1 - s0) / 2, 0, H);
    }
    // Airfield side: a glass wall on a low base, with mullions. (Gates are cut in Part C's inside.)
    P.box(a, s0 + 0.5, 0, h * 2, 1, 0.8, LEGO.darkGray);
    P.box(a, s0 + 0.5, 0.8, h * 2, 0.3, H - 0.8, GLASS, 'glass');
    for (let u = -h; u <= h; u += 6) P.box(a + u, s0 + 0.5, 0.8, 0.3, 0.5, H - 0.8, LEGO.white);
    P.box(a, s0 + 0.5, H - 0.6, h * 2, 0.6, 0.6, LEGO.white);
    // Road-side upper glass band over the wall.
    P.box(a, s1 + 0.05, 4, h * 2 - 2, 0.2, 3, GLASS, 'glass');
    // The roof: a white curved shell that overhangs both sides, on a slab (the collider: bottom 8, top 10).
    P.box(a, (s0 + s1) / 2, H, h * 2 + 2, s1 - s0 + 4, 0.5, 0xdedbd2);
    P.arch(a, s0 - 4, s1 + 4, H + 0.4, 2.2, h * 2 + 4, 0.5, WHITE);
    this.roof = this.addBox(a, (s0 + s1) / 2, h + 1, (s1 - s0) / 2 + 2, H, T.roof + 0.6, { bottom: H });
    // Curb canopy on posts along the road side.
    P.box(a, s1 + 5, 4.6, h * 2 - 4, 7, 0.35, WHITE);
    for (let u = -h + 4; u <= h - 4; u += 12) P.cyl(a + u, s1 + 8, 0, 0.2, 0.2, 4.6, LEGO.lightGray, 8);
    // Sliding doors (glass panels that open when someone is near).
    this.doorMeshes = [];
    for (const d of this.doors) {
      const pair = [];
      for (const e of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 0.15), new THREE.MeshLambertMaterial({ color: GLASS, transparent: true, opacity: 0.5 }));
        m.position.set((d.a + e * 1.25) * this.site.side, 1.5, d.s + 0.6);
        this.group.add(m);
        pair.push({ m, e, x0: m.position.x });
      }
      this.doorMeshes.push({ d, pair });
    }
    this._signs(P);
  }

  /** The airport's name on the roof edge, both sides, and the door signs. */
  _signs() {
    const T = this.L.term;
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
    const w = Math.min(T.half * 2 - 6, 70);
    const hgt = (w * 160) / 2048;
    for (const [s, rot] of [[T.s1 + 4.3, 0], [T.s0 - 4.3, Math.PI]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), mat);
      m.position.set(T.a * this.site.side, T.h + 2.2 + hgt / 2, s);
      m.rotation.y = rot;
      this.group.add(m);
    }
  }

  // ------------------------------------------------------------- terminal (inside)
  // Laid out in the terminal's own frame: u along the building from its middle,
  // v from the road-side wall (0) to the airfield-side wall (42). Floor at ground
  // level (the robot never climbs). Every inner wall goes up to the roof.
  tu(u) {
    return this.L.term.a + u;
  }

  tv(v) {
    return this.L.term.s1 - v;
  }

  /** Terminal coordinates { u, v } of world point (x, z). */
  toTerm(x, z) {
    const { a, s } = this.toLocal(x, z);
    return { u: a - this.L.term.a, v: this.L.term.s1 - s };
  }

  /** A solid box in terminal coordinates (centre u, v; half sizes hu, hv). */
  tBox(u, v, hu, hv, top, extra = {}) {
    const { base = 0, ...rest } = extra;
    return this.addBox(this.tu(u), this.tv(v), hu, hv, base, top, rest);
  }

  _buildInterior() {
    const T = this.L.term;
    const h = T.half;
    const H = T.h;
    const intl = this.L.intl;
    const I = (this.inner = new Parts(this.site.side));
    this.innerGroup = new THREE.Group();
    this.group.add(this.innerGroup);
    const ib = (u, v, y, lu, lv, hh, hex, list) => I.box(this.tu(u), this.tv(v), y, lu, lv, hh, hex, list);
    const icyl = (u, v, y, r0, r1, hh, hex, seg) => I.cyl(this.tu(u), this.tv(v), y, r0, r1, hh, hex, seg);
    const S = (this.stations = {});
    // Floor slab, then tiles: lighter in the halls, a blue carpet at the gates.
    I.box(T.a, (T.s0 + T.s1) / 2, 0, h * 2, T.s1 - T.s0, 0.12, 0xd8d4c8);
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
      I.add(new THREE.SphereGeometry(0.9, 8, 6).translate(this.tu(u) * this.side, 1.5, this.tv(25)), LEGO.green);
      this.tBox(u, 25, 0.6, 0.6, 1.4);
    }
    // ---- gates on the airfield wall, in line with each stand's jet bridge
    const s0 = T.s0;
    this.gates = this.L.stands.map((st) => {
      const u = st.a + 9 - T.a; // the jet bridge's rotunda
      return { st, u, n: st.n, name: `${this.gateLetter}${st.n}` };
    });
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
    I.box(T.a, (T.s0 + T.s1) / 2, H - 0.12, h * 2 - 1, T.s1 - T.s0 - 1, 0.05, 0xe9e6dd, 'glow');
    for (let v = 4; v < 42; v += 6) ib(0, v, H - 0.2, h * 2 - 6, 0.5, 0.06, 0xfffbe8, 'glow');
    const solid = I.mesh('solid', (this.mats.inner ||= legoMaterial({ vertexColors: true })));
    if (solid) this.innerGroup.add(solid);
    const glow = I.mesh('glow', this.mats.glow);
    if (glow) this.innerGroup.add(glow);
    // The gate doors as their own meshes, so they can open.
    for (const g of this.gates) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.9, 0.3), new THREE.MeshLambertMaterial({ color: 0x5d6d7e }));
      m.position.set(this.tu(g.u) * this.side, 1.45, this.tv(41.5) - 0.6);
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
    const side = this.side;
    const plane = (u, v, y, w, hgt, m, rot = 0) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), m);
      p.position.set(this.tu(u) * side, y, this.tv(v));
      p.rotation.y = rot;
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
    const T = this.L.term;
    const n = this.light ? 8 : this.L.intl ? 40 : 20;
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
      else if (k % 3 === 1) spots.push({ u: (rand() < 0.5 ? -1 : 1) * (14 + rand() * (T.half - 26)), v: 30.8, face: 0, sit: true });
      else spots.push({ u: (rand() - 0.5) * (T.half * 2 - 20), v: 27 + rand() * 10, face: rand() * 6 });
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const Yv = new THREE.Vector3(0, 1, 0);
    this.people = spots.slice(0, n).map((sp, i) => {
      const x = this.tu(sp.u) * this.side;
      const z = this.tv(sp.v);
      q.setFromAxisAngle(Yv, this.site.side > 0 ? sp.face : -sp.face);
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

  /** Is a position inside the terminal (under its roof, in the hall, the airside or a gate's corridor)? */
  inside(p) {
    if (!this.rooms) return false;
    if (p.y > this.y + this.L.term.h) return false;
    const { u, v } = this.toTerm(p.x, p.z);
    const h = this.L.term.half;
    if (u > -h && u < h && v > 0 && v < 42) return true;
    return this.gates.some((g) => Math.abs(u - g.u) < 1.6 && v >= 42 && v < 45.6);
  }

  /** The room a position is in (for keeping the camera inside), or null. */
  roomAt(p) {
    if (!this.rooms) return null;
    const { u, v } = this.toTerm(p.x, p.z);
    return this.rooms.find((r) => u > r.u0 - 1 && u < r.u1 + 1 && v > r.v0 - 1 && v < r.v1 + 1) || this.rooms[1];
  }

  /** Clamp a camera position into the room the player is in, and under the ceiling. */
  clampCamera(cam, player) {
    const r = this.roomAt(player);
    if (!r) return;
    const t = this.toTerm(cam.x, cam.z);
    const u = Math.min(r.u1, Math.max(r.u0, t.u));
    const v = Math.min(r.v1, Math.max(r.v0, t.v));
    const w = this.toWorld(this.tu(u), this.tv(v));
    cam.x = w.x;
    cam.z = w.z;
    cam.y = Math.min(cam.y, this.y + this.L.term.h - 0.6);
  }

  /** World position (and floor height) of a station { u, v }. */
  stationPos(st) {
    const p = this.toWorld(this.tu(st.u), this.tv(st.v));
    return { x: p.x, y: this.y, z: p.z };
  }

  /** The nearest door (Departures first), outside on the curb: for a friend teleporting in. */
  doorOutside() {
    const d = this.doors[0];
    const p = this.toWorld(d.a, d.s + 6);
    return { x: p.x, y: this.y, z: p.z };
  }

  // ------------------------------------------------------------- tower
  _buildTower(P) {
    const t = this.L.tower;
    const H = t.h;
    P.cyl(t.a, t.s, 0, 4.2, 2.6, H - 6, 0xe8e4da, 16);
    P.cyl(t.a, t.s, H - 6, 3.2, 5.2, 1.2, 0xd8d4c8, 16);
    P.cyl(t.a, t.s, H - 4.8, 5, 5, 0.3, LEGO.darkGray, 20); // walkway
    P.cyl(t.a, t.s, H - 4.5, 4.6, 4.9, 3.6, GLASS, 20, 'glass');
    P.cyl(t.a, t.s, H - 0.9, 5.4, 5.4, 0.6, LEGO.white, 20);
    P.cyl(t.a, t.s, H - 0.3, 3, 1.5, 0.8, LEGO.lightGray, 12);
    for (const [da, ds, hh] of [[1.2, 0.5, 6], [-1, -0.8, 4]]) P.cyl(t.a + da, t.s + ds, H + 0.5, 0.08, 0.08, hh, LEGO.darkGray, 6);
    P.box(t.a, t.s + 5.2, 0, 8, 6, 4, 0xd8d4c8); // the base building
    this.addCyl(t.a, t.s, 5.5, H + 0.5);
    this.addBox(t.a, t.s + 5.2, 4, 3, 0, 4);
    // Rotating beacon on top: green and white flashes.
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 10), new THREE.MeshBasicMaterial({ color: 0x9cff9c }));
    b.position.set(t.a * this.site.side, H + 1, t.s);
    this.group.add(b);
    this.beacon = b;
  }

  // ------------------------------------------------------------- hangars
  _buildHangar(P, hg) {
    const { a, s, w, d, h } = hg;
    const s0 = s - d / 2; // door side, toward the runway
    const s1 = s + d / 2;
    const C = 0xb9bfc4;
    P.box(a, s1 - 0.5, 0, w, 1, h - 3, C);
    for (const e of [-1, 1]) P.box(a + e * (w / 2 - 0.5), s, 0, 1, d, h - 3, C);
    // Arched roof across the hangar (the arch runs along s... built as an arch along a, turned).
    const sh = new THREE.Shape();
    const n = 12;
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push([-w / 2 + (w * i) / n, h - 3 + 3.5 * Math.sin((Math.PI * i) / n)]);
    sh.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) sh.lineTo(x, y);
    for (const [x, y] of pts.reverse()) sh.lineTo(x, y + 0.4);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: d + 1, bevelEnabled: false, curveSegments: 1 });
    g.translate(a * this.site.side, 0, s0 - 0.5);
    P.add(g, LEGO.darkGray);
    // Big doors, half open (a panel each side), a stripe over the opening.
    for (const e of [-1, 1]) P.box(a + e * (w / 4 + 4.5), s0 + 0.5, 0, w / 2 - 9, 0.6, h - 3, LEGO.lightBlue);
    P.box(a, s0 + 0.5, h - 4, w, 0.7, 1, LEGO.yellow);
    // Inside: a workbench and a tool chest.
    P.box(a - w / 2 + 4, s1 - 2, 0, 5, 1.2, 1, LEGO.reddishBrown);
    P.box(a + w / 2 - 3, s1 - 2, 0, 1.6, 0.9, 1.6, LEGO.red);
    this.addBox(a, s1 - 0.5, w / 2, 0.5, 0, h + 0.5);
    for (const e of [-1, 1]) {
      this.addBox(a + e * (w / 2 - 0.5), s, 0.5, d / 2, 0, h + 0.5);
      this.addBox(a + e * (w / 4 + 4.5), s0 + 0.5, w / 4 - 4.5, 0.3, 0, h - 3);
    }
    this.addBox(a, s, w / 2, d / 2, h - 3, h + 0.5, { bottom: h - 3 }); // the roof
  }

  // ------------------------------------------------------------- fuel farm, fire station
  _buildService(P) {
    const L = this.L;
    for (const t of L.tanks) {
      P.cyl(t.a, t.s, 0, 6, 6, 8, LEGO.white, 18);
      P.cyl(t.a, t.s, 8, 6, 5, 0.6, LEGO.lightGray, 18);
      this.addCyl(t.a, t.s, 6, 8.6);
    }
    if (L.fire) {
      const f = L.fire;
      P.box(f.a, f.s, 0, f.w, f.d, f.h, 0xe8e4da);
      P.box(f.a, f.s, f.h, f.w + 0.6, f.d + 0.6, 0.5, LEGO.red);
      for (const e of [-1, 1]) P.box(f.a + e * 5, f.s - f.d / 2 - 0.05, 0, 7, 0.2, 5, LEGO.red);
      this.addBox(f.a, f.s, f.w / 2, f.d / 2, 0, f.h + 0.5);
    }
  }

  // ------------------------------------------------------------- signs and small things
  _buildSigns(P) {
    const L = this.L;
    const side = this.site.side;
    const rw = this.site.rw;
    // Windsock: a pole and an orange-and-white sock that swings in the breeze.
    const ws = { a: L.startA + 260, s: L.edge + 55 };
    P.cyl(ws.a, ws.s, 0, 0.15, 0.12, 7, LEGO.white, 8);
    const sock = new THREE.Group();
    sock.position.set(ws.a * side, 6.8, ws.s);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 3.4, 10, 1, true).rotateZ(Math.PI / 2).translate(1.7, 0, 0),
      new THREE.MeshLambertMaterial({ color: LEGO.orange, side: THREE.DoubleSide }));
    sock.add(cone);
    this.group.add(sock);
    this.sock = sock;
    // Taxiway letter signs (yellow on black) at the connectors, and runway distance boards.
    const signTex = (txt, fg, bg) => {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 64;
      const g = cv.getContext('2d');
      g.fillStyle = bg;
      g.fillRect(0, 0, 128, 64);
      g.fillStyle = fg;
      g.font = 'bold 48px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, 64, 35);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshLambertMaterial({ map: t });
    };
    const board = (a, s, mat, rot) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 0.3), [mat, mat, mat, mat, mat, mat]);
      m.position.set(a * side, 1.1, s);
      m.rotation.y = rot;
      this.group.add(m);
    };
    if (!this.light) {
      board(L.connA + L.tw / 2 + 3, L.edge + 16, signTex('A', '#f2cd37', '#111'), 0);
      board(L.connB + L.tw / 2 + 3, L.edge + 16, signTex('B', '#f2cd37', '#111'), 0);
      // Distance remaining boards (in thousands of feet) every 1000 ft along the far edge.
      const ft = Math.floor((rw.length * 3.281) / 1000);
      for (let k = 1; k < ft; k++) {
        const a = rw.length / 2 - (k * 1000) / 3.281;
        board(a, -(L.edge + 18), signTex(String(k), '#fff', '#111'), Math.PI / 2);
      }
    }
    // Radar dish on a mast that turns.
    const rd = { a: L.tower.a + 50, s: 250 };
    P.cyl(rd.a, rd.s, 0, 0.6, 0.4, 12, LEGO.lightGray, 8);
    const dish = new THREE.Group();
    dish.position.set(rd.a * side, 12.4, rd.s);
    const dm = new THREE.Mesh(new THREE.BoxGeometry(7, 2, 0.4), new THREE.MeshLambertMaterial({ color: 0xe8e8e8 }));
    dm.rotation.x = -0.3;
    dish.add(dm);
    this.group.add(dish);
    this.dish = dish;
    // Approach light bars beyond the runway's start.
    if (!this.light) {
      for (let k = 1; k <= 10; k++) {
        const a = -rw.length / 2 - k * 30;
        P.box(a, 0, 0, 0.4, 8, 0.6, LEGO.darkGray);
        P.cyl(a, 0, 0, 0.12, 0.12, 0.6 + k * 0.1, LEGO.darkGray, 6);
      }
    }
    // Bus shelter and flagpoles by the road.
    const T = L.term;
    if (this.site.tier !== 'field') {
      P.box(T.a + T.half + 14, 255, 0, 6, 2, 0.2, LEGO.darkGray);
      P.box(T.a + T.half + 14, 255.9, 0, 6, 0.15, 2.6, GLASS, 'glass');
      P.box(T.a + T.half + 14, 255, 2.6, 6.4, 2.4, 0.2, LEGO.red);
      for (let k = 0; k < 3; k++) {
        P.cyl(T.a - 12 + k * 4, 263.5, 0, 0.1, 0.08, 10, LEGO.white, 6);
        P.box(T.a - 12 + k * 4 + 1.3, 263.5, 8.2, 2.4, 0.05, 1.5, [LEGO.red, LEGO.blue, LEGO.yellow][k]);
      }
    }
  }

  // ------------------------------------------------------------- clutter on the apron
  _buildClutter(P) {
    const L = this.L;
    const few = this.light;
    for (const st of L.stands) {
      // Cones at the wingtips' corners, chocks, a ground power unit.
      for (const da of [-16, 16]) {
        P.cyl(st.a + da, L.noseS - 6, 0, 0.35, 0.05, 0.9, LEGO.orange, 8);
        P.cyl(st.a + da, L.noseS - 6, 0.25, 0.3, 0.25, 0.12, LEGO.white, 8);
      }
      if (few) continue;
      P.box(st.a + 7, L.noseS + 1, 0, 2.2, 1.6, 1.3, LEGO.yellow); // ground power unit
      // A train of three baggage carts beside the stand.
      for (let k = 0; k < 3; k++) {
        const s = 140 + k * 3.6;
        P.box(st.a - 12, s, 0.5, 1.8, 3, 0.15, LEGO.darkGray);
        P.box(st.a - 12, s, 0.65, 1.7, 2.8, 1.2, [LEGO.red, LEGO.blue, LEGO.green][k]);
        P.box(st.a - 12, s, 1.85, 1.9, 3.1, 0.12, LEGO.lightGray);
        for (const [x, z] of [[-0.8, -1.1], [0.8, -1.1], [-0.8, 1.1], [0.8, 1.1]]) P.cyl(st.a - 12 + x, s + z, 0, 0.3, 0.3, 0.25, LEGO.black, 8);
      }
    }
    // Luggage trolleys by the doors.
    for (const d of this.doors || []) {
      for (let k = 0; k < (few ? 2 : 5); k++) P.box(d.a + 4 + k * 0.7, d.s + 3, 0, 0.6, 1.4, 0.9, LEGO.lightGray);
    }
  }

  // ------------------------------------------------------------- jet bridges
  _buildBridges() {
    const L = this.L;
    const side = this.site.side;
    this.bridges = [];
    if (this.site.tier === 'field') return;
    const mat = legoMaterial({ vertexColors: true });
    const P = this.parts;
    // One mesh for the tunnel (unit length along -z, stretched), one for the hood with its wheeled leg.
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
    for (const st of L.stands) {
      // Rotunda on the terminal wall, beside the stand; the tunnel reaches to the plane's left door.
      const ra = st.a + 9;
      const rs = L.term.s0 - 3;
      P.cyl(ra, rs, 3.9, 2.6, 2.6, 3.4, 0xd8d4c8, 16);
      P.cyl(ra, rs, 0, 0.6, 0.6, 3.9, LEGO.darkGray, 8);
      const pivot = new THREE.Group();
      pivot.position.set(ra * side, 5.0, rs);
      const tunnel = new THREE.Mesh(tunnelGeo, mat);
      const hood = new THREE.Mesh(hoodGeo, mat);
      tunnel.castShadow = hood.castShadow = true;
      pivot.add(tunnel, hood);
      this.group.add(pivot);
      const br = { st, ra, rs, pivot, tunnel, hood, out: 1, want: 1 };
      this._aimBridge(br, 1);
      this.bridges.push(br);
    }
  }

  /** Point a jet bridge at the plane door (out = 1) or pulled back against the terminal (0). */
  _aimBridge(br, out) {
    const side = this.site.side;
    const doorX = (br.st.a * side) + 2.3 * side; // the plane faces the terminal; its left door
    const doorZ = this.L.noseS - 5.5;
    const dx = doorX - br.ra * side;
    const dz = doorZ - br.rs;
    const full = Math.hypot(dx, dz);
    const len = 4 + (full - 4) * out;
    br.pivot.rotation.y = Math.atan2(-dx, -dz);
    br.tunnel.scale.z = len;
    br.hood.position.z = -len;
    br.out = out;
  }

  // ------------------------------------------------------------- lights
  _buildLights() {
    const L = this.L;
    const rw = this.site.rw;
    const side = this.site.side;
    const pos = [];
    const col = [];
    const add = (a, s, y, c) => {
      pos.push(a * side, y, s);
      col.push(...c);
    };
    const W = [1, 1, 0.9];
    const half = rw.length / 2;
    for (let a = -half; a <= half; a += 60) for (const s of [-L.edge - 1, L.edge + 1]) add(a, s, 0.5, W);
    for (let s = -L.edge; s <= L.edge; s += 4) {
      add(-half - 2, s, 0.4, [0.2, 1, 0.3]);
      add(half + 2, s, 0.4, [1, 0.15, 0.1]);
    }
    for (let k = 0; k < 4; k++) add(-half + 300, -(L.edge + 15 + k * 9), 0.8, k < 2 ? [1, 1, 1] : [1, 0.1, 0.1]); // PAPI
    const step = this.light ? 60 : 30;
    for (let a = L.taxiA[0] + L.tw; a < L.taxiA[1]; a += step) {
      add(a, L.taxiS - L.tw / 2 - 0.5, 0.4, [0.2, 0.4, 1]);
      add(a, L.taxiS + L.tw / 2 + 0.5, 0.4, [0.2, 0.4, 1]);
      add(a + step / 2, L.taxiS, 0.2, [0.2, 1, 0.4]);
    }
    if (!this.light) for (let k = 1; k <= 10; k++) for (let s = -4; s <= 4; s += 2) add(-half - k * 30, s, 0.8 + k * 0.1, W);
    // Floodlight masts on the apron.
    const masts = [];
    for (let a = L.a0 - L.H; a <= L.a0 + L.H; a += 80) masts.push(a);
    for (const a of masts) add(a, 196, 20, [1, 0.95, 0.8]);
    this.lights = glowPoints(pos, col, 6);
    this.lights.position.copy(this.group.position);
    this.lights.rotation.copy(this.group.rotation);
    this.world.scene.add(this.lights);
    this.world.meshes.push(this.lights);
    // Mast poles (one small merged mesh).
    const poles = masts.map((a) => colour(new THREE.CylinderGeometry(0.25, 0.35, 20, 6).translate(a * side, 10, 197), LEGO.lightGray));
    const pm = new THREE.Mesh(mergeGeometries(poles), legoMaterial({ vertexColors: true }));
    this.group.add(pm);
    // Soft cones of floodlight under the masts (sprites, not real lights).
    const cone = new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.coneMat = cone;
    const cones = masts.map((a) => new THREE.ConeGeometry(14, 19, 16, 1, true).translate(a * side, 9.5, 190));
    this.group.add(new THREE.Mesh(mergeGeometries(cones), cone));
  }

  // ------------------------------------------------------------- moving parts
  _animate(t) {
    const night = NIGHT.value;
    this.lights.visible = night > 0.05;
    this.lights.material.opacity = Math.min(1, night * 1.5);
    this.coneMat.opacity = night * 0.12;
    if (this.signMat) this.signMat.emissiveIntensity = 0.15 + night * 0.7;
    const f = this.focus;
    const local = f ? this.toLocal(f.x, f.z) : null;
    if (local && (local.a < this.site.rect.a0 - 600 || local.a > this.site.rect.a1 + 600 || local.s > this.site.rect.s1 + 600 || local.s < -600)) return;
    if (this.innerGroup) {
      const T = this.L.term;
      const near = local && Math.abs(local.a - T.a) < T.half + 300 && local.s > T.s0 - 300 && local.s < T.s1 + 300;
      this.innerGroup.visible = !!near;
      if (near && this.innerPeople.parent !== this.innerGroup) this.innerGroup.add(this.innerPeople);
    }
    const dt = this._t === undefined ? 0 : Math.min(0.1, t - this._t);
    this._t = t;
    this.sock.rotation.y = 0.6 + Math.sin(t * 0.7) * 0.25;
    this.sock.rotation.z = -0.15 + Math.sin(t * 1.9) * 0.05;
    this.dish.rotation.y = t * 1.2;
    const flash = (t * 0.8) % 1;
    this.beacon.material.color.setHex(flash < 0.5 ? 0x9cff9c : 0xffffff);
    this.beacon.visible = night > 0.05 ? flash % 0.5 < 0.12 : true;
    // Sliding doors: open while someone stands within 8 m.
    for (const { d, pair } of this.doorMeshes || []) {
      const near = local && Math.hypot(local.a - d.a, local.s - d.s) < 8;
      d.open += ((near ? 1 : 0) - d.open) * Math.min(1, dt * 4);
      for (const p of pair) p.m.position.x = p.x0 + p.e * this.site.side * d.open * 2.4;
    }
    // Jet bridges ease toward where they're wanted (pulled back for a pushback).
    for (const br of this.bridges) {
      if (Math.abs(br.want - br.out) > 0.001) this._aimBridge(br, br.out + Math.sign(br.want - br.out) * Math.min(Math.abs(br.want - br.out), dt * 0.25));
    }
  }
}
