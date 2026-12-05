import * as THREE from 'three';
import { legoMaterial, isLego } from './lego.js';
import { createBoosters } from './boosters.js';
import { vehicleLights } from './vehlights.js';

// More of the Bat-family's vehicles, with the Batmobile's three forms (car,
// flying car, robot): Robin's red car, Redbird, and Batgirl's purple
// motorcycle, Bibi. Same controls and the same interface as the Batmobile
// (batmobile.js: the car drives with CarDrive, the flying car flies with the
// plane's model and jet thrust, setFlight(u) moves between them, roll() turns
// the wheels). Their robots are Robin and Batgirl, with capes (robot.js).
// Built from bricks in the Lego look and smooth in the realistic one. Nose
// toward -Z, like the other vehicles.

export const REDBIRD_ACCENT = 0xf5c518; // Redbird's yellow: the part that takes a paint job
export const BIBI_ACCENT = 0xf2b632; // Bibi's gold
const TYRE = 0x141518;

/** The shared parts: materials, boxes, side profiles, the jet exhaust, boosters, wings and the form change. */
function kit(group) {
  const lego = isLego();
  const mats = {};
  const mat = (hex, o = {}) => (mats[`${hex}${o.transparent ? 't' : ''}`] ||= legoMaterial({ color: hex, studs: 0.8, ...o }));
  const parts = [];
  const box = (w, h, d, hex, x, y, z, parent = group) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(hex));
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    parts.push({ pos: m.position.clone(), size: new THREE.Vector3(w, h, d), color: hex });
    return m;
  };
  /** A side profile (points [z, y]) extruded across the width w, centred. */
  const profile = (pts, w, hex, parent = group, bevel = lego ? 0 : 0.1) => {
    const s = new THREE.Shape();
    pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.05, w - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
    g.rotateY(-Math.PI / 2);
    g.translate(w / 2 - bevel, 0, 0);
    const m = new THREE.Mesh(g, hex.isMaterial ? hex : mat(hex));
    m.castShadow = true;
    parent.add(m);
    parts.push({ pos: new THREE.Vector3(0, 0.5, (pts[0][0] + pts[pts.length - 1][0]) / 2), size: new THREE.Vector3(w, 1, 2), color: hex.isMaterial ? 0x333333 : hex });
    return m;
  };
  const glass = (hex) => new THREE.MeshPhongMaterial({ color: hex, transparent: true, opacity: 0.85, shininess: 120 });
  /** A wheel that rolls (spin) on a mount that steers or folds flat to fly. */
  const wheel = (x, y, z, r, w, hub, parent = group) => {
    const mount = new THREE.Group();
    mount.position.set(x, y, z);
    parent.add(mount);
    const spin = new THREE.Group();
    mount.add(spin);
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, lego ? 16 : 24).rotateZ(Math.PI / 2), mat(TYRE));
    tyre.castShadow = true;
    spin.add(tyre);
    spin.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.05, 12).rotateZ(Math.PI / 2), mat(hub)));
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.09, r * 0.85), mat(0x1b1d20));
      spoke.rotation.x = (i * Math.PI) / 3;
      spin.add(spoke);
    }
    return { mount, spin, r, sx: Math.sign(x), front: z < 0, x0: x, y0: y };
  };
  /** The jet exhaust at the back, with a flame that grows with the throttle. */
  const exhaust = (x, y, z, r, parent = group) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.2, 0.6, 16).rotateX(Math.PI / 2), mat(0x3b4048));
    nozzle.position.set(x, y, z);
    parent.add(nozzle);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 16), new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
    disc.position.set(x, y, z + 0.31);
    parent.add(disc);
    const geo = new THREE.ConeGeometry(1, 1, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const flame = new THREE.Group();
    flame.position.set(x, y, z + 0.3);
    const fo = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }));
    const fi = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.add(fo, fi);
    parent.add(flame);
    return (power, turbo, t) => {
      const flick = 1 + 0.12 * Math.sin(t * 41) + 0.06 * Math.sin(t * 97);
      const len = (0.35 + 2.3 * power) * (1 + 0.6 * (turbo - 1)) * flick;
      flame.visible = power > 0.02;
      fo.scale.set(r * 0.8, r * 0.8, len);
      fi.scale.set(r * 0.4, r * 0.4, len * 0.6);
    };
  };
  /** A wing on each side: tucked along the side as a car, swung out to fly. pts: the wing's outline (x across for the right wing, z back). */
  const wings = (x, y, z, pts, hex, edge, parent = group) => [-1, 1].map((sx) => {
    const piv = new THREE.Group();
    piv.position.set(sx * x, y, z);
    parent.add(piv);
    const s = new THREE.Shape();
    pts.forEach(([px, pz], i) => (i ? s.lineTo(sx * px, pz) : s.moveTo(sx * px, pz)));
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false });
    g.rotateX(Math.PI / 2); // lying flat: shape X across, shape Y back along +Z
    const w = new THREE.Mesh(g, mat(hex));
    w.castShadow = true;
    piv.add(w);
    const tip = pts.reduce((a, p) => (p[0] > a[0] ? p : a));
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.8), mat(edge));
    e.position.set(sx * tip[0], 0, tip[1]);
    piv.add(e);
    const ail = new THREE.Group(); // (moves with the stick)
    ail.position.set(sx * tip[0] * 0.55, 0, Math.max(...pts.map((p) => p[1])));
    const flap = new THREE.Mesh(new THREE.BoxGeometry(tip[0] * 0.5, 0.08, 0.35), mat(0x3b4048));
    flap.position.z = 0.17;
    ail.add(flap);
    piv.add(ail);
    return { piv, sx, ail };
  });
  return { lego, mat, parts, box, profile, glass, wheel, exhaust, wings };
}

