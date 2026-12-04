import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LEGO } from './lego.js';

// Plan 11: DIA's concourse train (the underground people mover from the Jeppesen
// Terminal to Concourses A, B and C), where it really runs. A tunnel under the line with
// a lit platform at each real station, a two-car train, and a way down at each station:
// an entrance pavilion beside the building (inside the walk-in hall at the concourse
// where the walk-in terminal is). Riding it: the action button at an entrance; the
// train stops at every station ("GET OFF" there), turning back at the ends.

const DEPTH = 14; // metres below the lowest ground along the line
const SPEED = 20; // m/s between stations
const DWELL = 6; // seconds at each stop

function colour(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** A canvas label as a material (station names, the pavilion signs). */
function label(text, bg = '#1d3f73', fg = '#ffffff', w = 512) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, 128);
  g.fillStyle = fg;
  let size = 70;
  g.font = `bold ${size}px Arial, sans-serif`;
  while (g.measureText(text).width > w - 30 && size > 24) g.font = `bold ${(size -= 4)}px Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide });
}

export class AirportTrain {
  constructor(scene, world, airport, data) {
    this.scene = scene;
    this.world = world;
    this.ap = airport;
    const names = data.label || {};
    this.stations = data.stations.map((s) => ({ ...s, label: names[s.n] || s.n }));
    // The line: through the stations, a little past each end.
    const S = this.stations;
    const dir = (a, b) => {
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [(b.x - a.x) / L, (b.z - a.z) / L];
    };
    const [sx, sz] = dir(S[1], S[0]);
    const [ex, ez] = dir(S[S.length - 2], S[S.length - 1]);
    this.pts = [{ x: S[0].x + sx * 60, z: S[0].z + sz * 60 }, ...S, { x: S[S.length - 1].x + ex * 80, z: S[S.length - 1].z + ez * 80 }];
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].z - this.pts[i - 1].z));
    S.forEach((s, i) => (s.d = this.cum[i + 1]));
    let low = Infinity;
    for (let d = 0; d <= this.cum[this.cum.length - 1]; d += 20) {
      const p = this.at(d);
      low = Math.min(low, world.heightAt(p.x, p.z));
    }
    this.y = low - DEPTH; // the track
    this.group = new THREE.Group();
    scene.add(this.group);
    world.meshes.push(this.group);
    this._buildTunnel();
    this._buildTrain();
    this._buildEntrances();
    this.ride = null;
  }

  /** Point at distance d along the line: { x, z, dx, dz } (dx, dz: the way it runs). */
  at(d) {
    const c = this.cum;
    d = Math.max(0, Math.min(c[c.length - 1], d));
    let i = 1;
    while (i < c.length - 1 && c[i] < d) i++;
    const a = this.pts[i - 1];
    const b = this.pts[i];
    const L = c[i] - c[i - 1] || 1;
    const t = (d - c[i - 1]) / L;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / L, dz: (b.z - a.z) / L };
  }

  /** The tunnel (seen from inside), platforms, lights and station names. */
  _buildTunnel() {
    const parts = [];
    const lights = [];
    const yaw = (dx, dz) => Math.atan2(-dx, -dz);
    // An open tube along local z: floor, ceiling and two walls (no ends, so you can see through).
    const tube = (x, z, r, w, h, L, hex) => {
      for (const g of [
        new THREE.BoxGeometry(w, 0.3, L).translate(0, -0.15, 0),
        new THREE.BoxGeometry(w, 0.3, L).translate(0, h, 0),
        new THREE.BoxGeometry(0.3, h, L).translate(-w / 2, h / 2, 0),
        new THREE.BoxGeometry(0.3, h, L).translate(w / 2, h / 2, 0),
      ]) parts.push(colour(g.rotateY(r).translate(x, this.y - 0.2, z), hex));
    };
    const total = this.cum[this.cum.length - 1];
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1];
      const b = this.pts[i];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / L;
      const dz = (b.z - a.z) / L;
      tube((a.x + b.x) / 2, (a.z + b.z) / 2, yaw(dx, dz), 10, 7.5, L + 1, 0x9a9ea3);
      // The guideway: a concrete beam and its running pads.
      parts.push(colour(new THREE.BoxGeometry(3.2, 0.6, L).rotateY(yaw(dx, dz)).translate((a.x + b.x) / 2, this.y + 0.1, (a.z + b.z) / 2), 0xc8c6c0));
    }
    // Lights along the ceiling every 12 m.
    for (let d = 0; d < total; d += 12) {
      const p = this.at(d);
      lights.push(colour(new THREE.BoxGeometry(0.5, 0.15, 4).rotateY(yaw(p.dx, p.dz)).translate(p.x, this.y + 7.1, p.z), 0xfff6d8));
    }
    // Stations: a wide, bright hall with a platform each side and the station's name.
    this.platforms = [];
    for (const s of this.stations) {
      const p = this.at(s.d);
      const r = yaw(p.dx, p.dz);
      tube(p.x, p.z, r, 26, 8, 70, 0xe6e2d6);
      // (Where the narrow tunnel meets the wide hall: the end walls round the tunnel's mouth.)
      for (const e2 of [-1, 1]) for (const side of [-1, 1]) parts.push(colour(new THREE.BoxGeometry(8, 8, 0.4).translate(side * 9, 0, 0).rotateY(r).translate(p.x + p.dx * e2 * 35, this.y + 3.5, p.z + p.dz * e2 * 35), 0xe6e2d6));
      for (const e of [-1, 1]) {
        const ox = -p.dz * e * 6.5;
        const oz = p.dx * e * 6.5;
        parts.push(colour(new THREE.BoxGeometry(7, 1.1, 64).rotateY(r).translate(p.x + ox, this.y + 0.55, p.z + oz), 0xb9b4a6));
        // Glass platform doors.
        parts.push(colour(new THREE.BoxGeometry(0.2, 2.4, 50).rotateY(r).translate(p.x - p.dz * e * 2.9, this.y + 2.3, p.z + p.dx * e * 2.9), 0x8fb6c9));
        for (let k = -30; k <= 30; k += 10) lights.push(colour(new THREE.BoxGeometry(5, 0.15, 1).rotateY(r).translate(p.x + ox + p.dx * k, this.y + 7.9, p.z + oz + p.dz * k), 0xffffff));
        // The name, on the wall behind each platform.
        const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 2), label(s.label));
        m.position.set(p.x - p.dz * e * 12.8, this.y + 4.4, p.z + p.dx * e * 12.8);
        m.rotation.y = r + (e > 0 ? -Math.PI / 2 : Math.PI / 2);
        this.group.add(m);
      }
      this.platforms.push(p);
    }
    const tunnel = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x6a6a6a }));
    this.group.add(tunnel);
    this.group.add(new THREE.Mesh(mergeGeometries(lights), new THREE.MeshBasicMaterial({ vertexColors: true })));
  }

  /** The train: two white cars with a blue stripe and big windows, facing -Z. */
  _buildTrain() {
    const parts = [];
    for (const z of [-6.5, 6.5]) {
      parts.push(colour(new THREE.BoxGeometry(2.9, 3.0, 12.4).translate(0, 1.9, z), LEGO.white));
      parts.push(colour(new THREE.BoxGeometry(2.95, 0.35, 12.45).translate(0, 1.0, z), 0x1d6fd8));
      parts.push(colour(new THREE.BoxGeometry(2.96, 1.1, 10.8).translate(0, 2.6, z), 0x22323f));
      parts.push(colour(new THREE.BoxGeometry(2.4, 0.3, 12).translate(0, 3.5, z), 0xd0d0d0));
    }
    parts.push(colour(new THREE.BoxGeometry(2.4, 1.0, 0.3).translate(0, 2.8, -12.75), 0x22323f)); // front window
    const train = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    train.visible = false;
    this.group.add(train);
    this.train = train;
  }

  /**
   * A way down at each station: a glass pavilion with a sign, on open ground beside the
   * building over the station (or a sign and an escalator inside the walk-in hall).
   */
  _buildEntrances() {
    const ap = this.ap;
    const plan = ap.plan;
    const parts = [];
    for (const s of this.stations) {
      const p = this.at(s.d);
      let e = null;
      // Under the walk-in terminal's building: the entrance is in its check-in hall.
      if (ap.tf && ap.data.walkin && ap.data.buildings[ap.data.walkin.b] && Math.hypot(s.x - ap.tf.x, s.z - ap.tf.z) < ap.tf.half + 400 && this._underWalkIn(s)) {
        const u = ap.tf.half - 12;
        const w = ap.termWorld(u, 6);
        e = { x: w.x, z: w.z, inside: true, u };
      } else {
        // The nearest open ground: rings out from the station.
        for (let rad = 10; rad < 300 && !e; rad += 10) {
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            const x = s.x + Math.cos(a) * rad;
            const z = s.z + Math.sin(a) * rad;
            if (plan.building(x, z) || plan.building(x + Math.cos(a) * 8, z + Math.sin(a) * 8) || this.world.hitsObstacle({ x, y: this.world.heightAt(x, z) + 2, z }, 6)) continue;
            e = { x: x + Math.cos(a) * 6, z: z + Math.sin(a) * 6, inside: false, face: a };
            break;
          }
        }
      }
      if (!e) e = { x: p.x, z: p.z, inside: false, face: 0 };
      e.y = e.inside ? ap.tf.y : this.world.heightAt(e.x, e.z);
      s.entrance = e;
      // The pavilion (outside) or an escalator well (inside).
      const r = e.inside ? ap.tf.rot : (e.face || 0);
      if (!e.inside) {
        parts.push(colour(new THREE.BoxGeometry(7, 0.4, 5).rotateY(r).translate(e.x, e.y + 3.6, e.z), 0x1d3f73));
        for (const [ox, oz] of [[-3.2, -2.2], [3.2, -2.2], [-3.2, 2.2], [3.2, 2.2]]) {
          const c = Math.cos(r);
          const sn = Math.sin(r);
          parts.push(colour(new THREE.CylinderGeometry(0.12, 0.12, 3.6, 6).translate(e.x + ox * c + oz * sn, e.y + 1.8, e.z - ox * sn + oz * c), LEGO.lightGray));
        }
      }
      parts.push(colour(new THREE.BoxGeometry(2.2, 0.3, 6).rotateY(r).translate(e.x, e.y + 0.15, e.z), 0x3b3e42)); // the escalator
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), label(`🚆 TRAIN`, '#1d3f73', '#ffffff', 256));
      sign.position.set(e.x, e.y + (e.inside ? 4.2 : 4.6), e.z);
      sign.rotation.y = r;
      this.group.add(sign);
      const sign2 = sign.clone();
      sign2.rotation.y = r + Math.PI;
      this.group.add(sign2);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true })));
  }

  _underWalkIn(s) {
    const ap = this.ap;
    const b = ap.data.buildings[ap.data.walkin.b];
    if (!b) return false;
    const f = b.all;
    let inside = false;
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      if (f[i + 1] > s.z !== f[j + 1] > s.z && s.x < ((f[j] - f[i]) * (s.z - f[i + 1])) / (f[j + 1] - f[i + 1]) + f[i]) inside = !inside;
    }
    return inside;
  }

  /** The station whose entrance is within reach of (x, z), or null. */
  entranceNear(x, z, reach = 6) {
    return this.stations.find((s) => Math.hypot(s.entrance.x - x, s.entrance.z - z) < reach) || null;
  }

  /** Get on at station s: the train arrives, then heads for the far end of the line. */
  board(s) {
    const i = this.stations.indexOf(s);
    const dir = i < this.stations.length / 2 ? 1 : -1;
    this.ride = { d: s.d, dir, stop: i, wait: DWELL * 0.6, next: null, offered: false };
    this.train.visible = true;
    this._place();
  }

  /** Each frame of a ride. Returns { arrived: station } at a stop, { left: true } as it pulls away. */
  update(dt) {
    const r = this.ride;
    if (!r) return null;
    let ev = null;
    if (r.wait > 0) {
      r.wait -= dt;
      if (r.wait <= 0) {
        // Doors close: off to the next station (turning back at an end).
        let n = r.stop + r.dir;
        if (n < 0 || n >= this.stations.length) {
          r.dir = -r.dir;
          n = r.stop + r.dir;
        }
        r.next = n;
        ev = { left: true, next: this.stations[n] };
      }
    } else if (r.next !== null) {
      const goal = this.stations[r.next].d;
      const left = goal - r.d;
      const v = Math.min(SPEED, Math.abs(left) * 0.8 + 2);
      const step = Math.sign(left) * Math.min(Math.abs(left), v * dt);
      r.d += step;
      if (Math.abs(goal - r.d) < 0.05) {
        r.d = goal;
        r.stop = r.next;
        r.next = null;
        r.wait = DWELL;
        ev = { arrived: this.stations[r.stop] };
      }
    }
    this._place();
    return ev;
  }

  _place() {
    const r = this.ride;
    const p = this.at(r.d);
    const dx = p.dx * (r.dir || 1);
    const dz = p.dz * (r.dir || 1);
    this.train.position.set(p.x, this.y + 0.4, p.z);
    this.train.rotation.y = Math.atan2(-dx, -dz);
    this.cam = { x: p.x + dx * 13.4, y: this.y + 2.9, z: p.z + dz * 13.4, lx: p.x + dx * 60, lz: p.z + dz * 60 }; // (the front window)
  }

  /** Stop riding: the train goes; the station you're at. */
  leave() {
    const s = this.ride ? this.stations[this.ride.stop] : null;
    this.ride = null;
    this.train.visible = false;
    return s;
  }

  /** At a stop with the doors open? */
  get atStop() {
    return !!this.ride && this.ride.wait > 0 && this.ride.next === null;
  }

  dispose() {
    this.scene.remove(this.group);
  }
}
