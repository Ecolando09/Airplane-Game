import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LEGO, legoMaterial, isLego } from './lego.js';
import { buildLandmark } from './landmarks.js';
import { Bridges } from './bridges.js';
import { AirportPlan, drawAirportMap, Airport } from './airport.js';

const CHUNK = 1600; // meters per culling chunk
const GRID = 200; // meters per collision cell
const RUBBLE = 2.2; // height of the slab a knocked-down building leaves, above its base

const canvasTex = (w, h, draw) => {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];

// Deterministic random so the city looks the same every load.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  /**
   * @param {object} opts.satImage  satellite photo of the map area (realistic look)
   */
  constructor(scene, data, { satImage = null, light = false, city = '' } = {}) {
    this.city = city;
    this.light = light; // PSG1 / Low graphics: simpler extras (bridges)
    this.scene = scene;
    this.data = data;
    this.satImage = satImage;
    this.meshes = []; // everything a Google 3D-tiles world replaces
    this.farParts = []; // building and tree chunks, hidden when wholly past the fog (cullFar)
    [this.sizeX, this.sizeZ] = data.size;
    this.halfX = this.sizeX / 2;
    this.halfZ = this.sizeZ / 2;
    this.rand = rng(42);
    this.colliders = new Map();
    this.byId = [];
    this.animate = []; // per-frame updates for moving landmarks: fn(time)
    this._collapses = []; // buildings on their way down

    this._setupElevation();
    this._buildWaterMask();
    this._planAirport();
    this.mapCanvas = this._drawMap();
    this._buildTerrain();
    this._buildRunway();
    this._buildBuildings();
    this._buildTrees();
    this._buildCustom();
    // Roads over water become bridges cars can drive across.
    this.bridges = new Bridges(this);
    this.bridges.build(this.scene, this.meshes);
    this._buildHelipad();
    this._buildToilets();
    this._buildClouds();
    this.landmarks = data.landmarks.map((l) => ({ ...l, y: this.heightAt(l.x, l.z) }));
    this.locators = this._buildLocators(data.locators || []);
    // The airport last, so its colliders are numbered after everything above (rooms share the numbers).
    this.airport = this.airportPlan ? new Airport(this, this.data.airportReal, this.airportPlan) : null;
  }

  // ---------------------------------------------------------------- airport site
  /**
   * Plan 10: pick a site for the airport beside the runway and flatten it. Map
   * buildings and trees on it are left out (see inAirport), but still take their
   * numbers, so a room's knocked-down buildings line up across game versions.
   */
  _planAirport() {
    this._hOld = Float32Array.from(this.h); // the ground before the airport was flattened (for placing props as before)
    this._cleared = new Map(); // the left-out buildings and trees, by grid cell (for placing props as before)
    const d = this.data.airportReal;
    this.airportPlan = d ? new AirportPlan(d) : null;
    if (!d) return;
    // The walk-in terminal's floor: the ground flattened under it and around its doors.
    const w = d.walkin;
    if (w) {
      let sum = 0;
      let k = 0;
      for (let u = -w.len / 2; u <= w.len / 2; u += 10) {
        for (let v = -w.depth / 2; v <= w.depth / 2; v += 10) {
          sum += this._rawHeight(w.x + w.ux * u + w.vx * v, w.z + w.uz * u + w.vz * v);
          k++;
        }
      }
      const y = sum / k;
      const { n } = this;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const x = -this.halfX + i * this.dx - w.x;
          const z = -this.halfZ + j * this.dz - w.z;
          const u = Math.abs(x * w.ux + z * w.uz) - w.len / 2 - 10 - this.dx;
          const v = Math.abs(x * w.vx + z * w.vz) - w.depth / 2 - 30 - this.dz;
          const t = smoothstep(0, 150, Math.max(u, v, 0));
          if (t < 1) this.h[j * n + i] = y * (1 - t) + this.h[j * n + i] * t;
        }
      }
    }
    // The airport is dry land (aprons on fill in the sea, a creek in a culvert).
    for (const r of d.boundary) {
      let minx = Infinity;
      let maxx = -Infinity;
      let minz = Infinity;
      let maxz = -Infinity;
      for (let i = 0; i < r.length; i += 2) {
        minx = Math.min(minx, r[i]);
        maxx = Math.max(maxx, r[i]);
        minz = Math.min(minz, r[i + 1]);
        maxz = Math.max(maxz, r[i + 1]);
      }
      const plan = this.airportPlan;
      this._dry((minx + maxx) / 2, (minz + maxz) / 2, Math.hypot(maxx - minx, maxz - minz) / 2, (x, z) => plan.paved(x, z, 25) || plan.building(x, z));
    }
  }

  /** Inside one of the airport's buildings (map buildings and trees there are left out)? */
  inAirport(x, z) {
    return !!this.airportPlan?.building(x, z);
  }

  /** A map building's outline: left out when its middle or most of its corners are in an airport building or on its pavement. */
  _airportClearsPoly(p, minx, minz, maxx, maxz) {
    if (!this.airportPlan) return false;
    if (this._airportClears((minx + maxx) / 2, (minz + maxz) / 2)) return true;
    let n = 0;
    let k = 0;
    for (let i = 0; i < p.length; i += 2, k++) if (this._airportClears(p[i], p[i + 1])) n++;
    return n * 2 > k;
  }

  /** Is a map building or tree at (x, z) left out for the airport (in an airport building, or on its pavement)? */
  _airportClears(x, z, pad = 0) {
    const p = this.airportPlan;
    return !!p && (p.building(x, z) || p.paved(x, z, pad));
  }

  /** A map building or tree left out because it stood on the airport's site: it keeps its number. */
  _clearCollider(c, minx, minz, maxx, maxz) {
    c.id = this.byId.length;
    this.byId.push({ id: c.id, dead: true, gone: true });
    c.legacy = true;
    for (let gx = Math.floor(minx / GRID); gx <= Math.floor(maxx / GRID); gx++) {
      for (let gz = Math.floor(minz / GRID); gz <= Math.floor(maxz / GRID); gz++) {
        const k = gx * 100000 + gz;
        let list = this._cleared.get(k);
        if (!list) this._cleared.set(k, (list = []));
        list.push(c);
      }
    }
  }

  /**
   * While on, the world looks as it did before the airport (old ground heights, the
   * left-out buildings and trees, no airport colliders): Props places the map's
   * objects exactly where older versions of the game do, so their shared ids match.
   */
  legacy(on) {
    if (on === !!this._legacyOn) return;
    this._legacyOn = on;
    [this.h, this._hOld] = [this._hOld, this.h];
  }

  // ------------------------------------------------------------ water & pins
  _buildWaterMask() {
    const S = (this.waterRes = 2048);
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const sx = S / this.sizeX;
    const sz = S / this.sizeZ;
    const path = (p) => {
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        const X = (p[i] + this.halfX) * sx;
        const Y = (p[i + 1] + this.halfZ) * sz;
        i ? g.lineTo(X, Y) : g.moveTo(X, Y);
      }
    };
    g.fillStyle = g.strokeStyle = '#fff';
    for (const w of this.data.water) {
      waterPath(g, w, (x, z) => [(x + this.halfX) * sx, (z + this.halfZ) * sz]);
      g.fill('evenodd');
    }
    g.lineCap = 'round';
    for (const st of this.data.streams) {
      // Generous widths so floatplanes can set down on the creeks and river.
      g.lineWidth = Math.max(2, (st.k === 'river' ? 40 : 18) * sx);
      path(st.p);
      g.stroke();
    }
    const px = g.getImageData(0, 0, S, S).data;
    this.waterMask = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) this.waterMask[i] = px[i * 4] > 100 ? 1 : 0;
    // The runway is always dry land (a creek in a culvert under it, a sea wall beside it).
    const rw = this.runway;
    this._dry(rw.x, rw.z, rw.length / 2 + 140, (x, z) => {
      const ox = x - rw.x;
      const oz = z - rw.z;
      return Math.abs(ox * rw.fx + oz * rw.fz) < rw.length / 2 + 120 && Math.abs(-ox * rw.fz + oz * rw.fx) < rw.width / 2 + 40;
    });
  }

  /** Mark the water mask dry within r of (cx, cz) wherever inside(x, z) says so. */
  _dry(cx, cz, r, inside) {
    const S = this.waterRes;
    const i0 = Math.max(0, Math.floor(((cx - r + this.halfX) / this.sizeX) * S));
    const i1 = Math.min(S - 1, Math.ceil(((cx + r + this.halfX) / this.sizeX) * S));
    const j0 = Math.max(0, Math.floor(((cz - r + this.halfZ) / this.sizeZ) * S));
    const j1 = Math.min(S - 1, Math.ceil(((cz + r + this.halfZ) / this.sizeZ) * S));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = ((i + 0.5) / S) * this.sizeX - this.halfX;
        const z = ((j + 0.5) / S) * this.sizeZ - this.halfZ;
        if (inside(x, z)) this.waterMask[j * S + i] = 0;
      }
    }
  }

  isWater(x, z) {
    const S = this.waterRes;
    const i = Math.floor(((x + this.halfX) / this.sizeX) * S);
    const j = Math.floor(((z + this.halfZ) / this.sizeZ) * S);
    if (i < 0 || j < 0 || i >= S || j >= S) return false;
    return this.waterMask[j * S + i] === 1;
  }

  _buildLocators(list) {
    const COLORS = { home: LEGO.blue, pin: LEGO.red, park: LEGO.green };
    return list.map((l) => {
      const color = COLORS[l.kind] ?? LEGO.red;
      const y = this.heightAt(l.x, l.z);
      const group = new THREE.Group();
      group.position.set(l.x, y, l.z);
      // Light beam so the spot can be found from far away.
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(6, 6, 700, 16, 1, true).translate(0, 350, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, fog: false })
      );
      group.add(beam);
      // Map pin made of round Lego parts: a ball on a cone, pointing at the spot.
      const pin = new THREE.Group();
      pin.position.y = 110;
      const ballMat = legoMaterial({ color, emissive: color, emissiveIntensity: 0.25 });
      const ball = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), ballMat);
      ball.position.y = 26;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(15, 46, 20).rotateX(Math.PI), ballMat);
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 4, 16).rotateX(Math.PI / 2), legoMaterial({ color: LEGO.white }));
      dot.position.set(0, 26, 18.5);
      pin.add(ball, cone, dot);
      group.add(pin);
      // Ring on the ground marking the exact spot.
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(18, 26, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false })
      );
      ring.position.y = 1.5;
      group.add(ring);
      this.scene.add(group);
      return { ...l, y, color, pin, group };
    });
  }

  /** Animate the map pins. */
  update(t) {
    for (const l of this.locators) {
      l.pin.rotation.y = t * 1.2;
      l.pin.position.y = 110 + Math.sin(t * 2) * 5;
    }
    for (const fn of this.animate) fn(t);
    this._updateCollapses(t);
    this._updateFallen(t);
  }

  // ---------------------------------------------------------------- terrain
  _setupElevation() {
    const { n, h } = this.data.elev;
    this.n = n;
    this.dx = this.sizeX / (n - 1);
    this.dz = this.sizeZ / (n - 1);
    let min = Infinity;
    for (const v of h) min = Math.min(min, v);
    this.baseElevation = min; // meters above sea level at y = 0
    this.h = Float32Array.from(h, (v) => v - min);

    // Flatten the airfield around the runway.
    const rw = this.data.runway;
    const hd = THREE.MathUtils.degToRad(rw.heading);
    rw.fx = Math.sin(hd);
    rw.fz = -Math.cos(hd);
    let sum = 0;
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20 - 0.5) * rw.length;
      sum += this._rawHeight(rw.x + rw.fx * a, rw.z + rw.fz * a);
    }
    rw.y = sum / 21;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = -this.halfX + i * this.dx;
        const z = -this.halfZ + j * this.dz;
        const ox = x - rw.x;
        const oz = z - rw.z;
        const along = Math.abs(ox * rw.fx + oz * rw.fz) - rw.length / 2 - 120;
        const across = Math.abs(-ox * rw.fz + oz * rw.fx) - rw.width / 2 - 90;
        const d = Math.max(along, across, 0);
        const t = smoothstep(0, 300, d);
        this.h[j * n + i] = rw.y * (1 - t) + this.h[j * n + i] * t;
      }
    }
    this.runway = rw;
  }

  _rawHeight(x, z) {
    const { n } = this;
    const fi = THREE.MathUtils.clamp((x + this.halfX) / this.dx, 0, n - 1.001);
    const fj = THREE.MathUtils.clamp((z + this.halfZ) / this.dz, 0, n - 1.001);
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const u = fi - i;
    const v = fj - j;
    const h = this.h;
    const a = h[j * n + i];
    const b = h[j * n + i + 1];
    const c = h[(j + 1) * n + i];
    const d = h[(j + 1) * n + i + 1];
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  }

  /** Ground height (meters above the lowest point of the map). */
  heightAt(x, z) {
    // Matches the triangulated terrain mesh closely enough for gameplay.
    return this._rawHeight(x, z);
  }

  /** Ground height before the airport's campus was flattened. */
  _legacyHeight(x, z) {
    this.legacy(true);
    const y = this._rawHeight(x, z);
    this.legacy(false);
    return y;
  }

  /** On the runway, a taxiway or an apron (a plane rolls freely; on grass it slows). */
  isOnPavement(x, z) {
    return this.isOnRunway(x, z) || !!this.airportPlan?.paved(x, z, 5) || this._onRoute(x, z); // (a little forgiving at the edges)
  }

  /** On the taxi route the game is guiding a jet along (it counts as pavement, where the map has gaps). */
  _onRoute(x, z) {
    const r = this.taxiRoute;
    if (!r) return false;
    for (let i = 1; i < r.length; i++) {
      const [ax, az] = r[i - 1];
      const [bx, bz] = r[i];
      const ex = bx - ax;
      const ez = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(x - (ax + ex * t), z - (az + ez * t)) < 25) return true; // (a jet turns wide: half its wingspan and a bit)
    }
    return false;
  }

  isOnRunway(x, z) {
    const rw = this.runway;
    const ox = x - rw.x;
    const oz = z - rw.z;
    return (
      Math.abs(ox * rw.fx + oz * rw.fz) < rw.length / 2 + 30 &&
      Math.abs(-ox * rw.fz + oz * rw.fx) < rw.width / 2 + 10
    );
  }

  _drawMap() {
    const S = 4096;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const sx = S / this.sizeX;
    const sz = S / this.sizeZ;
    const path = (p, close) => {
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        const X = (p[i] + this.halfX) * sx;
        const Y = (p[i + 1] + this.halfZ) * sz;
        i ? g.lineTo(X, Y) : g.moveTo(X, Y);
      }
      if (close) g.closePath();
    };
    const hex = (c) => '#' + c.toString(16).padStart(6, '0');

    g.fillStyle = this.data.ground || '#58ab41';
    g.fillRect(0, 0, S, S);
    const LAND = {
      campus: '#8fc27a', paved: '#b5b8b6', park: '#6cbf55', forest: '#2f8a45',
      golf: '#9ccf4a', pitch: '#3e9a48', track: '#b4543c', sand: hex(LEGO.tan),
    };
    for (const l of this.data.land) {
      g.fillStyle = LAND[l.k];
      path(l.p, true);
      g.fill();
    }
    g.fillStyle = hex(LEGO.lightBlue);
    for (const w of this.data.water) {
      waterPath(g, w, (x, z) => [(x + this.halfX) * sx, (z + this.halfZ) * sz]);
      g.fill('evenodd');
    }
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = hex(LEGO.lightBlue);
    for (const s of this.data.streams) {
      g.lineWidth = (s.k === 'river' ? 30 : 9) * sx;
      path(s.p);
      g.stroke();
    }

    const W = { motorway: 22, trunk: 18, primary: 14, secondary: 12, tertiary: 10, residential: 7,
      unclassified: 7, living_street: 6, service: 4.5, unknown: 6, rail: 4 };
    const order = ['rail', 'service', 'unknown', 'living_street', 'unclassified', 'residential',
      'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
    const byKind = new Map(order.map((k) => [k, []]));
    for (const l of this.data.lines) byKind.get(l.k)?.push(l);
    // Curbs first (wider, lighter), then asphalt on top so roads look joined.
    for (const pass of ['curb', 'road']) {
      for (const k of order) {
        if (k === 'rail' && pass === 'curb') continue;
        g.lineWidth = (W[k] + (pass === 'curb' ? 3 : 0)) * sx;
        g.strokeStyle = pass === 'curb' ? '#c9c4b5' : k === 'rail' ? hex(LEGO.reddishBrown)
          : k === 'motorway' || k === 'trunk' ? '#4d4f4b' : hex(LEGO.darkGray);
        for (const l of byKind.get(k)) {
          path(l.p);
          g.stroke();
        }
      }
    }
    g.setLineDash([6 * sx, 6 * sx]);
    g.lineWidth = 0.8 * sx;
    g.strokeStyle = hex(LEGO.yellow);
    for (const k of ['motorway', 'trunk', 'primary']) {
      for (const l of byKind.get(k)) {
        path(l.p);
        g.stroke();
      }
    }
    g.setLineDash([]);
    if (this.data.airportReal) drawAirportMap(g, this.data.airportReal, (x, z) => [(x + this.halfX) * sx, (z + this.halfZ) * sz]);
    return cv;
  }

  _buildTerrain() {
    const { n } = this;
    const geo = new THREE.PlaneGeometry(this.sizeX, this.sizeZ, n - 1, n - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setY(k, this.h[k]);
    geo.computeVertexNormals();

    // Lego look: the drawn map; realistic look: the satellite photo.
    const tex = this.satImage ? new THREE.Texture(this.satImage) : new THREE.CanvasTexture(this.mapCanvas);
    tex.needsUpdate = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const ground = new THREE.Mesh(geo, legoMaterial({ map: tex, studs: 6 }));
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.meshes.push(ground);

    // Ground beyond the mapped area: continues the edge heights outward (so hills
    // at the edge don't end in a cliff) and fades into the fog. It sits a little
    // below the map so the detailed terrain always wins where they overlap.
    const og = new THREE.PlaneGeometry(120000, 120000, 240, 240).rotateX(-Math.PI / 2);
    const op = og.attributes.position;
    // Where the map's edge is sea (or a big lake), the ground beyond it is water too.
    const land = new THREE.Color(isLego() ? (this.data.ground || 0x58ab41) : 0x6f7f4f);
    const sea = new THREE.Color(isLego() ? LEGO.lightBlue : 0x2f5d73);
    const colors = new Float32Array(op.count * 3);
    for (let k = 0; k < op.count; k++) {
      const x = op.getX(k);
      const z = op.getZ(k);
      const inside = Math.abs(x) < this.halfX - 10 && Math.abs(z) < this.halfZ - 10;
      op.setY(k, this._rawHeight(x, z) - (inside ? 60 : 6));
      const ex = THREE.MathUtils.clamp(x, -this.halfX + 30, this.halfX - 30);
      const ez = THREE.MathUtils.clamp(z, -this.halfZ + 30, this.halfZ - 30);
      (this.isWater(ex, ez) ? sea : land).toArray(colors, k * 3);
    }
    og.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    og.computeVertexNormals();
    const outer = new THREE.Mesh(og, legoMaterial({ vertexColors: true, studs: 6 }));
    this.scene.add(outer);
    this.meshes.push(outer);
  }

  _buildRunway() {
    const rw = this.runway;
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 8192;
    const g = cv.getContext('2d');
    const ky = cv.height / rw.length;
    g.fillStyle = '#55575a';
    g.fillRect(0, 0, 256, 8192);
    g.fillStyle = '#f4f4f4';
    g.fillRect(8, 0, 6, 8192);
    g.fillRect(242, 0, 6, 8192);
    for (let y = 60 * ky; y < 8192 - 60 * ky; y += 60 * ky) g.fillRect(124, y, 8, 36 * ky);
    for (const end of [0, 1]) {
      for (let i = 0; i < 8; i++) {
        const x = 24 + i * 26 + (i >= 4 ? 12 : 0);
        g.fillRect(x, end ? 8192 - 24 - 30 * ky : 24, 14, 30 * ky);
      }
    }
    g.font = 'bold 110px sans-serif';
    g.textAlign = 'center';
    g.save();
    g.translate(128, 8192 - 40 * ky);
    g.fillText(rw.names?.[0] ?? '', 0, 0);
    g.restore();
    g.save();
    g.translate(128, 40 * ky);
    g.rotate(Math.PI);
    g.fillText(rw.names?.[1] ?? '', 0, 0);
    g.restore();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(rw.width, rw.length).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    mesh.position.set(rw.x, rw.y + 0.15, rw.z);
    mesh.rotation.y = -THREE.MathUtils.degToRad(rw.heading);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    // A beacon so the runway reads from the air (where there's no real airport around it).
    if (this.data.airportReal) return;
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 2, 18, 8),
      legoMaterial({ color: LEGO.orange, studs: 0.8 })
    );
    const bx = rw.x + rw.fz * -80;
    const bz = rw.z - rw.fx * -80;
    beacon.position.set(bx, this.heightAt(bx, bz) + 9, bz);
    this.scene.add(beacon);
    this.meshes.push(beacon);
  }

  /**
   * Skip drawing building and tree chunks wholly farther than `far` (the fog)
   * from `pos`: they would be sky-colored anyway, and the big maps have hundreds.
   */
  cullFar(pos, far) {
    for (const m of this.farParts) {
      const s = m.boundingSphere || m.geometry.boundingSphere;
      m.visible = pos.distanceTo(s.center) - s.radius < far;
    }
  }

  // -------------------------------------------------------------- buildings
  _chunkKey(x, z) {
    return `${Math.floor((x + this.halfX) / CHUNK)},${Math.floor((z + this.halfZ) / CHUNK)}`;
  }

  _addCollider(c, minx, minz, maxx, maxz) {
    // Every collider gets a number in build order: the same in every player's
    // game, so a room can tell each other what was knocked down.
    c.id = this.byId.length;
    this.byId.push(c);
    for (let gx = Math.floor(minx / GRID); gx <= Math.floor(maxx / GRID); gx++) {
      for (let gz = Math.floor(minz / GRID); gz <= Math.floor(maxz / GRID); gz++) {
        const k = gx * 100000 + gz;
        let list = this.colliders.get(k);
        if (!list) this.colliders.set(k, (list = []));
        list.push(c);
      }
    }
  }

  _buildBuildings() {
    const r = this.rand;
    const lego = isLego();
    // Lego look: bright brick colors. Realistic look: siding, brick, concrete, shingles.
    const WALLS = lego
      ? [LEGO.white, LEGO.tan, LEGO.lightGray, LEGO.yellow, LEGO.lightBlue, LEGO.sandGreen, LEGO.white, LEGO.tan, LEGO.medAzure]
      : [0xe8e2d4, 0xd9cfbb, 0xc9c3b6, 0xb8a58a, 0xe2dccf, 0x9c6b52, 0xcfd3d0, 0xa9b4b0];
    const BIG = lego
      ? [LEGO.lightGray, LEGO.white, LEGO.tan, LEGO.darkTan, LEGO.red, LEGO.blue, LEGO.darkGray, LEGO.lightGray, LEGO.sandGreen]
      : [0xb9b6ae, 0xd3cec3, 0x8f8a80, 0xa0533f, 0xc4b59a, 0x9aa3a8, 0x7a7b78, 0xbfb8aa];
    const ROOFS = lego
      ? [LEGO.red, LEGO.darkRed, LEGO.black, LEGO.darkGray, LEGO.reddishBrown, LEGO.blue]
      : [0x4a4a48, 0x5b4d44, 0x3d3f42, 0x6b5a4c, 0x55504a, 0x2f3236];

    const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const roofGeo = prismGeometry();
    const wallMat = legoMaterial({ studs: 2.4, windows: true });
    const roofMat = legoMaterial({});

    const chunks = new Map();
    const chunk = (x, z) => {
      const k = this._chunkKey(x, z);
      if (!chunks.has(k)) chunks.set(k, { boxes: [], roofs: [], polys: [], polyCols: [] });
      return chunks.get(k);
    };

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();

    for (const [x, z, w, d, h, ang, house] of this.data.boxes) {
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      if (this._airportClears(x, z)) {
        const R = Math.hypot(w, d) / 2;
        const base = this._legacyHeight(x, z) - 1;
        this._clearCollider({ t: 'box', x, z, c, s, hw: w / 2, hd: d / 2, base, top: base + 1 + h + (house ? Math.min(w, d) * 0.42 : 0) },
          x - R + this.halfX, z - R + this.halfZ, x + R + this.halfX, z + R + this.halfZ);
        r(); // (the random colours of the buildings after it stay the same)
        if (house) r();
        continue;
      }
      let gmin = Infinity;
      let gmax = -Infinity;
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]]) {
        const gy = this.heightAt(x + (a * w * c - b * d * s) / 2, z + (a * w * s + b * d * c) / 2);
        gmin = Math.min(gmin, gy);
        gmax = Math.max(gmax, gy);
      }
      const base = gmin - 1;
      const top = gmax + h;
      q.setFromAxisAngle(up, -ang);
      m.compose(new THREE.Vector3(x, base, z), q, new THREE.Vector3(w, top - base, d));
      const ch = chunk(x, z);
      const cl = { t: 'box', x, z, c, s, hw: w / 2, hd: d / 2, base, h: top - base };
      ch.boxes.push([m.clone(), col.setHex(pick(house ? WALLS : BIG, r())).clone(), cl, 'wall']);
      let roofTop = top;
      if (house) {
        const rh = Math.min(w, d) * 0.42;
        // Ridge runs along the longer side.
        const ridgeAlongW = w >= d;
        q.setFromAxisAngle(up, -ang + (ridgeAlongW ? 0 : Math.PI / 2));
        m.compose(new THREE.Vector3(x, top, z), q,
          new THREE.Vector3(ridgeAlongW ? w + 0.6 : d + 0.6, rh, ridgeAlongW ? d + 0.6 : w + 0.6));
        ch.roofs.push([m.clone(), col.setHex(pick(ROOFS, r())).clone(), cl, 'roof']);
        roofTop += rh;
      }
      const R = Math.hypot(w, d) / 2;
      cl.top = roofTop;
      this._addCollider(cl, x - R + this.halfX, z - R + this.halfZ, x + R + this.halfX, z + R + this.halfZ);
    }

    for (const { p, h } of this.data.polys) {
      const pts = [];
      let gmin = Infinity;
      let gmax = -Infinity;
      let minx = Infinity;
      let minz = Infinity;
      let maxx = -Infinity;
      let maxz = -Infinity;
      for (let i = 0; i < p.length; i += 2) {
        pts.push(new THREE.Vector2(p[i], -p[i + 1]));
        const gy = this.heightAt(p[i], p[i + 1]);
        gmin = Math.min(gmin, gy);
        gmax = Math.max(gmax, gy);
        minx = Math.min(minx, p[i]);
        maxx = Math.max(maxx, p[i]);
        minz = Math.min(minz, p[i + 1]);
        maxz = Math.max(maxz, p[i + 1]);
      }
      const base = gmin - 1;
      const top = gmax + h;
      if (this._airportClearsPoly(p, minx, minz, maxx, maxz)) {
        this._clearCollider({ t: 'poly', p, top: this._legacyHeight(p[0], p[1]) + h, base, minx, minz, maxx, maxz },
          minx + this.halfX, minz + this.halfZ, maxx + this.halfX, maxz + this.halfZ);
        r();
        continue;
      }
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: top - base, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, base, 0);
      geo.deleteAttribute('uv');
      col.setHex(pick(BIG, r()));
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) col.toArray(colors, i);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const cl = { t: 'poly', p, top, base, h: top - base, minx, minz, maxx, maxz, color: col.getHex(),
        x: (minx + maxx) / 2, z: (minz + maxz) / 2 };
      const pc = chunk(cl.x, cl.z);
      pc.polys.push(geo);
      pc.polyCols.push(cl);
      this._addCollider(cl, minx + this.halfX, minz + this.halfZ, maxx + this.halfX, maxz + this.halfZ);
    }

    const polyMat = legoMaterial({ studs: 2.4, windows: true, vertexColors: true });
    for (const ch of chunks.values()) {
      for (const [list, geo, mat] of [[ch.boxes, boxGeo, wallMat], [ch.roofs, roofGeo, roofMat]]) {
        if (!list.length) continue;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach(([mm, cc, cl, part], i) => {
          im.setMatrixAt(i, mm);
          im.setColorAt(i, cc);
          cl[part] = [im, i]; // so the building can be knocked down later
          if (part === 'wall') cl.color = cc.getHex();
        });
        im.computeBoundingSphere();
        im.castShadow = im.receiveShadow = true;
        this.scene.add(im);
        this.meshes.push(im);
        this.farParts.push(im);
      }
      if (ch.polys.length) {
        const mesh = new THREE.Mesh(mergeGeometries(ch.polys), polyMat);
        let v0 = 0;
        ch.polys.forEach((g, i) => {
          Object.assign(ch.polyCols[i], { mesh, v0, vn: g.attributes.position.count });
          v0 += g.attributes.position.count;
        });
        mesh.geometry.computeBoundingSphere();
        mesh.castShadow = mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.meshes.push(mesh);
        this.farParts.push(mesh);
      }
    }
  }

  _buildTrees() {
    const r = this.rand;
    const LEAVES = isLego()
      ? [LEGO.green, LEGO.brightGreen, LEGO.green, 0x2f6b3a, LEGO.sandGreen, 0x7fa83a]
      : [0x3f5e2c, 0x4a6b33, 0x355228, 0x56713a, 0x2f4a24];
    const trunkGeo = new THREE.CylinderGeometry(0.7, 0.9, 5, 6).translate(0, 2.5, 0);
    const roundGeo = new THREE.CylinderGeometry(4, 4, 7, 8).translate(0, 7.5, 0);
    const topGeo = new THREE.CylinderGeometry(2.6, 2.6, 2.4, 8).translate(0, 12.2, 0);
    const pineGeo = new THREE.ConeGeometry(4, 13, 8).translate(0, 10.5, 0);
    const leafMat = legoMaterial({ studs: 1.6 });
    const trunkMat = legoMaterial({ color: LEGO.reddishBrown });

    const chunks = new Map();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    for (const [x, z, pine, s] of this.data.trees) {
      const k = this._chunkKey(x, z);
      if (!chunks.has(k)) chunks.set(k, { trunk: [], round: [], pine: [] });
      const ch = chunks.get(k);
      if (this._airportClears(x, z, 25)) { // (airfields keep trees well clear of the pavement)
        const y0 = this._legacyHeight(x, z) - 0.5;
        r(); // (keeps the random colours of the trees after it the same)
        r();
        this._clearCollider({ t: 'tree', x, z, rad: 3.5 * s, top: y0 + 13 * s, base: y0, h: 13 * s },
          x - 4 + this.halfX, z - 4 + this.halfZ, x + 4 + this.halfX, z + 4 + this.halfZ);
        continue;
      }
      const y = this.heightAt(x, z) - 0.5;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
      const c = col.setHex(pick(LEAVES, r())).clone();
      const cl = { t: 'tree', x, z, rad: 3.5 * s, top: y + 13 * s, base: y, h: 13 * s, color: c.getHex(), parts: [] };
      ch.trunk.push([m.clone(), null, cl]);
      (pine ? ch.pine : ch.round).push([m.clone(), c, cl]);
      this._addCollider(cl, x - 4 + this.halfX, z - 4 + this.halfZ, x + 4 + this.halfX, z + 4 + this.halfZ);
    }
    for (const ch of chunks.values()) {
      const parts = [[ch.trunk, trunkGeo, trunkMat], [ch.round, roundGeo, leafMat],
        [ch.round, topGeo, leafMat], [ch.pine, pineGeo, leafMat]];
      for (const [list, geo, mat] of parts) {
        if (!list.length) continue;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach(([mm, cc, cl], i) => {
          im.setMatrixAt(i, mm);
          if (cc) im.setColorAt(i, cc);
          cl.parts.push([im, i]);
        });
        im.computeBoundingSphere();
        im.castShadow = true;
        this.scene.add(im);
        this.meshes.push(im);
        this.farParts.push(im);
      }
    }
  }

  _buildClouds() {
    const r = this.rand;
    const list = [];
    const m = new THREE.Matrix4();
    for (let c = 0; c < 70; c++) {
      const cx = (r() - 0.5) * this.sizeX * 1.6;
      const cz = (r() - 0.5) * this.sizeZ * 1.6;
      const cy = 450 + r() * 350;
      const parts = 4 + Math.floor(r() * 6);
      for (let i = 0; i < parts; i++) {
        const w = 40 + r() * 90;
        const d = 30 + r() * 70;
        m.compose(
          new THREE.Vector3(cx + (r() - 0.5) * 140, cy + Math.floor(r() * 3) * 19, cz + (r() - 0.5) * 100),
          new THREE.Quaternion(),
          new THREE.Vector3(w, 19, d)
        );
        list.push(m.clone());
      }
    }
    // Lego look: brick clouds. Realistic look: soft puffs.
    const im = new THREE.InstancedMesh(
      isLego() ? new THREE.BoxGeometry(1, 1, 1) : new THREE.SphereGeometry(0.75, 14, 10),
      legoMaterial({ color: 0xffffff, studs: 8, emissive: isLego() ? 0x555555 : 0x8a8a8a }),
      list.length
    );
    list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.computeBoundingSphere();
    this.scene.add(im);
  }

  /** Hospital helipad where the helicopter starts: a painted pad with a big H. */
  _buildHelipad() {
    const hp = this.data.helipad;
    if (!hp) return;
    hp.y = this.heightAt(hp.x, hp.z);
    const tex = canvasTex(256, 256, (g) => {
      g.fillStyle = '#5a5d61';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#f4f4f4';
      g.lineWidth = 12;
      g.beginPath();
      g.arc(128, 128, 104, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#f4f4f4';
      g.font = 'bold 150px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('H', 128, 136);
      g.strokeStyle = '#f2cd37';
      g.lineWidth = 8;
      g.strokeRect(6, 6, 244, 244);
    });
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 }));
    pad.position.set(hp.x, hp.y + 0.25, hp.z);
    pad.receiveShadow = true;
    this.scene.add(pad);
    this.meshes.push(pad);
  }

  // ------------------------------------------------------- potty stops
  /**
   * A giant toilet beside the helipad and one beside the start of the runway,
   * for when the vehicle needs to go (the 💩 button). Robot-sized: the seat is
   * 4.5 m up. `this.toilets` lists them: { x, y, z, yaw } (yaw: the way a sitter faces).
   */
  _buildToilets() {
    this.toilets = [];
    const spots = [];
    const hp = this.data.helipad;
    if (hp) spots.push({ x: hp.x, z: hp.z, r: 32 });
    const rw = this.runway;
    const back = rw.length / 2 - 40;
    // Well off to the side of the runway's far end, out of the takeoff view.
    // (On the other side from the airport, which sits on the right in some cities.)
    let side = rw.width / 2 + 120;
    const busy = (sd) => this._airportClears(rw.x - rw.fx * back - rw.fz * sd, rw.z - rw.fz * back + rw.fx * sd, 20);
    if (busy(side) && !busy(-side)) side = -side; // (on the side away from the taxiway)
    spots.push({ x: rw.x - rw.fx * back - rw.fz * side, z: rw.z - rw.fz * back + rw.fx * side, r: 0 });
    for (const sp of spots) this.toilets.push(this.addToilet(sp).at);
  }

  /**
   * A giant toilet on the first clear, dry spot around sp ({ x, z, r }).
   * golden: the finish toilet in Potty Time. Returns { at: {x,y,z,yaw}, group }.
   */
  addToilet(sp, { golden = false } = {}) {
    this._toiletMats ||= {
      white: legoMaterial({ color: 0xf7f7f2 }), seat: legoMaterial({ color: LEGO.lightGray }),
      water: new THREE.MeshBasicMaterial({ color: 0x4fb8e8 }), gold: legoMaterial({ color: LEGO.yellow }),
    };
    const M = this._toiletMats;
    const white = golden ? M.gold : M.white;
    let at = null;
    for (let i = 0; i < 96 && !at; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = (sp.r || 0) + Math.floor(i / 12) * 20;
      const x = sp.x + Math.cos(a) * r;
      const z = sp.z + Math.sin(a) * r;
      const y = this.heightAt(x, z);
      if (!this.isWater(x, z) && !this.hitsObstacle({ x, y: y + 4, z }, 9)) at = { x, y, z, yaw: Math.atan2(-(sp.x - x), -(sp.z - z)) || 0 };
    }
    at ||= { x: sp.x + (sp.r || 0), y: this.heightAt(sp.x + (sp.r || 0), sp.z), z: sp.z, yaw: Math.PI / 2 };
    const g = new THREE.Group();
    g.position.set(at.x, at.y, at.z);
    g.rotation.y = at.yaw; // local -Z is the way the sitter faces
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(2.2, 2.8, 2.4, 14), white, 0, 1.2, 0); // foot
    add(new THREE.CylinderGeometry(4.2, 2.4, 2.2, 18), white, 0, 3.4, 0); // bowl
    add(new THREE.TorusGeometry(3.5, 0.75, 8, 20).rotateX(Math.PI / 2), M.seat, 0, 4.6, 0); // seat
    add(new THREE.CircleGeometry(2.8, 18).rotateX(-Math.PI / 2), M.water, 0, 4.3, 0);
    add(new THREE.BoxGeometry(7.4, 5.5, 2.4), white, 0, 7.2, 4.6); // tank
    add(new THREE.BoxGeometry(7.8, 0.5, 2.8), M.seat, 0, 10.1, 4.6);
    add(new THREE.BoxGeometry(1.4, 0.5, 0.6), M.gold, -2.4, 8.8, 3.2); // flush handle
    this.scene.add(g);
    at.group = g;
    at.scale = 1; // the supersizer can grow it, for a grown robot
    return { at, group: g };
  }

  /** Grow or shrink a toilet (1 = robot-sized .. 8 = for an 8x robot). */
  resizeToilet(t, scale) {
    t.scale = scale;
    t.group?.scale.setScalar(scale);
  }

  // ------------------------------------------------------- custom buildings
  _buildCustom() {
    for (const c of this.data.custom || []) {
      if (c.kind === 'dennys') this._buildDennys(c);
      else buildLandmark(this, c);
    }
    for (const s of this.data.structures || []) buildLandmark(this, s);
  }

  /**
   * Denny's Tower (203 E Main St): a tall tan slab with a deep window grid, a
   * darker set-back section on one end, a rounded top with a round porthole,
   * a recessed band of fins near the top and the yellow Denny's sign.
   */
  _buildDennys({ x, z, w, d, ang, h }) {
    const g = new THREE.Group();
    const base = Math.min(...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) =>
      this.heightAt(x + (a * w * Math.cos(ang) - b * d * Math.sin(ang)) / 2, z + (a * w * Math.sin(ang) + b * d * Math.cos(ang)) / 2))) - 1;
    g.position.set(x, base, z);
    g.rotation.y = -ang; // local X runs along the long side
    const tan = isLego() ? LEGO.tan : 0xd8c49a;
    const tanDark = isLego() ? LEGO.darkTan : 0xb39f78;
    const box = (sx, sy, sz, px, py, pz, color, windows = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), legoMaterial({ color, windows, studs: 2.4 }));
      m.position.set(px, py + sy / 2, pz);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const left = w * 0.3; // darker, set-back section on the left end
    const main = w - left;
    box(main, h, d, left / 2, 0, 0, tan);
    box(left, h - 3, d * 0.92, -main / 2, 0, -d * 0.02, tanDark);
    // Rounded top over the left section with a round porthole in its face.
    const r = left / 2;
    const depth = d * 0.92;
    const arch = new THREE.Shape();
    arch.absarc(0, 0, r, 0, Math.PI, false);
    arch.closePath();
    const archGeo = new THREE.ExtrudeGeometry(arch, { depth, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -depth / 2);
    const archMesh = new THREE.Mesh(archGeo, legoMaterial({ color: tanDark }));
    archMesh.position.set(-w / 2 + r, h - 3, -d * 0.02);
    archMesh.castShadow = true;
    g.add(archMesh);
    for (const sz of [-1, 1]) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(r * 0.32, 24), new THREE.MeshBasicMaterial({ color: 0x1e1a14 }));
      hole.position.set(-w / 2 + r, h - 3 + r * 0.42, sz * (depth / 2 + 0.05) - d * 0.02);
      hole.rotation.y = sz > 0 ? 0 : Math.PI;
      g.add(hole);
    }
    // Parapet along the top of the main section.
    box(main, 2.5, d, left / 2, h, 0, tan, false);
    // Recessed band of fins near the top on the right, on both broad faces.
    for (const sz of [-1, 1]) {
      const band = box(main * 0.62, 7, 1.2, left / 2 + main * 0.12, h - 15, sz * (d / 2 + 0.6), tanDark, false);
      for (let i = 0; i < 14; i++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.8), legoMaterial({ color: tan }));
        fin.position.set(band.position.x - main * 0.29 + i * (main * 0.58 / 13), h - 11.5, sz * (d / 2 + 1.3));
        g.add(fin);
      }
    }
    // Denny's signs: the yellow six-sided sign with an orange bottom edge and red
    // outlined lettering, at the top of the tower and lower down above
    // "CORPORATE HEADQUARTERS", on both broad faces.
    const signTex = canvasTex(512, 200, (cx) => {
      const hex = (inset) => {
        cx.beginPath();
        cx.moveTo(40 + inset, 14 + inset);
        cx.lineTo(472 - inset, 14 + inset);
        cx.lineTo(504 - inset, 96);
        cx.lineTo(472 - inset, 186 - inset);
        cx.lineTo(40 + inset, 186 - inset);
        cx.lineTo(8 + inset, 96);
        cx.closePath();
      };
      cx.fillStyle = '#f28c1c'; // orange edge (shows along the bottom)
      hex(0);
      cx.fill();
      cx.save();
      cx.translate(0, -12);
      cx.fillStyle = '#f3d21f';
      hex(6);
      cx.fill();
      cx.restore();
      cx.font = 'italic 900 112px Georgia, "Times New Roman", serif';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.lineJoin = 'round';
      cx.lineWidth = 10;
      cx.strokeStyle = '#fff6e0';
      cx.strokeText("Denny's", 256, 90);
      cx.fillStyle = '#c0182f';
      cx.fillText("Denny's", 256, 90);
    });
    const hqTex = canvasTex(1024, 96, (cx) => {
      cx.font = '700 64px Helvetica, Arial, sans-serif';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillStyle = '#3a3c42';
      cx.letterSpacing = '6px';
      cx.fillText('CORPORATE HEADQUARTERS', 512, 50);
    });
    const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true });
    const hqMat = new THREE.MeshBasicMaterial({ map: hqTex, transparent: true });
    for (const sz of [-1, 1]) {
      const place = (geo, material, px, py) => {
        const m = new THREE.Mesh(geo, material);
        m.position.set(px, py, sz * (d / 2 + 0.2));
        m.rotation.y = sz > 0 ? 0 : Math.PI;
        g.add(m);
      };
      place(new THREE.PlaneGeometry(10, 3.9), signMat, -w / 2 + left + 6.5, h - 4.5); // top of the tower
      place(new THREE.PlaneGeometry(11, 4.3), signMat, left / 2, 16); // lower sign
      place(new THREE.PlaneGeometry(22, 2.1), hqMat, left / 2, 12.6);
    }
    // Antenna mast.
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 12, 8), legoMaterial({ color: LEGO.lightGray }));
    mast.position.set(left / 2 - main * 0.1, h + 2.5 + 6, 0);
    g.add(mast);
    this.scene.add(g);
    this.meshes.push(g);
    const R = Math.hypot(w, d) / 2;
    this._addCollider({ t: 'box', x, z, c: Math.cos(ang), s: Math.sin(ang), hw: w / 2, hd: d / 2, top: base + h + 2.5 },
      x - R + this.halfX, z - R + this.halfZ, x + R + this.halfX, z + R + this.halfZ);
  }

  /**
   * Where "Start in the air" begins: `dist` meters out from the first landmark
   * and `alt` above it, pointed at it (each city can set its own approach),
   * raised until the first 1.5 km ahead clears the hills and buildings.
   */
  airStart(dist, alt) {
    const sq = this.landmarks[0];
    const cfg = this.data.airStart || {};
    const heading = cfg.heading ?? 40;
    const h = THREE.MathUtils.degToRad(heading);
    const fx = Math.sin(h);
    const fz = -Math.cos(h);
    const d = cfg.distance ?? dist;
    const p = { x: sq.x - fx * d, y: sq.y + (cfg.alt ?? alt), z: sq.z - fz * d };
    const clear = () => {
      for (let s = 0; s <= 1500; s += 50) {
        const q = { x: p.x + fx * s, y: p.y, z: p.z + fz * s };
        if (q.y < this.heightAt(q.x, q.z) + 100 || this.hitsObstacle(q, 40)) return false;
      }
      return true;
    };
    for (let i = 0; i < 40 && !clear(); i++) p.y += 25;
    return { ...p, heading };
  }

  // -------------------------------------------------------------- knocking things down
  // Buildings and trees from the map data can be destroyed (robot mode, thrown
  // objects). A building sinks into a low slab of rubble; a tree falls over.
  // Hand-modeled landmarks have no entry here and always stand.

  /** Can this collider be knocked down? */
  breakable(c) {
    return !c.dead && !!(c.wall || c.mesh || c.parts);
  }

  /** Live colliders whose grid cells are within `r` of (x, z). */
  collidersNear(x, z, r) {
    const out = new Set();
    const gx0 = Math.floor((x - r + this.halfX) / GRID);
    const gx1 = Math.floor((x + r + this.halfX) / GRID);
    const gz0 = Math.floor((z - r + this.halfZ) / GRID);
    const gz1 = Math.floor((z + r + this.halfZ) / GRID);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        for (const c of this.colliders.get(gx * 100000 + gz) || []) if (!c.dead) out.add(c);
      }
    }
    return out;
  }

  /** Is (x, z) within `rad` of the collider's footprint? */
  inFootprint(c, x, z, rad = 0) {
    if (c.t === 'box') {
      const dx = x - c.x;
      const dz = z - c.z;
      return Math.abs(dx * c.c + dz * c.s) < c.hw + rad && Math.abs(-dx * c.s + dz * c.c) < c.hd + rad;
    }
    if (c.t === 'tree') return Math.hypot(x - c.x, z - c.z) < c.rad * 0.5 + rad;
    if (c.t === 'cyl') return Math.hypot(x - c.x, z - c.z) < c.r + rad;
    if (x < c.minx - rad || x > c.maxx + rad || z < c.minz - rad || z > c.maxz + rad) return false;
    if (pointInPoly(x, z, c.p)) return true;
    if (!rad) return false;
    return [[rad, 0], [-rad, 0], [0, rad], [0, -rad]].some(([a, b]) => pointInPoly(x + a, z + b, c.p));
  }

  /** For walking: a wall in the way at (x, z) for something whose feet are at feetY? */
  blockedAt(x, z, feetY, rad, height, step = 2.5) {
    if (this.ghost) return null; // Google 3D: the map's buildings aren't drawn, so they don't block
    for (const c of this.colliders.get(Math.floor((x + this.halfX) / GRID) * 100000 + Math.floor((z + this.halfZ) / GRID)) || []) {
      if (c.dead || c.t === 'tree') continue;
      if (c.top < feetY + step || (c.bottom ?? -Infinity) > feetY + height) continue; // low enough to step on, or overhead
      if (this.inFootprint(c, x, z, rad)) return c;
    }
    return null;
  }

  /**
   * Which way is "out" of collider c at (x, z): a unit vector { x, z } pointing
   * away from the nearest face, for sliding along walls instead of sticking.
   */
  wallNormal(c, x, z) {
    let nx = 0;
    let nz = 0;
    if (c.t === 'box') {
      const dx = x - c.x;
      const dz = z - c.z;
      const u = dx * c.c + dz * c.s;
      const v = -dx * c.s + dz * c.c;
      // The face we're nearest to (least overlap), or a rounded corner.
      const ou = Math.abs(u) - c.hw;
      const ov = Math.abs(v) - c.hd;
      let lu = 0;
      let lv = 0;
      if (ou > 0 && ov > 0) {
        lu = Math.sign(u) * ou;
        lv = Math.sign(v) * ov;
      } else if (ou > ov) lu = Math.sign(u) || 1;
      else lv = Math.sign(v) || 1;
      nx = lu * c.c - lv * c.s;
      nz = lu * c.s + lv * c.c;
    } else if (c.t === 'cyl' || c.t === 'tree') {
      nx = x - c.x;
      nz = z - c.z;
    } else {
      // Outline: away from the closest point on its nearest edge.
      let best = Infinity;
      const p = c.p;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ax = p[j];
        const az = p[j + 1];
        const ex = p[i] - ax;
        const ez = p[i + 1] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        const qx = x - (ax + ex * t);
        const qz = z - (az + ez * t);
        const d = qx * qx + qz * qz;
        if (d < best) {
          best = d;
          nx = qx;
          nz = qz;
          if (d < 1e-6) {
            nx = ez; // on the edge: use the edge's perpendicular
            nz = -ex;
          }
        }
      }
      if (pointInPoly(x, z, p)) {
        nx = -nx;
        nz = -nz;
      }
    }
    const l = Math.hypot(nx, nz) || 1;
    return { x: nx / l, z: nz / l };
  }

  /** Bare-earth height (the elevation grid), even when Google 3D replaces heightAt. */
  groundAt(x, z) {
    return this.bareHeightAt ? this.bareHeightAt(x, z) : this.heightAt(x, z);
  }

  /** The underside of something overhead (a bridge deck, an arch) between heights y0 and y1, or null. */
  ceilingAt(x, z, y0, y1, rad = 0) {
    if (this.ghost) return null;
    let low = null;
    for (const c of this.colliders.get(Math.floor((x + this.halfX) / GRID) * 100000 + Math.floor((z + this.halfZ) / GRID)) || []) {
      if (c.dead || c.bottom === undefined || c.bottom < y0 - 0.5 || c.bottom > y1) continue;
      if (this.inFootprint(c, x, z, rad) && (low === null || c.bottom < low)) low = c.bottom;
    }
    return low;
  }

  /** For walking: the height to stand at, counting roofs that are at or below step height. */
  /** A road bridge's deck height at (x, z), or null (see bridges.js). nearY: only a deck within reach of it. */
  deckAt(x, z, nearY = null) {
    return this.bridges ? this.bridges.deckAt(x, z, nearY) : null;
  }

  /** Where something resting on the ground sits: a bridge deck over the water, else the ground. */
  surfaceAt(x, z) {
    return this.deckAt(x, z) ?? this.heightAt(x, z);
  }

  standHeight(x, z, feetY) {
    let y = this.groundAt(x, z);
    const deck = this.deckAt(x, z);
    if (deck !== null && deck > y && deck <= feetY + 2.5) y = deck; // walking up onto a bridge
    if (this.ghost) return y;
    for (const c of this.colliders.get(Math.floor((x + this.halfX) / GRID) * 100000 + Math.floor((z + this.halfZ) / GRID)) || []) {
      if (c.dead || c.t === 'tree') continue; // bridge decks and arches can be landed on too
      if (c.top > y && c.top <= feetY + 2.5 && this.inFootprint(c, x, z)) y = c.top;
    }
    return y;
  }

  /**
   * Knock down a building or tree. `dir` (x, z) is the way a tree falls.
   * Returns false for things that can't break (landmarks).
   */
  destroy(c, dir = { x: 1, z: 0 }) {
    if (!this.breakable(c)) return false;
    c.dead = true;
    this.destroyed ||= [];
    const saved = { c, instances: [] };
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const keep = (im, i) => {
      im.getMatrixAt(i, m);
      saved.instances.push([im, i, m.clone()]);
      m.decompose(pos, quat, scale);
    };
    if (c.t === 'tree') {
      // Fall flat, away from whatever hit it.
      const fall = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(dir.z, 0, -dir.x).normalize(), Math.PI / 2 - 0.08);
      for (const [im, i] of c.parts) {
        keep(im, i);
        im.setMatrixAt(i, m.compose(pos, fall.clone().multiply(quat), scale));
        im.instanceMatrix.needsUpdate = true;
      }
    } else if (c.t === 'box') {
      keep(...c.wall);
      this._collapses.push({ im: c.wall[0], i: c.wall[1], pos: pos.clone(), quat: quat.clone(), scale: scale.clone(), t0: null });
      if (c.roof) {
        keep(...c.roof);
        c.roof[0].setMatrixAt(c.roof[1], m.makeScale(0, 0, 0));
        c.roof[0].instanceMatrix.needsUpdate = true;
      }
    } else {
      // Part of a merged mesh: squash its vertices down to a rubble slab.
      const attr = c.mesh.geometry.attributes.position;
      saved.ys = new Float32Array(c.vn);
      const top = c.base + RUBBLE;
      for (let k = 0; k < c.vn; k++) {
        const y = attr.getY(c.v0 + k);
        saved.ys[k] = y;
        if (y > top) attr.setY(c.v0 + k, top);
      }
      attr.needsUpdate = true;
    }
    this.destroyed.push(saved);
    return true;
  }

  /** Buildings sink into their rubble slab over half a second. */
  _updateCollapses(t) {
    if (!this._collapses.length) return;
    const m = new THREE.Matrix4();
    const s = new THREE.Vector3();
    this._collapses = this._collapses.filter((k) => {
      k.t0 ??= t;
      const u = Math.min(1, (t - k.t0) / 0.5);
      const h = k.scale.y + (RUBBLE - k.scale.y) * u * u;
      k.im.setMatrixAt(k.i, m.compose(k.pos, k.quat, s.set(k.scale.x, Math.min(k.scale.y, h), k.scale.z)));
      k.im.instanceMatrix.needsUpdate = true;
      return u < 1 && !k.cancel;
    });
  }

  /** Put every knocked-down building and tree back. */
  repair() {
    for (const k of this._collapses) k.cancel = true;
    this._collapses = [];
    for (const { c, instances, ys } of this.destroyed || []) {
      c.dead = false;
      for (const [im, i, m] of instances) {
        im.setMatrixAt(i, m);
        im.instanceMatrix.needsUpdate = true;
      }
      if (ys) {
        const attr = c.mesh.geometry.attributes.position;
        for (let k = 0; k < c.vn; k++) attr.setY(c.v0 + k, ys[k]);
        attr.needsUpdate = true;
      }
    }
    this.destroyed = [];
    for (const f of this.fallen || []) {
      for (const c of f.parts) c.dead = false;
      f.g.position.copy(f.pos);
      f.g.quaternion.copy(f.quat);
    }
    this.fallen = [];
  }

  /**
   * Knock down a whole hand-built landmark (the Gateway Arch, Tokyo Tower...):
   * all its solids stop blocking and the model topples over and sinks.
   * `dir` (x, z) is the way it falls. Undone by repair().
   */
  destroyLandmark(g, dir = { x: 1, z: 0 }) {
    const parts = this.byId.filter((c) => c.lm === g && !c.dead);
    if (!parts.length) return false;
    for (const c of parts) c.dead = true;
    this.fallen ||= [];
    const axis = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
    this.fallen.push({ g, parts, pos: g.position.clone(), quat: g.quaternion.clone(), axis, t0: null });
    return true;
  }

  _updateFallen(t) {
    for (const f of this.fallen || []) {
      f.t0 ??= t;
      const u = Math.min(1, (t - f.t0) / 2.2);
      const e = u * u; // slow start, then it really goes
      f.g.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(f.axis, e * 1.35).multiply(f.quat));
      f.g.position.set(f.pos.x, f.pos.y - e * 25, f.pos.z);
    }
  }

  // -------------------------------------------------------------- collision
  /** True if a sphere at `p` with radius `rad` touches a building or tree. */
  hitsObstacle(p, rad) {
    const key = Math.floor((p.x + this.halfX) / GRID) * 100000 + Math.floor((p.z + this.halfZ) / GRID);
    if (this._legacyOn && this._hitList(this._cleared.get(key), p, rad, true)) return true;
    return this._hitList(this.colliders.get(key), p, rad, this._legacyOn);
  }

  _hitList(list, p, rad, legacy) {
    if (!list) return false;
    for (const c of list) {
      if (c.dead && !c.legacy) continue; // knocked down
      if (c.airport && (legacy || this.ghost)) continue; // (placing props as older versions did; Google 3D: the real airport is in the imagery)
      if (p.y - rad > c.top || p.y + rad < c.bottom) continue; // bottom: open space under bridges and arches
      if (c.t === 'box') {
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        if (Math.abs(dx * c.c + dz * c.s) < c.hw + rad && Math.abs(-dx * c.s + dz * c.c) < c.hd + rad) return true;
      } else if (c.t === 'cyl') {
        if (Math.hypot(p.x - c.x, p.z - c.z) < c.r + rad) return true;
      } else if (c.t === 'tree') {
        // Only the solid middle of a tree counts (clipping the leaves is fine),
        // and the treetop is a few meters forgiving.
        if (p.y - rad > c.top - 3) continue;
        if (Math.hypot(p.x - c.x, p.z - c.z) < c.rad * 0.5 + rad) return true;
      } else if (p.x > c.minx - rad && p.x < c.maxx + rad && p.z > c.minz - rad && p.z < c.maxz + rad) {
        if (pointInPoly(p.x, p.z, c.p)) return true;
      }
    }
    return false;
  }
}

/** Path for a water area: one outline, or [outline, ...islands] (filled even-odd). */
function waterPath(g, w, toXY) {
  g.beginPath();
  for (const ring of typeof w[0] === 'number' ? [w] : w) {
    for (let i = 0; i < ring.length; i += 2) {
      const [X, Y] = toXY(ring[i], ring[i + 1]);
      i ? g.lineTo(X, Y) : g.moveTo(X, Y);
    }
    g.closePath();
  }
}

function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i];
    const zi = p[i + 1];
    const xj = p[j];
    const zj = p[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Unit gable roof: footprint [-0.5,0.5]², ridge along X at y = 1. */
function prismGeometry() {
  const v = [];
  const tri = (a, b, c) => v.push(...a, ...b, ...c);
  const A = [-0.5, 0, -0.5];
  const B = [0.5, 0, -0.5];
  const C = [0.5, 0, 0.5];
  const D = [-0.5, 0, 0.5];
  const R1 = [-0.5, 1, 0];
  const R2 = [0.5, 1, 0];
  tri(A, R1, R2); tri(A, R2, B); // north slope
  tri(D, C, R2); tri(D, R2, R1); // south slope
  tri(A, D, R1); // west gable
  tri(B, R2, C); // east gable
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