/** What both vehicles return: the Batmobile's interface. */
function finish({ group, kind, mat, parts, wingList, wheelList, fold, thrust, boostAt, roll, canopy, extraHide = [], eye, gear, radius, thrustMul, lamps }) {
  const boost = createBoosters(group, mat, boostAt);
  let form = 0;
  const setFlight = (u) => {
    form = THREE.MathUtils.clamp(u, 0, 1);
    const e = form * form * (3 - 2 * form);
    for (const w of wingList) {
      w.piv.rotation.y = -w.sx * (1 - e) * 1.25; // tucked back along the side
      w.piv.scale.setScalar(0.25 + 0.75 * e);
      w.piv.visible = e > 0.02;
    }
    for (const g of wheelList) fold(g, e);
    const nav = group.getObjectByName('navLights');
    if (nav) nav.visible = form > 0.5; // aircraft lights only when flying
  };
  setFlight(0);
  const l = vehicleLights(lamps); // head and tail lights at night
  if (l) group.add(l);
  return {
    group,
    kind,
    batmobile: true, // (the three forms, car controls and everything else the Batmobile has)
    carName: kind === 'bibi' ? 'Bibi' : 'Redbird',
    jet: true,
    level: true,
    noProp: true,
    thrustMul,
    setFlight,
    get flightForm() { return form; },
    roll: (along, steer, dt) => roll(along, steer, dt, form),
    updateThrust: thrust,
    updateBoosters: (level, turbo, power, t) => {
      boost(level, turbo, power, t);
      thrust(power, level > 0.5 ? turbo : 1, t);
    },
    floats: new THREE.Group(), // (no floats: it can't land on water)
    wheels: [],
    controls: { ailerons: wingList.map((w) => w.ail), elevator: new THREE.Group(), rudder: new THREE.Group() },
    parts,
    cockpitHidden: [canopy, ...extraHide].filter(Boolean),
    cockpitEye: eye,
    gearHeight: gear,
    radius,
  };
}

// ------------------------------------------------------------------ Redbird
// Robin's car: small, quick and red, with a pointed beak of a nose, a dark
// bubble canopy, yellow and green trim, a yellow "R" badge on the hood, green
// wheel hubs and a bird-tail spoiler. To fly, red wings with yellow tips swing
// out like a bird's.
const RED = 0xd7261e;
const RED_DARK = 0x8f1712;
const GREEN = 0x2a8f3a;

