import * as THREE from 'three';
import { LEGO, legoMaterial, isLego, NIGHT } from './lego.js';

// Plan 10 part D: a twin-engine airliner in Lego bricks, "Lego Sky Air" (a made-up
// airline). About 34 m long with a 30 m wingspan (a little smaller than a real one,
// so it fits the runways). White body, a coloured tail, cabin windows that glow at
// night, engines with spinning fans, wheels that fold away, moving flaps, rudder,
// elevators and ailerons. Faces -Z; the wheels touch the ground at y = -gearHeight.

export const AIRLINER_TAIL = 0x1d6fd8; // the paint (the tail and the cheat line)
const GEAR = 3.2;

/** The airliner's own flying feel (Flight reads these in place of its defaults). */
export const AIRLINER_TUNE = {
  thrust: 4.2, drag: 0.00025, stall: 50, liftRamp: 12, rotate: 58,
  maxBank: THREE.MathUtils.degToRad(35), maxPitch: THREE.MathUtils.degToRad(20),
  rate: 0.5, steer: 0.35, brake: 8, noBarrel: true, slowGrass: true,
};

export function createAirliner({ tail = AIRLINER_TAIL } = {}) {
  const real = !isLego();
  const group = new THREE.Group();
  const parts = [];
  const mats = {};
  const mat = (hex) => (mats[hex] ||= legoMaterial({ color: hex, studs: real ? 0 : 0.8 }));
  // Debris pieces for a crash: { pos, size, colour } of the bigger parts.
  const add = (geo, hex, parent = group) => {
    const m = new THREE.Mesh(geo, mat(hex));
    m.castShadow = true;
    parent.add(m);
    geo.computeBoundingBox();
    const b = geo.boundingBox;
    const size = b.getSize(new THREE.Vector3());
    if (parent === group && size.x * size.y * size.z > 0.5 && parts.length < 24) parts.push({ pos: b.getCenter(new THREE.Vector3()), size: size.multiplyScalar(0.5), color: hex });
    return m;
  };
  const seg = real ? 24 : 12;
  // Fuselage: a long tube, a rounded nose, a tapered tail cone.
  add(new THREE.CylinderGeometry(1.95, 1.95, 24, seg).rotateX(Math.PI / 2).translate(0, 0, -1), LEGO.white);
  add(new THREE.SphereGeometry(1.95, seg, seg, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.95, 2.1).translate(0, -0.05, -13), LEGO.white);
  add(new THREE.CylinderGeometry(1.95, 0.45, 8, seg).rotateX(Math.PI / 2).translate(0, 0.55, 15).rotateX(0), LEGO.white);
  // Belly and a cheat line in the airline's colour.
  add(new THREE.BoxGeometry(3.0, 0.5, 22).translate(0, -1.75, -1), LEGO.lightGray);
  add(new THREE.BoxGeometry(3.96, 0.3, 26).translate(0, -0.55, -1.5), tail);
  // Cockpit windows.
  add(new THREE.BoxGeometry(2.6, 0.55, 1.2).translate(0, 0.75, -14.4).rotateX(-0.25), 0x1b2a34);
  // Cabin windows: a strip each side that glows at night.
  const winMat = new THREE.MeshLambertMaterial({ color: 0x22323f, emissive: 0xffe6a8, emissiveIntensity: 0 });
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.38, 21), winMat);
    w.position.set(sx * 1.95, 0.45, -1.5);
    group.add(w);
  }
  // Doors (front left, where the jet bridge docks).
  add(new THREE.BoxGeometry(0.06, 1.8, 0.9).translate(-1.96, 0.1, -10.5), LEGO.lightGray);
  // Wings: swept, from the belly, with winglets.
  // (A mirrored outline per side: mirroring the geometry would turn its faces inside out.)
  const flat = (pts, sx, depth) => {
    const sh = new THREE.Shape();
    const q = sx < 0 ? pts.map(([x, y]) => [-x, y]).reverse() : pts;
    q.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }).rotateX(Math.PI / 2); // shape (x, y) -> (x, z), thickness down
  };
  const wings = [];
  for (const sx of [-1, 1]) {
    const g = flat([[0, -3.2], [15, 3.8], [15, 5.2], [0, 3.4]], sx, 0.32);
    const m = add(g.translate(0, -0.9, 1), LEGO.white);
    wings.push(m);
    add(new THREE.BoxGeometry(0.2, 1.6, 1.2).translate(sx * 15, -0.1, 5.4), tail); // winglet
  }
  // Flaps and ailerons (they move).
  const flaps = [];
  const ailerons = [];
  for (const sx of [-1, 1]) {
    const f = new THREE.Group();
    f.position.set(sx * 4.6, -1.15, 5.2);
    add(new THREE.BoxGeometry(6, 0.16, 1.2).translate(0, 0, 0.6), LEGO.lightGray, f);
    group.add(f);
    flaps.push(f);
    const a = new THREE.Group();
    a.position.set(sx * 11.5, -1.0, 7.0);
    a.rotation.y = -sx * 0.43;
    add(new THREE.BoxGeometry(4, 0.14, 0.9).translate(0, 0, 0.45), LEGO.lightGray, a);
    group.add(a);
    ailerons.push({ g: a, sx });
  }
  // Engines under the wings, with fans that spin.
  const fans = [];
  for (const sx of [-1, 1]) {
    const x = sx * 5.6;
    add(new THREE.CylinderGeometry(1.05, 0.85, 4.2, seg).rotateX(Math.PI / 2).translate(x, -1.85, -0.6), LEGO.lightGray);
    add(new THREE.CylinderGeometry(1.08, 1.08, 0.5, seg).rotateX(Math.PI / 2).translate(x, -1.85, -2.6), tail);
    add(new THREE.BoxGeometry(0.3, 0.9, 2.2).translate(x, -0.95, -0.2), LEGO.lightGray); // pylon
    const fan = new THREE.Group();
    fan.position.set(x, -1.85, -2.72);
    const fanMat = mat(0x2b2f33);
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.22, 0.06), fanMat);
      b.rotation.z = (k * Math.PI) / 3;
      fan.add(b);
    }
    fan.add(new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 10).rotateX(-Math.PI / 2), mat(LEGO.white)));
    group.add(fan);
    fans.push(fan);
  }
  // Tail: a tall fin in the airline's colour with its logo (a white stripe), stabilizers, rudder, elevators.
  const fin = new THREE.Shape();
  fin.moveTo(0, 0);
  fin.lineTo(4.6, 0);
  fin.lineTo(5.6, 6.2);
  fin.lineTo(3.8, 6.2);
  fin.closePath();
  const finGeo = new THREE.ExtrudeGeometry(fin, { depth: 0.35, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.17, 1.2, 12.6);
  add(finGeo, tail);
  add(new THREE.BoxGeometry(0.4, 0.6, 2.4).translate(0, 4.6, 15.6).rotateX(0), LEGO.white);
  const rudder = new THREE.Group();
  rudder.position.set(0, 1.4, 17.2);
  add(new THREE.BoxGeometry(0.3, 5.6, 1.1).translate(0, 2.8, 0.55), tail, rudder);
  group.add(rudder);
  const elevators = [];
  for (const sx of [-1, 1]) {
    add(flat([[0, -1.4], [5.8, 1.2], [5.8, 2.2], [0, 1.6]], sx, 0.22).translate(0, 0.9, 14.6), LEGO.white);
    const e = new THREE.Group();
    e.position.set(sx * 3.2, 0.82, 16.4);
    add(new THREE.BoxGeometry(4, 0.14, 0.7).translate(0, 0, 0.35), LEGO.lightGray, e);
    group.add(e);
    elevators.push(e);
  }
  if (!real) {
    // Studs along the top of the fuselage.
    for (let z = -11; z <= 10; z += 1.6) add(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 10).translate(0, 2.02, z), LEGO.white);
  }
  // Landing gear: nose wheel and two main legs (fold up into the body after takeoff).
  const gear = [];
  const wheels = [];
  const tyre = mat(0x1b1b1b);
  const strut = mat(LEGO.lightGray);
  const leg = (x, z, n) => {
    const g = new THREE.Group();
    g.position.set(x, -1.7, z);
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 8).translate(0, -0.55, 0), strut);
    g.add(s);
    for (let k = 0; k < n; k++) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.34, 14).rotateZ(Math.PI / 2), tyre);
      w.position.set(n > 1 ? (k - (n - 1) / 2) * 0.5 : 0, -1.08, 0);
      w.castShadow = true;
      g.add(w);
      wheels.push(w);
    }
    group.add(g);
    gear.push(g);
  };
  leg(0, -11.5, 2);
  leg(-2.6, 1.6, 2);
  leg(2.6, 1.6, 2);
  // Spoilers on top of the wings (pop up when braking on the ground).
  const spoilers = [];
  for (const sx of [-1, 1]) {
    const sp = new THREE.Group();
    sp.position.set(sx * 7.5, -0.55, 3.6);
    sp.rotation.y = -sx * 0.43;
    add(new THREE.BoxGeometry(4.5, 0.08, 0.9).translate(0, 0, 0.45), LEGO.lightGray, sp);
    group.add(sp);
    spoilers.push(sp);
  }

  const floats = new THREE.Group(); // (none: an airliner can't land on water)
  floats.visible = false;
  group.add(floats);
  let gearOut = 1;
  let gearWant = 1;
  function animate(flight, dt) {
    const spin = 8 + flight.throttle * 40;
    for (const f of fans) f.rotation.z += spin * dt;
    // Wheels up above 30 m (after takeoff), down again below 150 m when slow, or on the ground.
    const agl = flight.pos.y - GEAR - flight.world.heightAt(flight.pos.x, flight.pos.z);
    if (flight.onGround) gearWant = 1;
    else if (agl > 30 && gearWant === 1 && flight.speed > 52) gearWant = 0;
    else if (agl < 120 && flight.speed < 75 && flight.verticalSpeed < -1 && gearWant === 0) gearWant = 1; // (coming down to land)
    gearOut += Math.sign(gearWant - gearOut) * Math.min(Math.abs(gearWant - gearOut), dt * 0.5);
    for (const g of gear) {
      g.rotation.x = (1 - gearOut) * (Math.PI / 2) * (g.position.z < 0 ? -1 : 1);
      g.visible = gearOut > 0.02;
    }
    const c = flight.ctrl || { pitch: 0, roll: 0, yaw: 0 };
    for (const e of elevators) e.rotation.x = -c.pitch * 0.35;
    rudder.rotation.y = -c.yaw * 0.4;
    for (const a of ailerons) a.g.rotation.x = c.roll * 0.35 * a.sx;
    // Flaps out at low speed, spoilers up when braking on the ground.
    const flap = flight.speed < 85 ? 0.45 : 0.05;
    for (const f of flaps) f.rotation.x += (flap - f.rotation.x) * Math.min(1, dt * 1.5);
    const sp = flight.onGround && flight.braking ? -0.8 : 0;
    for (const s of spoilers) s.rotation.x += (sp - s.rotation.x) * Math.min(1, dt * 4);
    winMat.emissiveIntensity = NIGHT.value * 0.9;
  }

  return {
    group,
    kind: 'airliner',
    airliner: true,
    tail, // (the airline's colour)
    jet: true, // jet engine sound
    level: true, // sits level on its nose wheel
    noProp: true,
    noBarrel: true,
    floats,
    parts,
    wheels: [],
    gear,
    animate,
    updateBoosters: () => {},
    setGear: (out) => {
      gearOut = gearWant = out ? 1 : 0;
    },
    get gearOut() {
      return gearOut;
    },
    tune: AIRLINER_TUNE,
    cockpitHidden: [],
    cockpitEye: new THREE.Vector3(-0.5, 0.9, -13.6),
    camK: 2.6,
    gearHeight: GEAR,
    radius: 14,
  };
}