export function createRedbird() {
  const g = new THREE.Group();
  const k = kit(g);
  const { box, profile, mat } = k;
  const GEAR = 0.6;
  // Body: a pointed beak at the front, rounded back.
  profile([[-3.9, 0.15], [-3.9, 0.3], [-2.2, 0.75], [-0.6, 0.95], [1.4, 1.0], [3.0, 0.9], [3.5, 0.55], [3.5, 0.15]], 2.6, RED);
  box(2.75, 0.25, 7.0, RED_DARK, 0, 0.1, -0.2); // underbody
  // The beak: a yellow wedge at the nose.
  const beak = profile([[-4.6, 0.25], [-3.8, 0.3], [-3.8, 0.55], [-4.6, 0.32]], 1.2, REDBIRD_ACCENT);
  // Canopy: a dark bubble set back like a bird's head.
  const canopy = profile([[-0.9, 0.9], [0.0, 1.62], [1.3, 1.62], [2.0, 0.95]], 1.7, k.glass(0x1d2a33));
  // Yellow and green stripes down each side; a green belly line.
  for (const sx of [-1, 1]) {
    box(0.08, 0.14, 5.6, REDBIRD_ACCENT, sx * 1.32, 0.66, -0.3);
    box(0.08, 0.1, 5.0, GREEN, sx * 1.32, 0.45, -0.1);
  }
  // The "R" badge on the hood: a yellow disc with a red R.
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x2 = c.getContext('2d');
  x2.fillStyle = '#f5c518';
  x2.beginPath();
  x2.arc(32, 32, 31, 0, Math.PI * 2);
  x2.fill();
  x2.fillStyle = '#c3141c';
  x2.font = 'bold 44px sans-serif';
  x2.textAlign = 'center';
  x2.fillText('R', 32, 47);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(c) }));
  badge.rotation.x = -Math.PI / 2 + 0.25;
  badge.position.set(0, 0.84, -1.7);
  g.add(badge);
  // Bird-tail spoiler: a yellow blade on two red posts, with green tips.
  for (const sx of [-1, 1]) box(0.16, 0.45, 0.3, RED, sx * 0.8, 1.15, 2.9);
  box(2.4, 0.12, 0.7, REDBIRD_ACCENT, 0, 1.42, 3.0);
  for (const sx of [-1, 1]) box(0.14, 0.4, 0.75, GREEN, sx * 1.22, 1.5, 3.05);
  // Lamps (the night glow comes from vehlights).
  for (const sx of [-1, 1]) {
    box(0.5, 0.14, 0.08, 0xfff4c8, sx * 0.8, 0.45, -3.92);
    box(0.45, 0.16, 0.08, 0xd81b1b, sx * 0.9, 0.55, 3.52);
  }
  if (k.lego) box(1.6, 0.18, 1.4, RED, 0, 0.98, 2.0); // a stepped plate on the rear deck
  const wheelList = [[-1.25, -2.25], [1.25, -2.25], [-1.25, 2.3], [1.25, 2.3]].map(([x, z]) => k.wheel(x, 0, z, 0.6, 0.6, GREEN));
  const wingList = k.wings(1.2, 0.55, 0.2, [[0, -1.2], [3.6, 0.3], [3.9, 1.0], [3.4, 1.3], [0, 1.5]], RED, REDBIRD_ACCENT);
  const thrust = k.exhaust(0, 0.55, 3.55, 0.36);
  thrust(0, 1, 0);
  return finish({
    group: g, kind: 'redbird', mat, parts: k.parts, wingList, wheelList, thrust, canopy, extraHide: [badge, beak],
    fold: (w, e) => {
      w.mount.rotation.z = w.sx * e * (Math.PI / 2); // tyres turn flat to fly
      w.mount.position.y = e * 0.3;
      w.mount.position.x = w.sx * (1.25 - 0.4 * e);
    },
    roll: (along, steer, dt, form) => {
      for (const w of wheelList) {
        w.spin.rotation.x -= (along * dt) / w.r;
        if (w.front) w.mount.rotation.y = form < 0.5 ? steer : 0;
      }
    },
    boostAt: { x: 0.85, y: 0.45, z: 2.9, scale: 0.65 },
    eye: new THREE.Vector3(0, 1.25, 0.3), // low in the cockpit, looking down the beak
    gear: GEAR,
    radius: 3.6,
    thrustMul: 2.5,
    lamps: 'redbird',
  });
}

// ------------------------------------------------------------------ Bibi
// Batgirl's motorcycle: purple and sleek on two fat wheels with gold hubs, a
// front fairing with two pointed bat ears, a gold bat emblem, a dark windscreen,
// a long seat and a jet exhaust under the tail. It leans into turns. To fly,
// purple bat wings swing out from under the seat.
const PURPLE = 0x6a3fb5;
const PURPLE_DARK = 0x2c1f4a;

export function createBibi() {
  const g = new THREE.Group();
  const lean = new THREE.Group(); // the whole bike tips into turns around its wheels' contact line
  g.add(lean);
  const k = kit(lean);
  const { box, profile, mat } = k;
  const GEAR = 0.62;
  // The body from the side: a low nose fairing, the tank, the seat, the tail.
  profile([[-2.3, 0.35], [-2.35, 0.75], [-1.6, 1.35], [-0.6, 1.25], [0.3, 1.0], [1.4, 1.05], [2.3, 1.15], [2.45, 0.8], [1.6, 0.45], [-1.4, 0.4]], 0.85, PURPLE, lean);
  box(0.95, 0.3, 3.4, PURPLE_DARK, 0, 0.45, 0, lean); // frame
  box(0.75, 0.16, 1.6, 0x1b1d20, 0, 1.12, 0.85, lean); // seat
  // The front fairing: a wide cowl with two bat ears.
  const cowl = new THREE.Group();
  cowl.position.set(0, 1.0, -1.9);
  lean.add(cowl);
  box(1.4, 0.75, 0.5, PURPLE, 0, 0.1, 0, cowl);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 4), mat(PURPLE));
    ear.position.set(sx * 0.45, 0.72, 0.05);
    ear.castShadow = true;
    cowl.add(ear);
  }
  const screen = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.5, 0.08), k.glass(0x1d1a33));
  screen.position.set(0, 0.55, 0.25);
  screen.rotation.x = -0.5;
  cowl.add(screen);
  box(0.6, 0.16, 0.08, 0xfff4c8, 0, -0.05, -0.27, cowl); // headlamp
  // The gold bat emblem on the cowl.
  const emb = new THREE.Group();
  emb.position.set(0, 0.25, -0.27);
  cowl.add(emb);
  const oval = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 20).rotateX(Math.PI / 2), mat(BIBI_ACCENT));
  oval.scale.set(1.5, 0.8, 1);
  emb.add(oval);
  const bat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.07), mat(PURPLE_DARK));
  bat.position.z = -0.03;
  emb.add(bat);
  // Gold trim lines and the handlebars.
  for (const sx of [-1, 1]) {
    box(0.06, 0.08, 2.6, BIBI_ACCENT, sx * 0.44, 0.85, 0.2, lean);
    box(0.5, 0.1, 0.1, 0x3b4048, sx * 0.45, 1.45, -1.35, lean);
  }
  box(0.4, 0.14, 0.08, 0xd81b1b, 0, 0.95, 2.47, lean); // tail lamp
  const wheelList = [[0, -1.75], [0, 1.75]].map(([x, z]) => k.wheel(x, 0, z, 0.62, 0.42, BIBI_ACCENT, lean));
  // Fork and swingarm.
  box(0.12, 0.9, 0.12, 0x9aa0a6, 0.25, 0.55, -1.75, lean);
  box(0.12, 0.9, 0.12, 0x9aa0a6, -0.25, 0.55, -1.75, lean);
  box(0.6, 0.14, 1.6, PURPLE_DARK, 0, 0.35, 1.0, lean);
  const wingList = k.wings(0.45, 0.75, 0.4, [[0, -0.8], [3.3, 0.2], [3.6, 0.9], [2.6, 0.7], [2.0, 1.3], [1.2, 0.9], [0, 1.2]], PURPLE, BIBI_ACCENT, lean);
  const thrust = k.exhaust(0, 0.6, 2.5, 0.25, lean);
  thrust(0, 1, 0);
  let tilt = 0;
  return finish({
    group: g, kind: 'bibi', mat, parts: k.parts, wingList, wheelList, thrust, canopy: screen, extraHide: [cowl],
    fold: (w, e) => {
      w.mount.rotation.z = e * (Math.PI / 2); // tyres turn flat under the bike to fly
      w.mount.position.y = e * 0.35;
    },
    roll: (along, steer, dt, form) => {
      for (const w of wheelList) {
        w.spin.rotation.x -= (along * dt) / w.r;
        if (w.front) w.mount.rotation.y = form < 0.5 ? steer * 0.6 : 0;
      }
      // Lean into the turn with speed (car form only).
      const want = form < 0.5 ? THREE.MathUtils.clamp(steer * Math.min(1, Math.abs(along) / 15) * 0.9, -0.5, 0.5) : 0;
      tilt += (want - tilt) * (1 - Math.exp(-dt * 6));
      lean.rotation.z = tilt;
    },
    boostAt: { x: 0.55, y: 0.5, z: 1.9, scale: 0.55 },
    eye: new THREE.Vector3(0, 1.85, 0.6), // sitting on the seat, looking over the cowl
    gear: GEAR,
    radius: 2.6,
    thrustMul: 2.4,
    lamps: 'bibi',
  });
}
