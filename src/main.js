import * as THREE from 'three';
import { World } from './world.js';
import { createLegoPlane, GROUND_TILT, MAIN_CONTACT } from './airplane.js';
import { createGhostSpiderHeli, HeliFlight } from './heli.js';
import { createPassengerJet, JET_ACCENT } from './jet.js';
import { createBatmobile, BAT_ACCENT } from './batmobile.js';
import { createRedbird, createBibi, REDBIRD_ACCENT, BIBI_ACCENT } from './batwheels.js';
import { createHotAirBalloon, BalloonFlight, BALLOON_YELLOW } from './balloon.js';
import { createAirliner, AIRLINER_TAIL } from './airliner.js';
import { CarDrive } from './cardrive.js';
import { GoogleWorld } from './google3d.js';
import { setLook, NIGHT } from './lego.js';
import { Flight } from './flight.js';
import { Input } from './input.js';
import { EngineSound, SONGS } from './sound.js';
import { legoMaterial } from './lego.js';
import { RemoteLink } from './remote.js';
import { Traffic } from './traffic.js';
import { Multiplayer, randomRoomCode } from './multiplayer.js';
import { BeerRun } from './beerrun.js';
import { createRobot, RobotWalk } from './robot.js';
import { Props } from './props.js';
import { Rampage, ROBOT_SIZES, sizeName } from './rampage.js';
import { RingRace, RampageGame } from './games.js';
import { PottyTime } from './pottytime.js';
import { ColliderView } from './colliderview.js';
import { NightLights } from './nightlights.js';
import { addNavLights, updateNavLights, parkedPlaneSpec, parkedHeliSpec } from './navlights.js';
import { vehicleLights, addRideLights, setVehicleLightsNight, GrownLights, emergencyLights, updateEmergencyLights, EmergencyProps, lightsOn } from './vehlights.js';
import { vehicleInfo } from './vehicles.js';
import { Dashboard } from './dashboard.js';
import { PadNav, pad as padGlyph, isPsg1, isPsg1Pad, enablePsg1 } from './psg1.js';
const pad = padGlyph;
import { wsUrl, SITE, SERVER_OK } from './server.js';
import { SquidPlay, SquidHunt } from './squidplay.js';
import { Melons, MELON_COOLDOWN } from './melon.js';
import { nearestShore } from './squid.js';
import { SplitScreen, SPLIT_CHILD } from './splitscreen.js';
import { AirportTrip } from './trip.js';
import { AirportTrain } from './train.js';

const $ = (id) => document.getElementById(id);
const SKY = 0x9fd0ff;

// ------------------------------------------------------------------ settings
// City, vehicle and look come from the URL (?city=&vehicle=&look=) or the last
// choice on this device. Changing one in the menu rebuilds the preview in place.
const CITIES = {
  spartanburg: 'Spartanburg, SC', fortcollins: 'Fort Collins, CO', carbondale: 'Carbondale–Marble, CO',
  denver: 'Denver, CO', stlouis: 'St. Louis, MO',
  sanfrancisco: 'San Francisco, CA', hongkong: 'Hong Kong & Shenzhen', tokyo: 'Tokyo, Japan', singapore: 'Singapore',
};
// (The Batmobile's name is someone else's brand, like LEGO and Ghost-Spider: it lives only here, to be easy to change.)
const VEHICLE_NAMES = { plane: 'Bush Plane', heli: 'Ghost-Spider Copter', jet: 'Passenger Shuttle', bat: 'Batmobile', redbird: "Redbird (Robin's car)", bibi: "Bibi (Batgirl's motorcycle)", balloon: 'Hot Air Balloon', airliner: 'Lego Sky Air jet' };
const VEHICLE_SHORT = { plane: 'plane', heli: 'copter', jet: 'shuttle', bat: 'Batmobile', redbird: 'Redbird', bibi: 'Bibi', balloon: 'balloon', airliner: 'airliner' }; // "your ..."
const VEHICLE_ICON = { plane: '✈️', heli: '🕷️', jet: '🛫', bat: '🦇', redbird: '🐦', bibi: '🏍️', balloon: '🎈', airliner: '🛬' };
/** A fresh model of one of your own vehicles: 'plane', 'heli', 'jet', 'bat' or 'balloon'. */
const createOwnModel = (kind) => (kind === 'airliner' ? createAirliner({ tail: airlinerTail }) : kind === 'heli' ? createGhostSpiderHeli() : kind === 'jet' ? createPassengerJet() : kind === 'bat' ? createBatmobile() : kind === 'redbird' ? createRedbird() : kind === 'bibi' ? createBibi() : kind === 'balloon' ? createHotAirBalloon() : createLegoPlane());
// The airliner's tail colour: blue (Lego Sky Air, the one from the vehicle menu), or the
// colours of the jet you climbed into at a stand.
const JET_TAILS = { jetliner: 0xc91a09, jetliner2: 0x237841, jetliner3: 0xfe8a18 };
let airlinerTail = AIRLINER_TAIL;
const ownKind = (v) => (v === 'heli' || v === 'jet' || v === 'bat' || v === 'redbird' || v === 'bibi' || v === 'balloon' || v === 'airliner' ? v : 'plane');
/** The Bat-family vehicles: car, flying car and robot on the transform button. */
const BAT_FAMILY = new Set(['bat', 'redbird', 'bibi']);
/** Vehicles flown with the copter's controls (lift up and down, level camera): the copter and the balloon. */
const liftKind = (v) => v === 'heli' || v === 'balloon';
/**
 * The flight model for a fresh vehicle model. The Batmobile has two (model.flights):
 * the car (CarDrive) and the flying car (Flight); it starts as the car.
 */
function newFlight(model, kind) {
  if (kind === 'heli') return new HeliFlight(world, model);
  if (kind === 'balloon') return new BalloonFlight(world, model);
  const fly = new Flight(world, model);
  if (!BAT_FAMILY.has(kind)) return fly;
  model.flights = { fly, car: new CarDrive(world, model) };
  return model.flights.car;
}
const LOOK_NAMES = { lego: 'Lego', real: 'Realistic', google: 'Google 3D' };
const MODES = { free: 'Free flight', rings: 'Ring Race', rampage: 'Rampage', beer: 'Beer Run', squid: 'Squid Hunt' }; // Beer Run: only in Fort Collins; Squid Hunt: cities with a squid
// Preferences that stay on this device (not shared with a room). The PSG1 keeps
// its own (see usePsg1Prefs) and starts on Low graphics: on the PSG1 that is the
// PSG1 preset (see pixelRatio).
let PREFS_KEY = (__PSG1__ ? 'legosky.psg1.prefs' : 'legosky.prefs') + (SPLIT_CHILD ? `.p${SPLIT_CHILD}` : '');
const SETTINGS_KEY = `legosky.settings${SPLIT_CHILD ? `.p${SPLIT_CHILD}` : ''}`; // (players 2-4 in split screen have their own)
const prefs = { sens: 100, invert: false, sound: true, music: false, low: __PSG1__, sky: 'day', paint: 'classic', potty: 'off', monster: 'on', ...(() => {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
  } catch {
    return {};
  }
})() };
// Split screen's players 2-4 start with sound off: four engines at once is a lot (Settings turns it on).
if (SPLIT_CHILD) {
  try {
    if (!localStorage.getItem(PREFS_KEY)) prefs.sound = false;
  } catch {}
  document.body.classList.add('split-child');
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}
// The owner's choice (2026-11-14): no potty pop-up unless switched on in
// Settings. Players who had it on get it switched off once.
if (!prefs.pottyOffOnce) {
  prefs.potty = 'off';
  prefs.pottyOffOnce = 1;
  savePrefs();
}
const CONFIG = window.LEGOSKY_CONFIG || {};
const DEBUG = new URLSearchParams(location.search).has('debug');
const HAS_GOOGLE = !!CONFIG.googleMapsKey;
const settings = (() => {
  const q = new URLSearchParams(location.search);
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  } catch {}
  const pick = (k, ok, def) => (ok(q.get(k)) ? q.get(k) : ok(saved[k]) ? saved[k] : def);
  return {
    city: pick('city', (v) => v in CITIES, 'spartanburg'),
    vehicle: pick('vehicle', (v) => v in VEHICLE_NAMES, 'plane'),
    look: pick('look', (v) => v in LOOK_NAMES && (v !== 'google' || HAS_GOOGLE), 'lego'),
    mode: pick('mode', (v) => v in MODES, 'free'),
    song: [0, 1, 2].includes(saved.song) ? saved.song : 0, // the ice cream truck's song, last picked
  };
})();
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
  const q = new URLSearchParams(location.search);
  for (const k of ['city', 'vehicle', 'look']) q.set(k, settings[k]);
  history.replaceState(null, '', `?${q}`);
}

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true, logarithmicDepthBuffer: true });
// Phones get a lighter render (lower resolution, smaller shadow map) to keep the frame rate up.
const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, IS_TOUCH ? 1.25 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 2500, 11000);

// The PSG1's screen is nearly square, so it gets a wider view so the sides don't feel cropped.
const camera = new THREE.PerspectiveCamera(__PSG1__ ? 72 : 65, innerWidth / innerHeight, 0.3, 40000);

const hemi = new THREE.HemisphereLight(0xdff0ff, 0x6a8a50, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(IS_TOUCH || __PSG1__ ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -160, right: 160, top: 160, bottom: -160, near: 1, far: 2000 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.5;
const SUN_DIR = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();
scene.add(sun, sun.target);

addEventListener('resize', () => {
  dashView = -1; // worked out again for the new size
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ------------------------------------------------------------------ city, look and vehicle
// Everything that depends on the menu choices lives in these variables and is
// rebuilt in place when a choice changes, so the menu shows a live preview.
let data;
let world;
let traffic;
let google = null;
let isHeli;
let plane;
let flight;
let labelEls = [];
let pinEls = [];
let worldObjects = [];
let beerRun = null; // the Beer Run game, in cities that have one
let nightLights = null; // street lamps (and Google 3D's lit windows) after dark
let colView = null; // collision-shape outlines (debug view, and flashing whatever blocks the robot)
let props = null; // loose objects lying around the city
let grownLights = null; // lights on supersized cars and boats lying around
let emergencyProps = null; // flashing lights on the police cars, ambulances and fire trucks lying around
let rampage = null; // robot-mode destruction
// Robot mode: `plane` and `flight` point at the robot while it's out, and the
// vehicle waits in `vehicle` until you change back.
let isBot = false;
let bot = null; // { model, walk }
let vehicle = null; // { model, flight } while in robot mode
let leftBehind = null; // your own plane/copter parked where you left it for another vehicle: { vehicle, x, z, yaw, model }
let ownStale = false; // the stored vehicle is a parked plane you've since left: rebuild your own
let morph = null; // shape change in progress: { t, from, to }
let shake = 0; // camera shake, fading
let hitStop = 0; // seconds the action freezes after a punch lands
let game = null; // the game being played (Ring Race, Rampage), if any
let mpSendSmash = () => {}; // set by the multiplayer code: tell the room what broke
const input = new Input();
if (__PSG1__) input.isTouch = false; // real buttons: no on-screen controls, gamepad hints
const sound = new EngineSound();
const mp = new Multiplayer({
  scene,
  makeVehicle: (v, paint) => {
    if (v.startsWith('ride:')) {
      // A friend driving a car, boat or truck they found.
      const [, kind, tint] = v.split(':');
      const group = new THREE.Group();
      if (props.info(kind)) group.add(props.mesh(kind, Number(tint)));
      else group.add(new THREE.Mesh(new THREE.BoxGeometry(3, 2, 6).translate(0, 1, 0), new THREE.MeshLambertMaterial({ color: Number(tint) || 0xcccccc }))); // (something from a newer version of the game)
      const model = { group };
      addRideLights(model, kind, props?.kinds); // head/tail lights, or a flown parked plane's nav lights
      return model;
    }
    if (v.startsWith('bot-')) {
      const r = createRobot(v.slice(4));
      if (paint) applyPaint(r, paint, v.slice(4)); // their paint job
      return r;
    }
    const m = createOwnModel(ownKind(v));
    addNavLights(m, ownKind(v)); // friends' aircraft blink too
    if (paint) applyPaint(m, paint, v);
    return m;
  },
  onChange: () => updateMpUi(),
  onJoin: (p) => toast(`👋 ${p.name} joined${p.city !== settings.city ? ` (in ${CITIES[p.city] || 'another city'})` : ''}`, p.color),
  onLeave: (p) => toast(`${p.name} left the room`, '#868e96'),
  getSettings: () => settings,
  onRoomSettings: (r) => applyRoomSettings(r),
});
/** Small notification in the top-right corner (who joined/left the room). */
// Local split screen: players 2-4 join with their own controllers, each in a
// full copy of the game in their quarter of the screen (see splitscreen.js).
let splitRoom = false; // the room was made just for split screen (left again when everyone's gone)
const split = new SplitScreen({
  camera, input,
  ensureRoom: () => {
    if (!MP_OK) return null; // (no relay: everyone plays, but they can't see each other)
    if (!mp.room) {
      splitRoom = true;
      mp.join(randomRoomCode(), mpName || 'Player 1');
    }
    return mp.room;
  },
  releaseRoom: () => {
    if (splitRoom && mp.room) mp.leave();
    splitRoom = false;
  },
  frameUrl: (n, pad, room) => {
    const q = new URLSearchParams({ player: n, pad, city: settings.city, look: settings.look, vehicle: settings.vehicle });
    if (room) q.set('room', room);
    if (DEBUG) q.set('debug', ''); // (tests look inside the copies too)
    return `${location.pathname}?${q}`;
  },
  others: () => mp.visible(settings.city).map((pl) => pl.pos),
  toast: (text, color) => toast(text, color),
  onLayout: (r) => {
    // Player 1's HUD, labels and menu fit inside player 1's part of the screen.
    for (const id of ['hud', 'labels', 'menu']) {
      Object.assign($(id).style, r ? { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` } : { left: '', top: '', width: '', height: '' });
    }
    if (!r) {
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    }
    dashView = -1;
  },
});
/** The size of player 1's view (the whole screen unless split). */
const viewW = () => (split.active ? parseFloat($('hud').style.width) || innerWidth : innerWidth);
const viewH = () => (split.active ? parseFloat($('hud').style.height) || innerHeight : innerHeight);

function toast(text, color) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.setProperty('--c', color);
  el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.classList.add('out'), 4000);
  setTimeout(() => el.remove(), 4600);
}
const cityCache = new Map();
const satCache = new Map();

async function fetchCity(city) {
  if (cityCache.has(city)) return cityCache.get(city);
  const res = await fetch(`./cities/${city}.json`);
  const total = Number(res.headers.get('content-length')) || 9e6;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    $('loadBar').style.width = `${Math.min(90, (got / total) * 90)}%`;
  }
  const json = JSON.parse(await new Blob(chunks).text());
  // The city's real airport (plan 11), if there's one: a small file of its own.
  try {
    const r = await fetch(`./cities/${city}-airport.json`);
    json.airportReal = r.ok ? await r.json() : null;
  } catch {
    json.airportReal = null;
  }
  cityCache.set(city, json);
  return json;
}

function fetchSat(city) {
  if (!satCache.has(city)) {
    satCache.set(city, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `./cities/${city}-sat.jpg`;
    }));
  }
  return satCache.get(city);
}

/** Remove objects from the scene and free their GPU memory. */
function disposeObjects(list) {
  for (const obj of list) {
    scene.remove(obj);
    obj.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) {
        m.map?.dispose();
        m.dispose();
      }
    });
  }
}

async function buildWorld() {
  const [cityData, satImage] = await Promise.all([
    fetchCity(settings.city),
    settings.look === 'real' ? fetchSat(settings.city) : null,
  ]);
  $('loadText').textContent = settings.look === 'lego' ? 'Building the city out of bricks…' : 'Building the city…';
  await new Promise((r) => setTimeout(r, 30));

  // Tear down the previous city.
  disposeObjects(worldObjects);
  if (google) {
    google.tiles.dispose();
    scene.remove(google.tiles.group);
    google = null;
  }
  for (const el of [...labelEls, ...pinEls]) el.remove();

  setLook(settings.look);
  data = cityData;
  const before = new Set(scene.children);
  world = new World(scene, data, { satImage, light: isPsg1() || prefs.low, city: settings.city }); // light: simpler bridges
  traffic = new Traffic(scene, world, prefs.low ? 350 : IS_TOUCH || isPsg1() ? 900 : 2500, { city: settings.city, detail: prefs.low || isPsg1() ? 40 : IS_TOUCH ? 80 : 150, lightCap: prefs.low || isPsg1() ? 300 : 1200 });
  props = new Props(scene, world);
  grownLights?.dispose();
  grownLights = new GrownLights(scene, props, prefs.low || isPsg1() ? 6 : 12);
  emergencyProps?.dispose();
  emergencyProps = new EmergencyProps(scene, props, prefs.low || isPsg1() ? 4 : 8);
  // A car taken off the road (grabbed, kicked, squashed) vanishes for the whole room.
  traffic.onRemove = (i) => mp.room && mp.send({ t: 'car-gone', city: settings.city, i });
  rampage = new Rampage(scene, world, traffic, props, {
    message: (t) => message(t, 2.5),
    sound: (k) => sound.blip(k),
    // Car controls by name: the PSG1's buttons, a controller's, touch buttons or keys.
    keys: () => (isPsg1() ? { drive: pad('A'), horn: pad('R1'), exit: pad('B') }
      : padPlay ? { drive: pad('B'), horn: pad('RB'), exit: pad('A') }
        : input.isTouch ? { drive: '🚗 DRIVE', horn: 'HORN', exit: 'EXIT (jump)' }
          : { drive: '<kbd>G</kbd>', horn: '<kbd>X</kbd>', exit: '<kbd>Space</kbd>' }),
    canBreak: () => !google,
    // Objects picked up, thrown, dropped, resized or driven: the room sees it too.
    shared: (type, it, extra) => mpShareProp(type, it, extra),
    // A grown toilet is grown for the whole room.
    toilet: (t) => mp.room && mp.send({ t: 'toilet', city: settings.city, i: world.toilets.indexOf(t), scale: t.scale }),
    driving: (on) => {
      // Head and tail lights on the car being driven (they grow with it).
      const dr = rampage.driving;
      if (on && dr) parkOwnVehicle(dr.item.x, dr.item.z, props.radius(dr.item)); // your plane waits beside it
      if (on && dr && !dr.mesh.getObjectByName('vehLights')) {
        const l = vehicleLights(dr.item.kind, props.kinds[dr.item.kind]?.model);
        if (l) dr.mesh.add(l);
        // Police car, ambulance, fire truck: its flashing lights (on unless switched off).
        dr.em = emergencyLights(dr.item.kind, lightsOn(dr.item, props.kinds[dr.item.kind]));
        if (dr.em) dr.mesh.add(dr.em);
      }
      updateEmButtons();
      setBotUi();
      $('driveBtn').hidden = true;
    },
    // Every explosion: a boom and a camera shake, both fading with distance.
    boom: (size, x, z) => {
      const d = Math.hypot(x - flight.pos.x, z - flight.pos.z);
      const k = Math.min(1, size / 20) / (1 + d / 120);
      sound.noiseHit('boom', 0.3 + k);
      shake = Math.min(1.6, shake + k * 1.2);
    },
    hit: () => (hitStop = 0.07), // a punch that connects freezes the action for a beat
    scored: (pts, what) => {
      game?.onScore?.(pts, what);
      if (++logbook.smashed % 10 === 0) {
        saveLogbook();
        checkUnlocks();
      }
    },
    wrecked: (c) => mpSendSmash(c),
    threw: () => {},
    // The giant squid: punches, stomps and thrown cars that land on it, and cars thrown in beside it.
    blasted: (x, y, z, r, kind, size) => squid?.blast(x, y, z, r, kind, size),
    landed: (it, x, z) => squid?.landed(x, z),
  });
  makeSquid();
  makeTrip();
  makeTrain();
  game?.dispose();
  game = null;
  beerRun?.dispose();
  beerRun = data.beerRun ? new BeerRun(scene, world, $('labels'), {
    toast,
    sound: (k) => sound.blip(k),
    onEnd: endShift,
  }) : null;

  // Google Photorealistic 3D Tiles replace the built city: real buildings and terrain.
  if (settings.look === 'google') {
    google = new GoogleWorld({
      scene, camera, renderer, apiKey: CONFIG.googleMapsKey,
      lat: data.origin[1], lon: data.origin[0], height: world.baseElevation + (data.geoid || 0),
      light: isPsg1() || prefs.low, // coarser tiles: smoother on the PSG1 and Low graphics
    });
    for (const m of world.meshes) m.visible = false;
    traffic.setGoogle(true); // nearby cars drawn on Google's real streets
    // Fly over the real surface where it has loaded, the elevation grid elsewhere.
    const gridHeight = world.heightAt.bind(world);
    world.heightAt = (x, z) => google.heightAt(x, z) ?? gridHeight(x, z);
    // The robot walks on the bare ground (Google's mesh includes rooftops), and
    // passes through the map's buildings, which aren't drawn in this look.
    world.bareHeightAt = gridHeight;
    world.ghost = true;
  }
  // Night: street lamps everywhere; lit windows for Google 3D (its photo city has no night).
  const lightBudget = isPsg1() || prefs.low ? 0.15 : IS_TOUCH ? 0.5 : 1;
  nightLights = new NightLights(scene, world, { windows: !!google, budget: lightBudget });
  applyNight();
  colView = new ColliderView(scene, world);
  colView.on = new URLSearchParams(location.search).get('debug') === 'colliders';
  scene.fog.near = google ? 6000 : data.fog?.[0] ?? 2500;
  setViewRange();
  worldObjects = scene.children.filter((o) => !before.has(o) && o !== google?.tiles.group);

  labelEls = world.landmarks.map((l) => {
    const el = document.createElement('div');
    el.className = 'label';
    el.textContent = l.name;
    $('labels').appendChild(el);
    return el;
  });
  pinEls = world.locators.map((l) => {
    const el = document.createElement('div');
    el.className = 'label pin';
    el.style.setProperty('--pin', '#' + l.color.toString(16).padStart(6, '0'));
    $('labels').appendChild(el);
    return el;
  });
  majorRoads = computeMajorRoads();
  mp.resetModels(); // rebuild other players' vehicles in the new look
  $('loadBar').style.width = '100%';
}

/** A robot model for a vehicle kind (tint: a parked plane you took, in its colour), hidden, in the scene, painted. */
function makeBotModel(kind, tint = null) {
  const model = createRobot(kind, { tint });
  model.group.visible = false;
  scene.add(model.group);
  if (tint == null) applyPaint(model); // (a taken plane's robot wears that plane's colour, not your paint)
  model.onStep = () => {
    if (!running || !isBot) return;
    sound.noiseHit('step', 0.5 + flight.speed / 40);
    shake = Math.min(1, shake + 0.08);
  };
  return model;
}
/** Before changing into the robot: the right robot for what you are flying (your own vehicle or a parked plane you took). */
function ensureBotFor(model) {
  const kind = model.parked ? (props.info(model.parked.kind)?.lift ? 'heli' : 'plane') : model.airliner ? 'jet' : settings.vehicle;
  const tint = model.parked ? model.parked.tint : model.airliner ? model.tail ?? AIRLINER_TAIL : null;
  if (bot.model.robotKind === kind && bot.model.tint === tint) return;
  disposeObjects([bot.model.group]);
  const size = bot.walk.size;
  bot.model = makeBotModel(kind, tint);
  bot.walk.plane = bot.model;
  bot.model.group.scale.setScalar(size);
}
let unfold = 1; // the robot's kit parts swinging out at the end of a change: -0.3 (waiting) .. 1 (done)
function buildVehicle() {
  leaveBot();
  ownStale = false;
  if (bot) disposeObjects([bot.model.group]);
  if (plane) disposeObjects([plane.group]);
  clearDebris();
  isHeli = liftKind(settings.vehicle);
  plane = createOwnModel(ownKind(settings.vehicle));
  scene.add(plane.group);
  addNavLights(plane, ownKind(settings.vehicle)); // wingtip, tail, beacon and strobe lights
  flight = newFlight(plane, ownKind(settings.vehicle));
  batAnim = 0;
  applyPaint(plane);
  const model = makeBotModel(settings.vehicle);
  bot = { model, walk: new RobotWalk(world, model) };
  bot.walk.onSlam = (speed) => {
    mpAct('stomp');
    if (rampage.slam(bot.walk, speed)) updateBotHud();
  };
  // Walking (or driving) into a building knocks it down.
  bot.walk.onRam = (c) => rampage.wreck(c, { x: bot.walk.vel.x || 1, z: bot.walk.vel.z });
  input.heliMode = isHeli;
  document.body.classList.toggle('heli', isHeli);
  $('throttleLabel').textContent = isHeli ? 'SPEED' : 'THROTTLE';
  tilt = flight.onGround && !isHeli && !plane.level ? GROUND_TILT : 0;
  floatsAnim = 0;
  boosterLevel = 0;
  camInit = false;
}

// ------------------------------------------------------------------ floats
let floatsAnim = 0;
function toggleFloats() {
  if (!running || flight.crashed) return;
  if (!isBot && plane.hovercraft) return toggleHover(); // the shuttle's button switches hover mode instead
  if (!isBot && plane.balloon) return message('No floats needed: the basket floats on water by itself 🧺', 2);
  if (!isBot && plane.airliner) return message('No floats on an airliner: land on a runway 🛬', 2);
  if (!isBot && plane.batmobile) return message(flight.isCar ? `No floats: ${plane.carName || 'the Batmobile'} can't swim. Stay off the water!` : `No floats on ${plane.carName || 'the Batmobile'}: land on the ground`, 2);
  if (flight.onGround && flight.floats && flight.onWater) {
    message("Can't raise the floats while on the water!", 2);
    return;
  }
  flight.floats = !flight.floats;
  message(flight.floats ? 'Floats down 🛶 — you can land on water' : `Floats up — ${isHeli ? 'legs' : 'wheels'} only`, 2);
}
function updateFloats(dt) {
  if (isBot) return;
  floatsAnim += ((flight.floats ? 1 : 0) - floatsAnim) * (1 - Math.exp(-dt * 4));
  plane.floats.visible = floatsAnim > 0.02;
  plane.floats.scale.setScalar(Math.max(0.001, floatsAnim));
  for (const w of plane.wheels) w.visible = floatsAnim < 0.6;
  // The shuttle's hover thrusters: flames grow with lift and speed, idle low on the ground.
  if (plane.updateThrust && plane.floats.visible) {
    const power = flight.crashed ? 0 : flight.onGround ? 0.12 + 0.15 * flight.throttle
      : THREE.MathUtils.clamp(0.42 + 0.5 * (flight.vel.y / 11) + 0.25 * flight.throttle, 0.08, 1);
    plane.updateThrust(power, timer.getElapsed());
  }
}

// ------------------------------------------------------------------ the Batmobile's three forms
// Car (CarDrive) -> flying car (Flight, wings out) -> robot -> car. The model
// keeps both flight models in model.flights; `flight` is swapped in place.
let batAnim = 0; // the model's car (0) to flying car (1) look, easing toward the form
/**
 * Use the car (true) or the flying car (false). quiet: at once, no animation
 * (restarts); otherwise the wings swing out over half a second (updateBat).
 */
function setBatForm(car, quiet = true) {
  const m = plane.flights;
  if (!m) return;
  const to = car ? m.car : m.fly;
  if (quiet) {
    batAnim = car ? 0 : 1;
    plane.setFlight(batAnim);
  }
  if (to === flight) return setBotUi();
  const from = flight;
  to.turbo = from?.turbo || 1;
  to.turboNow = from?.turboNow || 1;
  flight = to;
  if (from && running && !car) {
    // Taking off from the road: same spot, heading and speed, rolling on its wheels.
    to.reset();
    to.pos.copy(from.pos);
    to.quat.setFromAxisAngle(Y_AXIS, from.yaw ?? -THREE.MathUtils.degToRad(from.heading));
    to.speed = Math.max(0, from.along ?? from.speed);
    to.vel.copy(to.forward).multiplyScalar(to.speed);
    to.onGround = from.onGround;
    to.throttle = from.speed > 3 ? Math.min(1, 0.4 + from.speed / 60) : 0;
  }
  input.syncThrottle(flight.throttle);
  tilt = 0;
  setBotUi();
}
/** In a room race or contest the Batmobile stays the flying car (or the robot) until the game ends. */
function batCarLocked() {
  return !!(rgRun && !rgRun.done && (ROOM_GAMES[rgRun.game]?.vehicle || ROOM_GAMES[rgRun.game]?.plane));
}
/** The car takes off: the wings swing out; give it throttle and pull up. */
function batCarToFly() {
  setBatForm(false, false);
  sound.blip('transform');
  mpAct('morph');
  message('🛫 Flying car!<small>Throttle up and pull up to take off · change again for the robot</small>', 3);
}
/** What the transform button turns you into next. */
function nextForm() {
  const bat = (isBot ? vehicle?.model : plane)?.batmobile && !takenPlane;
  if (!bat) return { icon: '🤖', name: isBot ? 'Change back' : 'Robot' };
  if (isBot) return flight.onGround && !batCarLocked() ? { icon: '🚗', name: 'Car' } : { icon: '🛫', name: 'Fly' };
  return flight.isCar ? { icon: '🛫', name: 'Fly' } : { icon: '🤖', name: 'Robot' };
}
/** Each frame: car controls on the stick, the wings and wheels easing between forms, wheels rolling. */
function updateBat(dt) {
  input.carMode = !isBot && !!flight?.isCar;
  document.body.classList.toggle('car', input.carMode);
  const m = !isBot ? plane : vehicle?.model;
  if (!m?.batmobile) return;
  const want = !isBot && flight.isCar ? 0 : 1;
  if (batAnim !== want) {
    batAnim = want > batAnim ? Math.min(1, batAnim + dt / 0.5) : Math.max(0, batAnim - dt / 0.5);
    m.setFlight(batAnim);
  }
  if (!isBot && flight.isCar) m.roll(flight.along || 0, -(flight.ctrl.roll || 0) * 0.45, dt);
  if (running) {
    const next = nextForm(); // (the robot: Car on the ground, Fly in the air)
    const chip = $('botChip');
    if (chip.textContent !== next.icon) {
      chip.textContent = next.icon;
      chip.title = next.name;
    }
  }
}

// ------------------------------------------------------------------ shuttle hover mode
// The passenger shuttle switches between flying like a plane (wings, speed to
// stay up) and hovering like a hovercraft: it then flies with the copter's
// controls (rise and sink in place, stick steers, throttle sets speed) on four
// thrusters that fold out underneath, over land or water.
function toggleHover() {
  if (!running || flight.crashed || isBot || !plane.hovercraft) return;
  const from = flight;
  const hover = !(from instanceof HeliFlight);
  if (!hover && from.onGround && from.onWater) return message('Lift off the water before switching to flight mode', 2);
  const yaw = hover ? -THREE.MathUtils.degToRad(from.heading) : from.yaw;
  plane.flights ||= {};
  let to;
  if (hover) {
    plane.flights.fly = from;
    to = plane.flights.hover ||= new HeliFlight(world, plane);
    to.pos.copy(from.pos);
    to.vel.copy(from.vel);
    to.yaw = yaw;
    to.tilt = { pitch: 0, roll: 0 };
    to.throttle = Math.min(1, from.speed / 38);
    to.speed = from.speed;
    to.floats = true; // rides on its thrusters: water is fine
  } else {
    to = plane.flights.fly;
    to.pos.copy(from.pos);
    to.quat.setFromAxisAngle(Y_AXIS, yaw);
    to.barrel = null;
    // In the air the jets kick in at once, so it doesn't just drop out of the sky.
    to.speed = from.onGround ? Math.hypot(from.vel.x, from.vel.z) : Math.max(Math.hypot(from.vel.x, from.vel.z), 36);
    to.vel.copy(to.forward).multiplyScalar(to.speed);
    to.throttle = from.onGround ? from.throttle : Math.max(0.7, from.throttle);
    to.floats = false;
  }
  to.onGround = from.onGround;
  to.onWater = false;
  to.crashed = false;
  to.turbo = from.turbo;
  to.turboNow = from.turboNow || 1;
  to.ctrl = { pitch: 0, roll: 0, yaw: 0 };
  if (to._updateQuat) to._updateQuat();
  flight = to;
  isHeli = hover;
  input.heliMode = hover;
  document.body.classList.toggle('heli', hover);
  $('throttleLabel').textContent = hover ? 'SPEED' : 'THROTTLE';
  input.syncThrottle(flight.throttle);
  input.resetLift();
  tilt = 0;
  sound.blip('transform');
  message(hover ? '🛸 Hover mode!<small>Rise and sink in place like the copter · throttle sets your speed · works over water</small>'
    : '🛫 Flight mode!<small>Wings again: keep your speed up</small>', 3);
  setBotUi();
}
/** Leave hover mode at once (restarts). */
function endHover() {
  if (isBot || !plane?.hovercraft || !(flight instanceof HeliFlight) || !plane.flights?.fly) return;
  flight = plane.flights.fly;
  flight.floats = false;
  isHeli = false;
  input.heliMode = false;
  document.body.classList.remove('heli');
  $('throttleLabel').textContent = 'THROTTLE';
}

// ------------------------------------------------------------------ turbo boosters
// Rockets slide out when turbo is on: orange flames for T2X, blue for T3X.
let boosterLevel = 0;
let boosterColor = 2;
function updateBoosters(dt) {
  // The pack shows with turbo, and whenever the robot's jets are burning.
  const jets = isBot && flight.jetting;
  const on = (flight.turbo > 1 || jets) && !flight.crashed;
  if (on) boosterColor = Math.max(flight.turbo, 2);
  // The passenger shuttle's engines roar with the throttle; the robot's jets when burning.
  const engines = !isBot && plane.jet && running && !flight.crashed ? 0.35 + 0.55 * flight.throttle : 0;
  sound.jet?.(jets && running ? 1 + 0.25 * (flight.turboNow - 1) : engines);
  boosterLevel += ((on ? 1 : 0) - boosterLevel) * (1 - Math.exp(-dt * 5));
  // The robot's rockets burn hardest while running or jet-jumping.
  const power = isBot ? (flight.jetting ? 1 : Math.min(1, flight.speed / 40)) : flight.throttle;
  plane.updateBoosters(boosterLevel, boosterColor, power, timer.getElapsed());
}

// ------------------------------------------------------------------ crash debris
let debris = [];
function explode() {
  const q = plane.group.quaternion;
  for (const p of plane.parts) {
    for (let i = 0; i < 3; i++) {
      const s = p.size.clone().multiplyScalar(0.35 + Math.random() * 0.3);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), legoMaterial({ color: p.color }));
      mesh.position.copy(p.pos).add(new THREE.Vector3().randomDirection().multiplyScalar(1.5));
      mesh.position.applyQuaternion(q).add(plane.group.position);
      mesh.castShadow = true;
      const v = flight.vel.clone().multiplyScalar(0.25).add(new THREE.Vector3().randomDirection().multiplyScalar(10));
      v.y = Math.abs(v.y) + 6;
      const spin = new THREE.Vector3().randomDirection().multiplyScalar(6);
      scene.add(mesh);
      debris.push({ mesh, v, spin });
    }
  }
  plane.group.visible = false;
}
function updateDebris(dt) {
  for (const d of debris) {
    d.v.y -= 9.81 * dt;
    d.mesh.position.addScaledVector(d.v, dt);
    const g = world.heightAt(d.mesh.position.x, d.mesh.position.z) + 0.3;
    if (d.mesh.position.y < g) {
      d.mesh.position.y = g;
      d.v.y *= -0.35;
      d.v.x *= 0.7;
      d.v.z *= 0.7;
      d.spin.multiplyScalar(0.7);
    }
    d.mesh.rotation.x += d.spin.x * dt;
    d.mesh.rotation.y += d.spin.y * dt;
    d.mesh.rotation.z += d.spin.z * dt;
  }
}
function clearDebris() {
  for (const d of debris) {
    scene.remove(d.mesh);
    d.mesh.geometry.dispose();
  }
  debris = [];
  if (plane) plane.group.visible = true;
}

// ------------------------------------------------------------------ camera
let blurTex = null;
/** The cockpit's view of a spinning propeller: a faint disc with two soft blade streaks. */
function propBlur(model) {
  if (model.propBlur) return model.propBlur;
  if (!blurTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.translate(128, 128);
    g.fillStyle = 'rgba(40,44,48,0.18)';
    g.beginPath();
    g.arc(0, 0, 127, 0, Math.PI * 2);
    g.fill();
    for (const a of [0, Math.PI]) {
      const grd = g.createRadialGradient(0, 0, 10, 0, 0, 128);
      grd.addColorStop(0, 'rgba(30,32,36,0.9)');
      grd.addColorStop(0.85, 'rgba(30,32,36,0.55)');
      grd.addColorStop(1, 'rgba(30,32,36,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 128, a - 0.32, a + 0.32);
      g.closePath();
      g.fill();
    }
    blurTex = new THREE.CanvasTexture(c);
  }
  const r = model.propDisc?.geometry.parameters.radius || 2;
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ map: blurTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.position.copy(model.propeller.position);
  model.propeller.parent.add(m);
  model.propBlur = m;
  return m;
}
/** Size, seat and dashboard of a drivable object (car kinds go by their model). */
const driveInfo = (it) => vehicleInfo(props.kinds[it.kind]?.model || it.kind);
const dashboard = new Dashboard();
/**
 * With the dashboard up, the 3D view is moved up into the space above it (the
 * camera's centre sits in the middle of what's left), so the road ahead isn't
 * hidden behind the dials. A little more of the scene is squeezed in too.
 */
let dashView = 0;
let dashBaseFov = null;
function setDashView(d) {
  d = Math.round(d);
  if (d === dashView) return;
  dashView = d;
  const W = innerWidth;
  const H = innerHeight;
  if (!d) {
    if (dashBaseFov != null) camera.fov = dashBaseFov;
    dashBaseFov = null;
    camera.clearViewOffset();
    camera.aspect = W / H;
  } else {
    dashBaseFov ??= camera.fov;
    const f = (H / 2 / Math.tan(THREE.MathUtils.degToRad(dashBaseFov / 2))) * ((H - d / 2) / H); // pixels per unit
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((H + d) / 2 / f));
    camera.aspect = W / (H + d);
    camera.setViewOffset(W, H + d, 0, d, W, H);
  }
  camera.updateProjectionMatrix();
}
/** The dashboard for the first-person view: what you're in, tinted its colour, needles live. */
function updateDashboard() {
  const dr = isBot && rampage?.driving;
  let type = null;
  if (running && CAMS[camMode] === 'cockpit' && !flight.crashed && !window.__game?.photo && !split.active) {
    if (dr) type = driveInfo(dr.item)?.dash || 'car';
    else type = isBot ? 'robot' : plane.batmobile ? 'bat' : plane.balloon ? 'balloon' : plane.jet ? 'jet' : isHeli ? 'heli' : 'plane';
  }
  const tint = dr ? '#' + new THREE.Color(props.kinds[dr.item.kind]?.tint ? dr.item.tint : 0xf2c200).getHexString()
    : takenPlane?.it && !isHeli ? '#' + new THREE.Color(takenPlane.it.tint).getHexString() : isHeli ? '#5b6770' : plane.jet ? '#f2f2f2' : '#c62828';
  dashboard.show(type, tint);
  setDashView(dashboard.height);
  if (!type) return;
  const c = flight.ctrl || {};
  const mph = (dr ? Math.hypot(flight.vel.x, flight.vel.z) : flight.speed) * 2.237;
  const fw = flight.forward;
  dashboard.update({
    mph: type === 'boat' || type === 'heli' ? mph * 0.869 : mph, // knots on the water and in the copter
    maxMph: type === 'car' || type === 'police' || type === 'ambulance' || type === 'fire' || type === 'robot' ? 140 : type === 'boat' ? 60 : type === 'heli' ? 160 : type === 'jet' ? 320 : type === 'bat' ? 240 : 200,
    throttle: dr ? Math.min(1, Math.abs(c.pitch || 0)) : flight.throttle ?? 0.5,
    altFt: (flight.pos.y - (plane.gearHeight || 0) + world.baseElevation) * 3.281,
    vs: (flight.vel?.y || 0) * 196.9,
    heading: flight.heading || 0,
    pitch: Math.asin(THREE.MathUtils.clamp(fw.y, -1, 1)),
    roll: isHeli ? (c.roll || 0) * 0.3 : Math.atan2(-flight.right.y, flight.up.y),
    steer: THREE.MathUtils.clamp(c.roll || 0, -1, 1),
    stick: THREE.MathUtils.clamp(c.pitch || 0, -1, 1),
    gear: mph < 1 ? 'P' : (c.pitch || 0) < -0.1 ? 'R' : 'D',
    lights: !!dr && lightsOn(dr.item, props.kinds[dr.item.kind]), siren: !!dr && !!dr.item.siren,
    // The robot's display
    size: isBot ? sizeName(bot.walk.size) : '',
    smashed: isBot ? (rampage.stats.buildings || 0) + (rampage.stats.trees || 0) + (rampage.stats.cars || 0) : 0,
    agl: isBot ? Math.max(0, flight.pos.y - world.groundAt(flight.pos.x, flight.pos.z)) * 3.281 : 0,
    jet: isBot ? (flight.jetting ? 1 : 0) * 0.6 + Math.min(0.4, Math.max(0, flight.vel.y) / 40) : 0,
    hover: !isBot && !!plane.hovercraft && isHeli,
    form: !isBot && plane.batmobile ? (flight.isCar ? 'CAR' : 'FLIGHT') : '',
    // The balloon's instruments
    burner: !isBot && plane.balloon ? flight.burner ?? 0 : 0,
    agl2: !isBot && plane.balloon ? Math.max(0, flight.pos.y - (plane.gearHeight || 0) - world.heightAt(flight.pos.x, flight.pos.z)) * 3.281 : 0,
    wind: !isBot && plane.balloon && flight.wind ? { dir: (THREE.MathUtils.radToDeg(Math.atan2(flight.wind.x, -flight.wind.y)) + 360) % 360, mph: flight.wind.length() * 2.237 } : null,
  });
}
const CAMS = ['chase', 'cockpit']; // behind and above, or the driver's seat
let camMode = 0;
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const camOff = new THREE.Vector3();
const camLookOff = new THREE.Vector3();
const camFwd = new THREE.Vector3(0, 0, -1);
let camInit = false;
let botAir = 0; // eases to 1 while the robot is airborne (camera pulls back)
function updateCamera(dt) {
  if (trainOn && train?.cam) {
    // On the train: in the front car, looking down the tunnel.
    const c = train.cam;
    camera.position.set(c.x, c.y, c.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(c.lx, c.y - 0.6, c.lz);
    camInit = false;
    return;
  }
  const mode = CAMS[camMode];
  const p = plane.group.position;
  // During a barrel roll the chase camera keeps the tilt it had when the roll
  // began: the plane spins, the view stays put. (From the seat, the world spins.)
  const up = !isBot && !isHeli && flight.barrel ? flight.barrel.up0.clone() : flight.up.clone();
  const flatF = flight.forward.clone().setY(0).normalize();
  // The chase camera follows a smoothed nose direction, so a quick pitch change
  // glides instead of jerking the view. The copter's lean is just for show: its
  // camera stays level and only follows the heading.
  const wantF = isHeli || isBot ? flatF : flight.forward;
  if (!camInit) camFwd.copy(wantF);
  camFwd.lerp(wantF, 1 - Math.exp(-dt * 3)).normalize();
  const f = camFwd.clone();
  let want;
  let look;
  if (window.__game?.photo) {
    const ph = window.__game.photo; // test hook: fixed camera relative to the plane (or anywhere)
    if (ph.pos) camera.position.copy(ph.pos);
    else camera.position.copy(p).add(ph.offset);
    camera.up.set(0, 1, 0);
    if (ph.target) camera.lookAt(ph.target.x, ph.target.y, ph.target.z);
    else camera.lookAt(p);
    return;
  }
  for (const m of plane.cockpitHidden) m.visible = mode !== 'cockpit';
  // From the cockpit the propeller is a see-through blur that turns (solid blades
  // a metre from your eyes looked like frozen black bars); outside, the real blades.
  if (!isHeli && !isBot && !plane.noProp) {
    const inside = mode === 'cockpit';
    for (const c of plane.propeller.children) c.visible = !inside;
    const blur = propBlur(plane);
    blur.visible = inside;
    if (inside) {
      blur.rotation.z = timer.getElapsed() * (3 + flight.throttle * 9);
      blur.material.opacity = 0.18 + flight.throttle * 0.3;
    }
  }
  const dr = isBot && rampage?.driving;
  if (dr) dr.mesh.visible = true;
  if (mode === 'cockpit' && dr) {
    // Driving a car, truck or boat: from the driver's seat, looking out over the dashboard.
    const eye = driveInfo(dr.item)?.eye || [0, 2, 0];
    plane.group.updateMatrixWorld();
    camera.position.set(eye[0], eye[1], eye[2]);
    dr.mesh.localToWorld(camera.position);
    dr.mesh.getWorldQuaternion(camera.quaternion);
    camera.rotateX(-0.06); // a touch down, to see the road (and the dashboard) ahead
    // The car's own body would fill the view from inside (the dashboard stands in for it);
    // a boat's open deck and bow stay.
    if (!flight.boat) dr.mesh.visible = false;
    camera.up.set(0, 1, 0);
    camInit = false;
    return;
  }
  if (mode === 'cockpit') {
    plane.group.updateMatrixWorld();
    camera.position.copy(plane.cockpitEye).applyMatrix4(plane.group.matrixWorld);
    camera.quaternion.copy(plane.group.quaternion);
    // (A barrel roll spins the whole view all the way round from the seat; the chase view stays level.)
    camera.up.copy(up);
    camInit = false;
    return;
  }
  if (isBot) {
    // Over the robot's shoulder, far enough back to see what it's about to hit.
    // Pull back a little while flying on the jets, to see where you're going.
    botAir += ((isBot && !flight.onGround ? 1 : 0) - botAir) * (1 - Math.exp(-dt * 1.5));
    // A grown robot needs the camera farther back; in a car, go by the car's size (a shrunk robot in a normal car).
    const big = Math.max(flight.size || 1, flight.driving ? flight.driving / 2 : 0) ** 0.85;
    // Driving: farther back and higher, looking down on the car's roof, not just its bumper.
    const drv = 1 + 0.2 * (flight.driving || 0);
    const back = 28 * drv * (1 + 0.5 * botAir) * big;
    want = p.clone().addScaledVector(flatF, -back).add(new THREE.Vector3(0, 22 * drv * big * (1 + (big - 1) * 0.25), 0)); // higher too, to see over towers
    look = p.clone().addScaledVector(flatF, 14 * big).add(new THREE.Vector3(0, 9 * big, 0));
    if (potty.sitting > 0) {
      // On the toilet: look from the front, so the tank isn't in the way.
      const tk = big; // a grown robot on a grown toilet: same view, farther out
      want = p.clone().addScaledVector(flatF, 30 * tk).addScaledVector(flight.right, 12 * tk).add(new THREE.Vector3(0, 13 * tk, 0));
      look = p.clone().add(new THREE.Vector3(0, 7 * tk, 0));
    }
  } else {
    // Behind and well above, looking down a little: you see the top of the
    // wings (or rotor), not just the tail.
    // A grown parked plane you took gets the camera farther back, in proportion.
    // The balloon is tall: farther back, looking up toward its middle.
    const k = plane.parked?.scale || plane.camK || 1;
    want = p.clone().addScaledVector(f, -25 * k).addScaledVector(flatF, -2 * k).add(new THREE.Vector3(0, 12.5 * k, 0));
    look = p.clone().addScaledVector(f, 10 * k).add(new THREE.Vector3(0, 1.5 * k + (plane.camLookY || 0), 0));
  }
  if (flight.crashed) {
    // Pull back and up so the whole wreck is in view.
    look = debris.length ? debris[0].mesh.position.clone() : p.clone();
    const away = camPos.clone().sub(look).setY(0);
    if (away.lengthSq() < 1) away.set(0, 0, 1);
    want = look.clone().addScaledVector(away.normalize(), 45).add(new THREE.Vector3(0, 22, 0));
  }
  const ground = world.heightAt(want.x, want.z) + 3;
  want.y = Math.max(want.y, ground);
  // Smooth the camera's offset from the vehicle (not its world position), so the
  // camera stays the same distance behind at any speed, turbo included.
  const wantOff = want.clone().sub(p);
  const lookOff = look.clone().sub(p);
  if (!camInit) {
    camOff.copy(wantOff);
    camLookOff.copy(lookOff);
    camInit = true;
  }
  const k = 1 - Math.exp(-dt * 7);
  camOff.lerp(wantOff, k);
  camLookOff.lerp(lookOff, 1 - Math.exp(-dt * 12));
  if (flight.crashed) {
    camPos.lerp(want, k);
    camLook.lerp(look, k);
  } else {
    camPos.copy(p).add(camOff);
    camLook.copy(p).add(camLookOff);
    camPos.y = Math.max(camPos.y, ground);
  }
  camera.position.copy(camPos);
  if (shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * shake * 2.4;
    camera.position.y += (Math.random() - 0.5) * shake * 2.4;
    camera.position.z += (Math.random() - 0.5) * shake * 2.4;
    shake *= Math.exp(-dt * 6);
  }
  if (isBot && world.airport?.rooms && world.airport.inside(flight.pos)) world.airport.clampCamera(camera.position, flight.pos); // indoors: stay in the room, under the ceiling (after the shake)
  camera.up.set(0, 1, 0).lerp(up, isHeli ? 0.08 : 0.25).normalize();
  camera.lookAt(camLook);
}

// ------------------------------------------------------------------ minimap
// Map in the lower right: the city's ground texture, with major streets drawn on
// top in map colors and labeled with their names. Tap it (or press N) to enlarge.
const mm = $('minimap');
const mctx = mm.getContext('2d');
let bigMap = false;
const toggleMap = () => {
  bigMap = !bigMap;
  mm.classList.toggle('big', bigMap);
  mapClock = 1; // redraw right away
};
mm.addEventListener('click', toggleMap);

const ROAD_STYLE = {
  motorway: { color: '#e8590c', w: 7, rank: 0 },
  trunk: { color: '#f59f00', w: 6, rank: 1 },
  primary: { color: '#f2cd37', w: 5, rank: 2 },
  secondary: { color: '#ffffff', w: 4, rank: 3 },
  tertiary: { color: '#ffffff', w: 2.5, rank: 4 },
};
let majorRoads = [];
function computeMajorRoads() {
  return world.data.lines
    .filter((l) => ROAD_STYLE[l.k])
    .map((l) => {
      let minx = Infinity, minz = Infinity, maxx = -Infinity, maxz = -Infinity, len = 0;
      for (let i = 0; i < l.p.length; i += 2) {
        minx = Math.min(minx, l.p[i]); maxx = Math.max(maxx, l.p[i]);
        minz = Math.min(minz, l.p[i + 1]); maxz = Math.max(maxz, l.p[i + 1]);
        if (i) len += Math.hypot(l.p[i] - l.p[i - 2], l.p[i + 1] - l.p[i - 1]);
      }
      return { ...l, style: ROAD_STYLE[l.k], minx, minz, maxx, maxz, len };
    })
    .sort((a, b) => b.style.rank - a.style.rank); // draw big roads last (on top)
}

let mapClock = 1;
const textWidths = new Map();
function drawMinimap() {
  const W = mm.width;
  const range = bigMap ? 11000 : 3500; // meters shown across
  const k = W / range;
  const src = world.mapCanvas;
  const sx = src.width / world.sizeX;
  const sz = src.height / world.sizeZ;
  const p = plane.group.position;
  const toMap = (x, z) => [(x - p.x) * k + W / 2, (z - p.z) * k + W / 2];
  const inView = (r) => r.maxx > p.x - range / 2 && r.minx < p.x + range / 2 && r.maxz > p.z - range / 2 && r.minz < p.z + range / 2;

  mctx.save();
  mctx.fillStyle = '#58ab41';
  mctx.fillRect(0, 0, W, W);
  mctx.drawImage(src, (p.x + world.halfX - range / 2) * sx, (p.z + world.halfZ - range / 2) * sz,
    range * sx, range * sz, 0, 0, W, W);
  mctx.fillStyle = 'rgba(244, 244, 236, 0.45)'; // wash out the ground so streets stand out
  mctx.fillRect(0, 0, W, W);

  // Major streets: dark casing, then color.
  const visible = majorRoads.filter(inView);
  const scale = bigMap ? 0.7 : 1;
  mctx.lineCap = mctx.lineJoin = 'round';
  for (const pass of [0, 1]) {
    for (const r of visible) {
      mctx.lineWidth = (r.style.w + (pass ? 0 : 2.5)) * scale;
      mctx.strokeStyle = pass ? r.style.color : 'rgba(27, 42, 52, 0.55)';
      mctx.beginPath();
      for (let i = 0; i < r.p.length; i += 2) {
        const [x, y] = toMap(r.p[i], r.p[i + 1]);
        i ? mctx.lineTo(x, y) : mctx.moveTo(x, y);
      }
      mctx.stroke();
    }
  }

  // Runway
  const rw = world.runway;
  mctx.strokeStyle = '#1b2a34';
  mctx.lineWidth = Math.max(5, rw.width * k);
  mctx.beginPath();
  mctx.moveTo(...toMap(rw.x - rw.fx * rw.length / 2, rw.z - rw.fz * rw.length / 2));
  mctx.lineTo(...toMap(rw.x + rw.fx * rw.length / 2, rw.z + rw.fz * rw.length / 2));
  mctx.stroke();

  // Street names, biggest roads first, skipping any that would overlap.
  const placed = [];
  const named = new Set();
  const labels = visible.filter((r) => r.n && r.style.rank <= (bigMap ? 2 : 4))
    .sort((a, b) => a.style.rank - b.style.rank || b.len - a.len);
  mctx.font = `700 ${bigMap ? 13 : 15}px system-ui, sans-serif`;
  mctx.textAlign = 'center';
  mctx.textBaseline = 'middle';
  for (const r of labels) {
    if (placed.length >= (bigMap ? 24 : 12)) break;
    if (named.has(r.n)) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    if (mid + 3 >= r.p.length) continue;
    const [x1, y1] = toMap(r.p[mid], r.p[mid + 1]);
    const [x2, y2] = toMap(r.p[mid + 2], r.p[mid + 3]);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    if (cx < 30 || cy < 30 || cx > W - 30 || cy > W - 30) continue;
    // Text widths are cached: big cities have thousands of named streets.
    const wk = mctx.font + r.n;
    let tw = textWidths.get(wk);
    if (tw === undefined) textWidths.set(wk, (tw = mctx.measureText(r.n).width + 8));
    let ang = Math.atan2(y2 - y1, x2 - x1);
    if (ang > Math.PI / 2) ang -= Math.PI;
    if (ang < -Math.PI / 2) ang += Math.PI;
    // Bounding box of the rotated label, for the overlap test.
    const hw = (Math.abs(Math.cos(ang)) * tw + Math.abs(Math.sin(ang)) * 22) / 2;
    const hh = (Math.abs(Math.sin(ang)) * tw + Math.abs(Math.cos(ang)) * 22) / 2;
    const box = [cx - hw, cy - hh, cx + hw, cy + hh];
    if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    placed.push(box);
    named.add(r.n);
    mctx.save();
    mctx.translate(cx, cy);
    mctx.rotate(ang);
    mctx.lineWidth = 4;
    mctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    mctx.strokeText(r.n, 0, 0);
    mctx.fillStyle = '#1b2a34';
    mctx.fillText(r.n, 0, 0);
    mctx.restore();
  }

  // Landmarks
  for (const l of world.landmarks) {
    const [x, y] = toMap(l.x, l.z);
    if (x < -10 || y < -10 || x > W + 10 || y > W + 10) continue;
    mctx.fillStyle = '#f2cd37';
    mctx.strokeStyle = '#1b2a34';
    mctx.lineWidth = 2;
    mctx.beginPath();
    mctx.arc(x, y, 6, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
  }

  // Pins (address, Denny's) and the runway; arrows at the edge when off the map.
  // (During a Beer Run shift only the delivery target is marked.)
  const pins = [...(play() ? [] : [...world.locators.map((l) => ({ x: l.x, z: l.z, color: '#' + l.color.toString(16).padStart(6, '0'), name: l.name })),
    { ...(world.airport ? world.airport.pinPos() : { x: rw.x, z: rw.z }), color: '#1b2a34', name: 'Airport' },
    ...(train && !trainOn ? [{ x: train.stations[0].entrance.x, z: train.stations[0].entrance.z, color: '#1d6fd8', name: '🚆 Train' }] : [])]), ...pings.map((pg) => ({ x: pg.x, z: pg.z, color: pg.color, name: `📍 ${pg.name}` }))];
  mctx.font = '700 14px system-ui, sans-serif';
  for (const pin of pins) {
    let [x, y] = toMap(pin.x, pin.z);
    const off = x < 14 || y < 14 || x > W - 14 || y > W - 14;
    if (off) {
      const dx = x - W / 2;
      const dy = y - W / 2;
      const a = Math.atan2(dy, dx);
      const f = (W / 2 - 16) / Math.max(Math.abs(dx), Math.abs(dy));
      x = W / 2 + dx * f;
      y = W / 2 + dy * f;
      mctx.save();
      mctx.translate(x, y);
      mctx.rotate(a);
      mctx.fillStyle = pin.color;
      mctx.strokeStyle = '#fff';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.moveTo(12, 0);
      mctx.lineTo(-7, -8);
      mctx.lineTo(-7, 8);
      mctx.closePath();
      mctx.fill();
      mctx.stroke();
      mctx.restore();
      continue;
    }
    mctx.fillStyle = pin.color;
    mctx.strokeStyle = '#fff';
    mctx.lineWidth = 3;
    mctx.beginPath();
    mctx.arc(x, y - 14, 9, Math.PI * 0.8, Math.PI * 2.2);
    mctx.lineTo(x, y);
    mctx.closePath();
    mctx.fill();
    mctx.stroke();
    if (pin.name !== 'Airport') {
      mctx.lineWidth = 4;
      mctx.strokeStyle = '#fff';
      const leftSide = x + 12 + mctx.measureText(pin.name).width > W - 6;
      mctx.textAlign = leftSide ? 'right' : 'left';
      const tx = leftSide ? x - 12 : x + 12;
      mctx.strokeText(pin.name, tx, y - 14);
      mctx.fillStyle = pin.color;
      mctx.fillText(pin.name, tx, y - 14);
      mctx.textAlign = 'center';
    }
  }

  // Robot mode: things to grab show as small yellow squares.
  if (isBot) {
    mctx.fillStyle = '#ffe14d';
    mctx.strokeStyle = '#1b2a34';
    mctx.lineWidth = 1.5;
    for (const it of rampage.mapMarks(p.x, p.z, range / 2)) {
      const [x, y] = toMap(it.x, it.z);
      mctx.fillRect(x - 4, y - 4, 8, 8);
      mctx.strokeRect(x - 4, y - 4, 8, 8);
    }
  }

  // Giant squids within 400 m: a ripple mark (red and pulsing when awake).
  for (const s of squid?.marks(p.x, p.z) || []) {
    const [x, y] = toMap(s.x, s.z);
    const r = Math.max(10, 18 * k);
    const pulse = s.awake ? 0.5 + 0.5 * Math.sin(performance.now() / 150) : 0;
    mctx.lineWidth = 2.5;
    mctx.strokeStyle = s.awake ? `rgba(255, 60, 90, ${0.6 + 0.4 * pulse})` : 'rgba(30, 40, 90, 0.75)';
    for (const f of [0.55, 1, 1.45]) {
      mctx.beginPath();
      mctx.arc(x, y, r * f * (1 + pulse * 0.15), 0, Math.PI * 2);
      mctx.stroke();
    }
    mctx.font = '16px system-ui, sans-serif';
    mctx.fillText('🦑', x, y + 6);
  }

  // Beer Run: the followed order's route as a dashed line, then each stop in
  // its order's color with the letter (squares load, circles deliver).
  const route = play()?.mapRoute();
  if (route) {
    mctx.setLineDash([10, 8]);
    mctx.lineWidth = 4;
    mctx.strokeStyle = route.color;
    mctx.beginPath();
    mctx.moveTo(W / 2, W / 2);
    for (const pt of route.points) mctx.lineTo(...toMap(pt.x, pt.z));
    mctx.stroke();
    mctx.setLineDash([]);
  }
  for (const m of play()?.mapMarks() || []) {
    let [x, y] = toMap(m.x, m.z);
    const off = x < 14 || y < 14 || x > W - 14 || y > W - 14;
    if (off && !m.guide) continue;
    if (off) {
      const dx = x - W / 2;
      const dy = y - W / 2;
      const f = (W / 2 - 16) / Math.max(Math.abs(dx), Math.abs(dy));
      x = W / 2 + dx * f;
      y = W / 2 + dy * f;
    }
    const r = m.guide ? 15 : 11;
    mctx.globalAlpha = m.later ? 0.6 : 1;
    mctx.fillStyle = m.color;
    mctx.strokeStyle = m.guide ? '#fff' : '#1b2a34';
    mctx.lineWidth = 3;
    mctx.beginPath();
    if (m.kind === 'brewery') mctx.rect(x - r, y - r, r * 2, r * 2);
    else mctx.arc(x, y, r, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
    mctx.globalAlpha = 1;
  }

  // Other players
  for (const pl of mp.visible(settings.city)) {
    let [x, y] = toMap(pl.pos.x, pl.pos.z);
    const off = x < 12 || y < 12 || x > W - 12 || y > W - 12;
    if (off) {
      const dx = x - W / 2;
      const dy = y - W / 2;
      const f = (W / 2 - 14) / Math.max(Math.abs(dx), Math.abs(dy));
      x = W / 2 + dx * f;
      y = W / 2 + dy * f;
    }
    mctx.fillStyle = pl.color;
    mctx.strokeStyle = '#fff';
    mctx.lineWidth = 3;
    mctx.beginPath();
    mctx.arc(x, y, off ? 7 : 10, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
  }

  // Plane arrow
  mctx.translate(W / 2, W / 2);
  mctx.rotate(THREE.MathUtils.degToRad(flight.heading));
  mctx.fillStyle = '#c91a09';
  mctx.strokeStyle = '#fff';
  mctx.lineWidth = 3;
  mctx.beginPath();
  mctx.moveTo(0, -16);
  mctx.lineTo(12, 13);
  mctx.lineTo(0, 6);
  mctx.lineTo(-12, 13);
  mctx.closePath();
  mctx.fill();
  mctx.stroke();
  mctx.restore();
  mctx.font = '800 18px system-ui, sans-serif';
  mctx.lineWidth = 4;
  mctx.strokeStyle = '#1b2a34';
  mctx.strokeText('N', W / 2, 18);
  mctx.fillStyle = '#fff';
  mctx.fillText('N', W / 2, 18);
}

// ------------------------------------------------------------------ HUD
let msgTimer = 0;
function message(html, seconds = 3) {
  $('message').innerHTML = html;
  msgTimer = seconds;
}
const wasOnGround = { v: true };
const touch = { vy: 0 }; // sink rate just before touching down
function updateHud(dt) {
  const p = plane.group.position;
  $('spd').textContent = Math.round(flight.speed * 2.237); // m/s -> mph
  $('alt').textContent = Math.round((p.y - plane.gearHeight + world.baseElevation) * 3.281).toLocaleString();
  const hdg = Math.round(flight.heading) % 360;
  $('hdg').textContent = compass(hdg);
  $('hdgDeg').textContent = `${String(hdg).padStart(3, '0')}°`;
  $('thrFill').style.width = `${Math.round((flight.throttle || 0) * 100)}%`;
  $('compassRose').style.setProperty('--h', flight.heading.toFixed(1)); // N points north, up is where you're heading
  updateBuddies();
  updateAutoLandButton();
  updateAirportPrompt(dt);
  updateDriveButton();
  if (plane?.airliner || !$('airOps').hidden) updateAirHud();

  let best = null;
  let bestD = 700;
  for (const l of world.landmarks) {
    const d = Math.hypot(l.x - p.x, l.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  $('over').textContent = best ? `Over ${best.name}` : '';
  // Logbook: flying (or walking) within 250 m of a landmark finds it.
  if (best && bestD < 250 && !logbook.landmarks[`${settings.city}:${best.name}`]) {
    logbook.landmarks[`${settings.city}:${best.name}`] = 1;
    saveLogbook();
    const here = world.landmarks.filter((l) => logbook.landmarks[`${settings.city}:${l.name}`]).length;
    if (!play()) toast(`📍 Found ${best.name} (${here} of ${world.landmarks.length} here)`, '#f2cd37');
    checkUnlocks();
  }

  if (!flight.onGround) touch.vy = flight.verticalSpeed;
  if (!flight.crashed) {
    const agl = p.y - plane.gearHeight - world.heightAt(p.x, p.z);
    if (isBot) wasOnGround.v = flight.onGround; // a robot jumping isn't a takeoff or a landing
    if (wasOnGround.v && !flight.onGround && agl > 1) message('Airborne! 🛫', 2);
    if (!wasOnGround.v && flight.onGround) {
      const hp = data.helipad;
      const onPad = isHeli && hp && Math.hypot(p.x - hp.x, p.z - hp.z) < 14;
      // Rate the touchdown: how gently, and (on the runway) how close to the centerline.
      const rw = world.runway;
      const onRunway = world.isOnRunway(p.x, p.z);
      const off = Math.abs(-(p.x - rw.x) * rw.fz + (p.z - rw.z) * rw.fx);
      const sink = Math.abs(touch.vy);
      let stars = sink < 2 ? 3 : sink < 5 ? 2 : 1;
      if (onRunway && off > rw.width * 0.3 && stars > 1) stars--;
      const word = ['', 'Firm one!', 'Smooth!', 'Butter!'][stars];
      const where = onPad ? 'Right on the helipad! 🚁' : flight.onWater ? 'Splashdown! 🌊' : onRunway ? 'On the runway 🛬' : 'Landed in a field';
      message(`${where} ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ${word}<small>${(sink * 197).toFixed(0)} ft/min${onRunway ? ` · ${off.toFixed(0)} m off the centerline` : ''}</small>`, 4);
      if (flight.onWater) sound.noiseHit('splash');
      rgLanded({ sink, off, onRunway, p });
      if (stars === 3) {
        logbook.butter++;
        saveLogbook();
        sound.blip('star');
        checkUnlocks();
      }
    }
    if (flight.canStall !== false && !autoLand && !flight.onGround && flight.speed < 26 && flight.forward.y > -0.3) {
      message('STALL — lower the nose!', 0.3);
    }
    if (Math.abs(p.x) > world.halfX + 1500 || Math.abs(p.z) > world.halfZ + 1500) {
      message(`Leaving ${data.name.split(',')[0]} — turn back!`, 0.3);
    }
  }
  wasOnGround.v = flight.onGround;
  if (msgTimer > 0) {
    msgTimer -= dt;
    if (msgTimer <= 0) $('message').innerHTML = '';
  }

}

// ------------------------------------------------------------------ other players
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];
const fmtDist = (m) => (m < 300 ? `${Math.round(m * 3.281)} ft` : `${(m / 1609).toFixed(m < 16000 ? 1 : 0)} mi`);
/** One chip per other player: an arrow pointing to them (relative to where you're
 *  heading) and how far away they are. Players in the other city show where they are. */
function updateBuddies() {
  const box = $('buddies');
  const players = [...mp.players.values()];
  while (box.children.length > players.length) box.lastChild.remove();
  while (box.children.length < players.length) {
    const el = document.createElement('div');
    el.className = 'buddy';
    el.innerHTML = '<span class="arrow">➤</span><span class="txt"><span class="who"></span> <span class="far"></span></span>';
    box.appendChild(el);
  }
  const p = plane.group.position;
  players.forEach((pl, i) => {
    const el = box.children[i];
    el.style.setProperty('--c', pl.color);
    const arrow = el.querySelector('.arrow');
    // Names come from other players: set as text, never as HTML.
    el.querySelector('.who').textContent = pl.name;
    const far = el.querySelector('.far');
    if (pl.city !== settings.city) {
      arrow.style.transform = '';
      arrow.textContent = '✈';
      far.textContent = `in ${CITIES[pl.city] || 'another city'}`;
      return;
    }
    const dx = pl.pos.x - p.x;
    const dz = pl.pos.z - p.z;
    const bearing = (THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) + 360) % 360; // 0 = north
    const rel = bearing - flight.heading;
    arrow.textContent = '▲';
    arrow.style.transform = `rotate(${rel}deg)`;
    const up = pl.pos.y - p.y;
    const alt = Math.abs(up) > 30 ? ` ${up > 0 ? '↑' : '↓'}${Math.round(Math.abs(up) * 3.281)} ft` : '';
    far.textContent = `${fmtDist(Math.hypot(dx, dz))} ${compass(bearing)}${alt}${pl.cash != null ? ` · 💰$${pl.cash.toLocaleString()}` : ''}`;
  });
}

// ------------------------------------------------------------------ labels
// Landmark labels and map pins, placed over the 3D view. They never cover the
// vehicle (they fade out where it is) and never stack on top of each other:
// map pins win, then the nearest landmarks.
const _v = new THREE.Vector3();
function vehicleScreenRect() {
  const p = plane.group.position;
  _v.copy(p).project(camera);
  if (_v.z > 1) return null;
  const dist = camera.position.distanceTo(p);
  const focal = viewH() / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const r = (5 / Math.max(dist, 1)) * focal + 8; // vehicle radius in pixels, plus a margin
  const x = (_v.x * 0.5 + 0.5) * viewW();
  const y = (-_v.y * 0.5 + 0.5) * viewH();
  return [x - r, y - r, x + r, y + r];
}
function updateLabels() {
  const p = plane.group.position;
  const maxDist = viewH() < 500 ? 2500 : 5000;
  const items = [];
  const shift = !!play() && gameMode() !== 'rampage'; // during a game the target is the only place tagged
  world.locators.forEach((l, i) => {
    if (shift) return void (pinEls[i].style.display = 'none');
    const d = Math.hypot(l.x - p.x, l.z - p.z);
    pinEls[i].textContent = `📍 ${l.name} · ${d < 1000 ? Math.round(d) + ' m' : (d / 1609).toFixed(1) + ' mi'}`;
    items.push({ el: pinEls[i], x: l.x, y: l.y + 170, z: l.z, d, pin: true });
  });
  world.landmarks.forEach((l, i) => {
    if (shift) return void (labelEls[i].style.display = 'none');
    const d = Math.hypot(l.x - p.x, l.z - p.z);
    items.push({ el: labelEls[i], x: l.x, y: l.y + 40 + d * 0.01, z: l.z, d, pin: false, hide: d > maxDist });
  });
  if (beerRun) items.push(...beerRun.labelItems(p));
  if (game) items.push(...game.labelItems(p));
  if (potty.need) {
    const t = nearestToilet();
    const d = Math.hypot(t.x - p.x, t.z - p.z);
    pottyLabel.textContent = `🚽 Toilet · ${fmtDist(d)}`;
    items.push({ el: pottyLabel, x: t.x, y: t.y + 60, z: t.z, d, pin: true });
  } else {
    pottyLabel.style.display = 'none';
  }
  if (kegBeam.visible) {
    const ks = kegSpot();
    if (ks) {
      const d = Math.hypot(ks.x - p.x, ks.z - p.z);
      kegLabel.textContent = `🍺 ${ks.what}${ks.name ? `: ${ks.name}` : ''} · ${fmtDist(d)}`;
      items.push({ el: kegLabel, x: ks.x, y: (ks.y ?? world.heightAt(ks.x, ks.z)) + 80, z: ks.z, d, pin: true });
    }
  } else kegLabel.style.display = 'none';
  if (squid) items.push(...squid.labelItems(p, fmtDist)); // the giant squids' deep navy markers
  for (const pg of pings) {
    const d = Math.hypot(pg.x - p.x, pg.z - p.z);
    pg.label.textContent = `📍 ${pg.name} · ${fmtDist(d)}`;
    items.push({ el: pg.label, x: pg.x, y: pg.y + 60, z: pg.z, d, pin: true });
  }
  for (const pl of mp.visible(settings.city)) {
    if (!pl.label) {
      pl.label = document.createElement('div');
      pl.label.className = 'label player';
      $('labels').appendChild(pl.label);
    }
    pl.label.style.setProperty('--pin', pl.color);
    // Name, with their latest emote for a few seconds.
    const it = rgGame?.game === 'tag' && rgGame.phase === 'live' && rgScores?.[pl.id]?.it;
    const emo = pl.emote && performance.now() < pl.emote.until ? pl.emote.text : it ? '🧟' : '';
    if (pl.label.dataset.k !== pl.name + emo) {
      pl.label.dataset.k = pl.name + emo;
      pl.label.replaceChildren(...(emo ? [Object.assign(document.createElement('span'), { className: 'emo', textContent: emo })] : []), pl.name);
    }
    const d = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z);
    const above = pl.bot && !pl.ride ? 13 * (pl.size || 1) + 4 : 4.5; // over a grown robot's head, not inside it
    items.push({ el: pl.label, x: pl.pos.x, y: pl.pos.y + above, z: pl.pos.z, d, pin: true, player: true });
  }
  for (const el of document.querySelectorAll('.label.player')) {
    if (![...mp.players.values()].some((pl) => pl.label === el && pl.city === settings.city)) el.style.display = 'none';
  }
  // Other players' name tags first (always shown), then map pins, then nearest landmarks.
  items.sort((a, b) => (!!b.player - !!a.player) || (b.pin - a.pin) || a.d - b.d);
  const placed = [];
  if (msgTimer > 0 && $('message').textContent) {
    const r = $('message').getBoundingClientRect(); // keep tags out from under the big message
    placed.push([r.left, r.top, r.right, r.bottom]);
  }
  const veh = running && CAMS[camMode] !== 'cockpit' ? vehicleScreenRect() : null;
  const hit = (r, q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1];
  for (const it of items) {
    _v.set(it.x, it.y, it.z).project(camera);
    if (it.hide || _v.z > 1 || Math.abs(_v.x) > 1.15 || Math.abs(_v.y) > 1.15) {
      it.el.style.display = 'none';
      continue;
    }
    const x = (_v.x * 0.5 + 0.5) * viewW();
    const y = (-_v.y * 0.5 + 0.5) * viewH();
    it.el.style.display = '';
    const w = it.el.offsetWidth;
    const h = it.el.offsetHeight + 6;
    const rect = [x - w / 2, y - h, x + w / 2, y]; // labels sit above their point
    if (!it.player && placed.some((q) => hit(rect, q))) {
      it.el.style.display = 'none';
      continue;
    }
    placed.push(rect);
    it.el.style.left = `${x}px`;
    it.el.style.top = `${y}px`;
    const fade = it.pin ? 1 : THREE.MathUtils.clamp(1.4 - it.d / 4000, 0.3, 1);
    it.el.style.opacity = String(!it.player && veh && hit(rect, veh) ? 0.08 : fade);
  }
}

// ------------------------------------------------------------------ game flow
let running = false;
let crashTimer = 0;
// On a phone: choose tilt or touch-stick steering before starting.
let phoneSteering = 'tilt';
try {
  phoneSteering = localStorage.getItem('legosky.steering') || 'tilt';
} catch {}
function setPhoneSteering(mode) {
  phoneSteering = mode;
  for (const [id, m] of [['ctlTilt', 'tilt'], ['ctlStick', 'stick']]) {
    $(id).classList.toggle('on', m === mode);
    $(id).setAttribute('aria-pressed', String(m === mode));
  }
  try {
    localStorage.setItem('legosky.steering', mode);
  } catch {}
}
if (input.isTouch && !__PSG1__) {
  document.body.classList.add('is-touch');
  $('phoneControls').hidden = false;
  $('phoneBtn').hidden = true; // you're already on the phone
  setPhoneSteering(phoneSteering);
  $('ctlTilt').onclick = () => setPhoneSteering('tilt');
  $('ctlStick').onclick = () => setPhoneSteering('stick');
}

/** Reset the flight to an airborne state (used by respawn); keeps the session running. */
function airborneRestart() {
  autoLand = null;
  if (plane.batmobile) setBatForm(false); // a car never drops from the sky: the flying car
  flight.resetAirborne();
  tilt = 0;
  boosterLevel = 0;
}

function start(airborne, { lesson = false, roomGame = false, noLesson = false } = {}) {
  // Runs inside the tap, so the motion-sensor permission prompt is allowed here.
  if (input.isTouch) input.setTilt(phoneSteering === 'tilt').then((on) => on && !isBot && !coach && message('Tilt to steer — tap CENTER to re-center', 3));
  leaveBot();
  endHover(); // the shuttle starts in flight mode
  potty.sitting = 0;
  rampage.reset(); // a fresh start puts the city back together
  trip?.reset(); // and the airport trip starts over (barriers and gate doors closed)
  airOps = null;
  world.taxiRoute = null;
  if (trainOn) {
    train.leave();
    trainOn = false;
    bot.model.group.visible = isBot;
  }
  clearTaxiArrows();
  pushTug?.removeFromParent();
  pushTug = null;
  for (const br of world.airport?.bridges || []) br.want = 1;
  if (takenPlane) {
    // The parked plane goes back where it was, and you get your own vehicle back.
    props.drop(takenPlane.it, takenPlane.x, takenPlane.z, takenPlane.yaw);
    mpShareProp('prop', takenPlane.it);
    if (settings.vehicle !== takenPlane.prevVehicle) {
      settings.vehicle = takenPlane.prevVehicle;
      saveSettings();
    }
    takenPlane = null;
    buildVehicle();
  }
  if (ownStale) {
    ownStale = false;
    buildVehicle();
  }
  clearLeftBehind(); // a restart gives you your vehicle; nothing left parked
  bot.walk.setSize(1); // and the robot back to normal size
  rampage.power = 1;
  updateBotHud();
  clearDebris();
  autoLand = null;
  trail = [];
  if (plane.batmobile) setBatForm(!airborne); // "Take off": the car at the runway; "Start in the air": the flying car
  airborne ? flight.resetAirborne() : flight.reset();
  snapToGoogleGround();
  input.syncThrottle(flight.throttle);
  tilt = flight.onGround && !isHeli && !plane.level ? GROUND_TILT : 0;
  floatsAnim = 0;
  wasOnGround.v = flight.onGround;
  crashTimer = 0;
  camInit = false;
  pausedFlight = false;
  camera.clearViewOffset();
  $('menu').hidden = true;
  $('hud').hidden = $('labels').hidden = false;
  $('touch').hidden = !input.isTouch;
  $('crashBox').hidden = true;
  input.syncThrottle(flight.throttle); // again now that the slider is visible and has a size
  // Helicopter on a touch screen: the stick only steers; LIFT starts at hold height.
  if (isHeli && input.isTouch) input.touchLift = 0;
  input.resetLift();
  if (input.isTouch) {
    document.body.classList.add('touch-play');
    // Go fullscreen and hold landscape where the browser allows it (Android Chrome).
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  }
  sound.start();
  running = true;
  $('beerEnd').hidden = true;
  logbook.cities[settings.city] = 1;
  saveLogbook();
  if (roomGame || startGame()) {
    if (coach) endCoach(false);
    return;
  }
  // First time (or from Settings): the flying lesson walks you through it.
  let seen = true;
  try {
    seen = !!localStorage.getItem('legosky.lesson');
  } catch {}
  if (lesson || (!seen && !noLesson && !airborne && !flight.isCar && !new URLSearchParams(location.search).has('debug'))) return startCoach(); // (the flying lesson is for flying)
  if (coach) endCoach(false);
  message(airborne ? `Welcome to ${data.name.split(',')[0]}!`
    : flight.isCar ? `${VEHICLE_ICON[settings.vehicle] || '🦇'} ${plane.carName || VEHICLE_NAMES.bat}!<small>${isPsg1() || padPlay ? 'Left stick: gas and steering' : input.isTouch ? 'Stick: gas and steering' : 'W/S: gas and reverse · A/D steer · Space handbrake'} · change once to fly, twice for the robot</small>`
    : plane.balloon ? `🎈 ${input.isTouch ? 'Push LIFT up to fire the burner and rise!' : isPsg1() || padPlay ? 'Right stick up: burner on, up you go!' : 'Hold W to fire the burner and rise, S to sink'}<small>The wind blows a different way at each height</small>`
    : isHeli ? (input.isTouch ? 'Push LIFT up to take off!' : isPsg1() || padPlay ? 'Right stick up to lift off, left stick up for speed!' : 'Hold W to lift off, Shift for speed!')
      : `Runway ${world.runway.names?.[0] ?? ''} — full throttle to take off!`, 3);
}
// ------------------------------------------------------------------ menu
// The menu sits on the left; the rest of the screen is a live preview of the
// chosen vehicle, look and city. Choices apply right away (no page reload).
let building = false;
let pausedFlight = false; // a flight is waiting behind the menu (Resume)
const SEGS = [['segCity', 'city'], ['segVehicle', 'vehicle'], ['segLook', 'look']];
function updateMenu() {
  document.title = `Lego Sky · ${data.name}`;
  $('subtitle').textContent = `${VEHICLE_NAMES[settings.vehicle]} over ${data.name}`;
  const pad = isHeli && data.helipad && settings.vehicle !== 'balloon'; // (the balloon starts beside the runway: an envelope won't fit on a helipad)
  const base = pad ? data.helipad.name : data.airport;
  $('startRunway').textContent = pausedFlight
    ? `Restart at the ${pad ? 'helipad' : 'runway'}`
    : `${isHeli ? 'Lift off from' : 'Take off from'} ${base}`;
  $('startAir').textContent = pausedFlight ? 'Restart in the air' : 'Start in the air over downtown';
  $('resumeBtn').hidden = !pausedFlight;
  for (const [id, key] of SEGS) {
    for (const b of $(id).querySelectorAll('button')) {
      const on = b.dataset.v === settings[key];
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      const locked = mp.room && mp.settings && key !== 'vehicle' && !mp.isHost; // (the host changes them for everyone)
      b.disabled = building || locked || (b.dataset.v === 'google' && !HAS_GOOGLE);
      b.title = locked ? 'Set by the room. Leave the room to change it.' : '';
    }
  }
  $('roomLock').hidden = !(mp.room && mp.settings) || mp.isHost; // (the host can change them for everyone)
  // Games: Beer Run only where the city has it.
  const mode = gameMode();
  for (const b of $('segMode').querySelectorAll('button')) {
    const on = b.dataset.v === mode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = building;
    if (b.dataset.v === 'beer') b.hidden = !data.beerRun;
    if (b.dataset.v === 'squid') b.hidden = !squid?.spots.length; // no squid in this city: no Squid Hunt
  }
  const jetCard = $('segVehicle').querySelector('[data-v="airliner"]');
  if (jetCard) jetCard.hidden = !logbook.airlinerTakeoffs && settings.vehicle !== 'airliner'; // unlocked by a takeoff from a gate
  $('beerIntro').hidden = mode === 'free';
  $('modeIntro').innerHTML = MODE_INTRO[mode] || '';
  $('startAir').hidden = mode === 'rampage' || mode === 'rings';
  // At an airport with a walk-in terminal: start there as the robot (at DIA, beside the train).
  $('startTrain').hidden = mode !== 'free' || !world?.airport?.tf;
  $('startTrain').textContent = train ? `🚆 Start at the train (${train.stations[0].label})` : `🧳 Start at the airport terminal`;
  if (mode !== 'free' && !pausedFlight) {
    $('startRunway').textContent = { beer: `🍺 Start a shift from ${base}`, rings: '⭕ Start the Ring Race', rampage: '🤖 Start the Rampage', squid: '🦑 Start the Squid Hunt' }[mode];
    $('startAir').textContent = '🍺 Start a shift in the air';
  }
  if (mode !== 'free') watchBoard();
  renderLogbook();
  for (const b of $('segSky').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.v === prefs.sky);
    b.setAttribute('aria-pressed', String(b.dataset.v === prefs.sky));
  }
  $('segCity').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('previewText').textContent = `${VEHICLE_NAMES[settings.vehicle]} · ${LOOK_NAMES[settings.look]} · ${CITIES[settings.city]}`;
  $('previewBusy').hidden = !building;
  $('startRunway').disabled = $('startAir').disabled = $('startTrain').disabled = building;
  $('attrib').hidden = !google;
}
async function applySetting(key, value) {
  return applySettings({ [key]: value });
}
/** Change one or more settings and rebuild once. City and look are locked while in a room. */
/** Joined a room: switch to its city and look, then lock them. */
async function applyRoomSettings(r) {
  const changes = {};
  if (r.city in CITIES) changes.city = r.city;
  if (r.look in LOOK_NAMES && (r.look !== 'google' || HAS_GOOGLE)) changes.look = r.look;
  if (building) await new Promise((res) => { const iv = setInterval(() => !building && (clearInterval(iv), res()), 100); });
  if (running && Object.entries(changes).some(([k, v]) => settings[k] !== v)) {
    running = false; // a different world loads under you: back to the menu
    $('menu').hidden = false;
    $('hud').hidden = $('touch').hidden = $('labels').hidden = true;
  }
  await applySettings(changes, { force: true });
  updateMenu();
  if (Object.keys(changes).length) toast(`Room settings: ${CITIES[settings.city]} · ${LOOK_NAMES[settings.look]}`, '#2f8a45');
}
async function applySettings(changes, { force = false } = {}) {
  const roomLocked = mp.room && mp.settings && !force;
  if (roomLocked && mp.isHost) {
    // The room's host changes the city or look for everyone (it comes back from the relay).
    const share = Object.fromEntries(Object.entries(changes).filter(([k, v]) => (k === 'city' || k === 'look') && settings[k] !== v));
    if (Object.keys(share).length) mp.send({ t: 'room-settings', ...share });
  }
  const next = Object.entries(changes).filter(([k, v]) => settings[k] !== v && !(roomLocked && k !== 'vehicle'));
  if (building || !next.length) return;
  for (const [k, v] of next) settings[k] = v;
  saveSettings();
  const key = next.length === 1 && next[0][0] === 'vehicle' ? 'vehicle' : 'world';
  building = true;
  pausedFlight = false;
  updateMenu();
  if (key !== 'vehicle') {
    $('loadBar').style.width = '0%';
    $('loadText').textContent = `Loading ${CITIES[settings.city]}…`;
    $('loading').hidden = false;
  }
  try {
    if (key !== 'vehicle') await buildWorld();
    buildVehicle();
  } finally {
    building = false;
    $('loading').hidden = true;
    updateMenu();
  }
}
for (const [id, key] of SEGS) {
  for (const b of $(id).querySelectorAll('button')) b.onclick = () => applySetting(key, b.dataset.v);
}
// City cards show a satellite picture of their downtown.
for (const b of $('segCity').querySelectorAll('button')) {
  b.style.setProperty('--img', `url("${new URL(`cities/thumbs/${b.dataset.v}.jpg`, location.href).href}")`);
}
for (const b of $('segMode').querySelectorAll('button')) {
  b.onclick = () => {
    settings.mode = b.dataset.v;
    saveSettings();
    pausedFlight = false; // a different game: start fresh
    updateMenu();
    // Nothing can be smashed in Google 3D, so Rampage switches to the Lego look.
    if (settings.mode === 'rampage' && settings.look === 'google' && !(mp.room && mp.settings)) {
      toast('Rampage uses the Lego look (Google 3D buildings can\'t be smashed)', '#2f7fe0');
      applySetting('look', 'lego');
    }
  };
}
if (!HAS_GOOGLE) $('lookNote').hidden = false;
setInterval(() => {
  if (!google) return;
  const a = google.tiles.getAttributions?.() || [];
  $('attribText').textContent = a.filter((x) => x.type === 'string').map((x) => x.value).join(' · ');
}, 2000);
// ------------------------------------------------------------------ fly together (menu)
const MP_OK = SERVER_OK;
let mpName = '';
try {
  mpName = localStorage.getItem('legosky.name') || '';
} catch {}
$('mpName').value = mpName;
/** Joining with no name (or the default "Pilot"): ask for one first. */
function joinRoom(code, { asked = false } = {}) {
  const typed = $('mpName').value.trim();
  let askedBefore = false;
  try {
    askedBefore = !!localStorage.getItem('legosky.nameAsked');
  } catch {}
  if (!asked && (!typed || (/^pilot$/i.test(typed) && !askedBefore))) {
    $('nameAskInput').value = '';
    $('nameAsk').hidden = false;
    $('nameAsk').dataset.code = code;
    setTimeout(() => !input.pad() && $('nameAskInput').focus(), 50);
    return;
  }
  const name = typed || 'Pilot';
  try {
    localStorage.setItem('legosky.name', name);
  } catch {}
  mp.join(code, name);
  const q = new URLSearchParams(location.search);
  q.set('room', code);
  history.replaceState(null, '', `?${q}`);
}
// Open rooms on the server, listed with a Join button (the "lobby").
let openRooms = [];
let lobbyOk = true;
function watchLobby() {
  if (!MP_OK) return;
  const ws = new WebSocket(wsUrl('role=lobby'));
  ws.onopen = () => {
    lobbyOk = true;
    updateMpUi();
  };
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (m.t === 'rooms') openRooms = m.rooms;
    } catch {}
    updateMpUi();
  };
  ws.onclose = () => {
    lobbyOk = false;
    openRooms = [];
    updateMpUi();
    setTimeout(watchLobby, 5000);
  };
}
function updateMpUi() {
  if (data) updateMenu();
  $('mpOff').hidden = !!mp.room;
  $('mpOn').hidden = !mp.room;
  $('roomWho').hidden = !mp.room;
  $('mpNote').hidden = MP_OK;
  $('mpErr').hidden = !MP_OK || (lobbyOk && mp.status !== 'error');
  const rooms = $('mpRooms');
  const listed = mp.room ? [] : openRooms;
  rooms.hidden = !listed.length;
  rooms.innerHTML = '';
  for (const r of listed) {
    const li = document.createElement('li');
    const who = r.players.map((p) => p.name).join(', ');
    const where = r.city ? `${CITIES[r.city] || r.city} · ${LOOK_NAMES[r.look] || ''}`
      : [...new Set(r.players.map((p) => CITIES[p.city] || p.city))].join(' & ');
    li.innerHTML = '<div><b></b><span></span></div><button class="small-btn">Join</button>';
    li.querySelector('b').textContent = `${who}`;
    li.querySelector('span').textContent = `Room ${r.code} · ${where}`;
    li.querySelector('button').onclick = () => joinRoom(r.code);
    rooms.appendChild(li);
  }
  if (!mp.room) return;
  $('mpRoomCode').textContent = mp.room;
  $('mpStatus').textContent = { connecting: '· connecting…', on: '· connected', error: "· can't reach the server" }[mp.status] || '';
  $('mpStatus').classList.toggle('bad', mp.status === 'error');
  // Who's in the room, near the top of the menu.
  const count = 1 + mp.players.size;
  $('roomWhoCode').textContent = mp.room;
  $('roomWhoCount').textContent = mp.status === 'on' ? `· ${count} ${count === 1 ? 'player' : 'players'}` : $('mpStatus').textContent;
  const list = $('mpList');
  list.innerHTML = '';
  const row = (id, name, color, bits, you) => {
    const li = document.createElement('li');
    if (color) li.style.setProperty('--c', color);
    li.innerHTML = '<b></b><span></span>';
    const cups = mp.trophies?.[id] ? ` · ${mp.trophies[id]} 🏆` : '';
    li.querySelector('b').textContent = `${id === mp.host ? '👑 ' : ''}${name}${you ? ' (you)' : ''}${cups}`;
    li.querySelector('span').textContent = bits.filter(Boolean).join(' · ');
    list.appendChild(li);
  };
  row(mp.myId, mp.name || 'Pilot', null, [VEHICLE_NAMES[settings.vehicle], CITIES[settings.city]], true);
  for (const pl of mp.players.values()) {
    const doing = pl.crashed ? 'crashed' : pl.ride ? 'driving' : pl.bot ? 'robot' : '';
    row(pl.id, pl.name || 'Pilot', pl.color, [VEHICLE_NAMES[pl.vehicle], CITIES[pl.city], doing]);
  }
  if (mp.status === 'on' && !mp.players.size) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No one else yet. Send them the invite link!';
    list.appendChild(li);
  }
  updateRoomGamesUi();
}
$('mpCreate').onclick = () => joinRoom(randomRoomCode());
function finishNameAsk(keep) {
  const v = $('nameAskInput').value.trim().slice(0, 16);
  if (!keep && v) $('mpName').value = v;
  if (keep) $('mpName').value = 'Pilot';
  try {
    localStorage.setItem('legosky.nameAsked', '1'); // asked once: "Pilot" is their choice
  } catch {}
  $('nameAsk').hidden = true;
  joinRoom($('nameAsk').dataset.code, { asked: true });
}
$('nameAskOk').onclick = () => finishNameAsk(false);
$('nameAskSkip').onclick = () => finishNameAsk(true);
$('nameAskInput').addEventListener('keydown', (e) => e.key === 'Enter' && finishNameAsk(false));
$('mpJoin').onclick = () => {
  const code = $('mpCode').value.trim().toUpperCase();
  if (/^[A-Z]{4}$/.test(code)) joinRoom(code);
  else $('mpCode').focus();
};
$('mpCode').addEventListener('keydown', (e) => e.key === 'Enter' && $('mpJoin').onclick());
$('mpLeave').onclick = () => {
  mp.leave();
  const q = new URLSearchParams(location.search);
  q.delete('room');
  history.replaceState(null, '', `?${q}`);
};
$('mpCopy').onclick = async () => {
  const url = `${SITE}?room=${mp.room}&city=${settings.city}`;
  try {
    await navigator.clipboard.writeText(url);
    $('mpCopy').textContent = 'Copied!';
  } catch {
    prompt('Send this link:', url);
  }
  setTimeout(() => ($('mpCopy').textContent = 'Copy invite link'), 2000);
};
{
  const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  if (MP_OK && /^[A-Z]{4}$/.test(code)) {
    if (SPLIT_CHILD) mp.join(code, `Player ${SPLIT_CHILD}`);
    else joinRoom(code);
  }
  watchLobby();
  updateMpUi();
}

$('crashRetry').onclick = () => start(false);
$('crashRespawn').onclick = () => respawnHere();
input.on('respawn', () => respawnHere());
$('crashMenu').onclick = () => $('helpBtn').onclick();
$('resumeBtn').onclick = () => {
  pausedFlight = false;
  $('menu').hidden = true;
  $('hud').hidden = $('labels').hidden = false;
  $('touch').hidden = !input.isTouch;
  camera.clearViewOffset();
  running = true;
};
$('startRunway').onclick = () => start(false);
$('startAir').onclick = () => start(true);
$('startTrain').onclick = () => startAtTrain();
$('helpBtn').onclick = () => {
  running = false;
  pausedFlight = !flight.crashed;
  $('menu').hidden = false;
  $('hud').hidden = $('touch').hidden = $('labels').hidden = true;
  updateMenu();
};

// ------------------------------------------------------------------ games
// Beer Run (Fort Collins, src/beerrun.js), Ring Race and Rampage (src/games.js).
// Here: starting them, the shared HUD strip, the end card, personal bests and
// the leaderboards kept on the relay server (one per game and city).
const gameMode = () => ((settings.mode === 'beer' && !data?.beerRun) || (settings.mode === 'squid' && !squid?.spots.length) ? 'free' : settings.mode);
const beerOn = () => !!beerRun && gameMode() === 'beer';
/** The game in progress, if any. */
const play = () => (beerRun?.active ? beerRun : game?.active ? game : null);
const gameKey = (mode = gameMode()) => (mode === 'beer' ? 'beer' : `${mode}:${settings.city}`);
const GAME_UI = {
  beer: { over: "🍺 Shift's over!", fmt: (n) => `$${n.toLocaleString()}`, again: 'Run another shift' },
  rings: { over: '⭕ Race finished!', fmt: (n) => `${n.toLocaleString()} pts`, again: 'Race again' },
  rampage: { over: '🤖 Rampage over!', fmt: (n) => `${n.toLocaleString()} pts`, again: 'Rampage again' },
  squid: { over: '🦑 Squid Hunt over!', fmt: (n) => `${n.toLocaleString()} pts`, again: 'Hunt again' },
};
const MODE_INTRO = {
  beer: `Five-minute shift, one delivery at a time. Fly low through the brewery's <b class="amber">amber beam</b> (or land in it) to
    load kegs, then drop them at the shop's <b class="green">green beam</b> before the timer runs out. Early deliveries and
    on-time streaks pay more; crashing breaks your kegs.`,
  rings: `Fly through every ring in order, as fast as you can. The course runs from the airport around the city's landmarks.
    Beat the par time for ★★★.`,
  rampage: `Two minutes as a giant robot downtown. Smash buildings (taller pays more), throw cars, stomp from jet-jumps, and
    keep hitting things to build your combo.`,
  squid: `Four minutes against the giant squid boss: tougher, with two extra arms, and it never gives up. Watermelons
    (<kbd>Z</kbd>) 2 points, punches 1 to 3, thrown cars 3, stomps 4, the final blow 10, beating it 10 more. Pulled under: −3.`,
};

/** Start the chosen game right after a normal start (called from start()). */
function startGame() {
  game?.stop();
  game?.dispose();
  game = null;
  const mode = gameMode();
  const hooks = { toast, sound: (k) => sound.blip(k) };
  document.body.classList.toggle('beer', mode !== 'free');
  $('beerHud').hidden = mode === 'free';
  if (mode === 'beer') {
    beerRun.start(isHeli ? 4 : 6);
    message(`🍺 Shift started! Head for the <span style="color:#ffb300">amber beam</span><small>${isHeli ? 4 : 6} kegs fit in your ${isHeli ? 'copter' : 'plane'}</small>`, 4);
    return true;
  }
  beerRun?.stop();
  if (mode === 'rings') {
    // A big airport far out of town (DIA, SFO, Changi...): the course would be two rings
    // in a field, so the race starts in the air over downtown instead.
    const sq = world.landmarks[0];
    if (flight.onGround && !isHeli && sq && Math.hypot(world.runway.x - sq.x, world.runway.z - sq.z) > 10000) {
      if (plane.batmobile) setBatForm(false);
      flight.resetAirborne();
      tilt = 0;
      input.syncThrottle(flight.throttle);
      wasOnGround.v = false;
      camInit = false;
    }
    game = new RingRace(scene, world, $('labels'), { ...hooks, onEnd: (r) => endGame('rings', r.score, {
      title: r.stars ? `${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : 'Not finished', stars: r.stars,
      chips: [`⏱ ${fmtClock(r.time)} (par ${fmtClock(r.par)})`, `⭕ ${r.rings}/${r.total} rings`], note: fmtClock(r.time),
    }) });
    game.start(flight.pos, flight.heading, !isHeli);
    message(`⭕ Ring Race! ${game.rings.length} rings<small>Fly through the yellow ring, then the next. Par ${fmtClock(game.par)}</small>`, 4);
    return true;
  }
  if (mode === 'squid') {
    // The squid nearest downtown becomes the boss; you start 400 m out, 120 m up, facing it.
    const i = squid.bossIndex(world.landmarks[0]);
    squid.makeBoss(i);
    game = new SquidHunt(squid, { ...hooks, onEnd: (r) => {
      squid.endBoss();
      endGame('squid', r.score, {
        title: r.beaten ? `🦑 Beaten! ${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : r.stars ? `${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : 'No hits!', stars: r.stars,
        chips: [`🎯 ${r.hits} hits`, r.beaten ? `🏆 beaten in ${fmtClock(r.time)}` : '⏱ time ran out', `🌊 pulled under ${r.lost}×`],
        note: r.beaten ? `beaten ${fmtClock(r.time)}` : `${r.hits} hits`,
      });
    } });
    huntPlace(i, 0, 1, false, 400);
    game.start();
    message('🦑 SQUID HUNT! Four minutes<small>Throw watermelons (Z), punch it as the robot, throw cars at it</small>', 4);
    return true;
  }
  if (mode === 'rampage') {
    game = new RampageGame(rampage, { ...hooks, onEnd: (r) => endGame('rampage', r.score, {
      title: r.stars ? `${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : 'Nothing smashed!', stars: r.stars,
      chips: [`🏢 ${r.buildings} buildings`, `🚗 ${r.cars} cars`, `🌲 ${r.trees} trees`, `🎯 ${r.thrown} thrown`, `🔥 best combo ×${r.bestCombo.toFixed(1)}`],
      note: `${r.buildings} buildings`,
    }) });
    // Drop in downtown as the robot.
    const sq = world.landmarks[0];
    transform();
    finishMorph();
    flight.place(new THREE.Vector3(sq.x + 20, world.heightAt(sq.x + 20, sq.z + 20), sq.z + 20), 0, null);
    camInit = false;
    game.start();
    message('🤖 RAMPAGE! Two minutes: smash everything<small>Taller buildings pay more. Keep hitting to build your combo</small>', 4);
    return true;
  }
  return false;
}
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function updateBeerHud() {
  const g = play();
  if (!g) return;
  const h = g.hud(flight.pos, flight.heading);
  const hold = h.hold ? `🛢️ ${h.hold.loaded}/${h.hold.capacity}` : '';
  const stats = [h.cash, `⏱ ${h.clock}`, hold].filter(Boolean).join(' · ');
  $('beerCash').textContent = h.cash;
  $('beerClock').textContent = `⏱ ${h.clock}`;
  $('beerClock').classList.toggle('hurry', h.hurry);
  $('beerHold').textContent = hold;
  $('beerCombo').textContent = h.combo && `🔥${h.combo}`;
  $('beerHappy').textContent = h.happy;
  // What to do now: the step, where, which way and how long it has left.
  const m = h.mission;
  const mi = $('beerMission');
  mi.classList.toggle('waiting', !m);
  if (m) {
    mi.style.setProperty('--c', m.color);
    mi.querySelector('.beer-letter').textContent = m.icon;
    mi.querySelector('.step').textContent = m.step;
    mi.querySelector('.where').textContent = m.where;
    mi.querySelector('.next').textContent = m.next;
    mi.querySelector('.mini').textContent = `${stats}${m.next ? ` · ${m.next}` : ''}`;
    mi.querySelector('.arrow').style.transform = `rotate(${m.rel}deg)`;
    mi.querySelector('.dist').textContent = m.dist;
    mi.querySelector('.time').textContent = m.time;
    mi.querySelector('.time').classList.toggle('hurry', m.hurry);
    mi.querySelector('.beer-mbar').style.width = `${Math.max(0, m.frac) * 100}%`;
  } else {
    const idle = h.idle || { icon: '📋', step: 'NEXT DELIVERY', where: 'Coming in…' };
    mi.style.setProperty('--c', h.idle ? '#ff5fa2' : '#868e96');
    mi.querySelector('.beer-letter').textContent = idle.icon;
    mi.querySelector('.step').textContent = idle.step;
    mi.querySelector('.where').textContent = idle.where;
    mi.querySelector('.next').textContent = '';
    mi.querySelector('.mini').textContent = stats;
    mi.querySelector('.dist').textContent = mi.querySelector('.time').textContent = '';
    mi.querySelector('.beer-mbar').style.width = '0';
  }
  $('beerDwell').hidden = !h.dwell;
  if (h.dwell) {
    $('beerDwellArc').style.strokeDashoffset = String(119.4 * (1 - Math.min(1, h.dwell)));
    $('beerDwellArc').style.stroke = m?.color || '#ffb300';
    $('beerDwellText').textContent = h.dwellText;
  }
}

let lastShift = null;
/** Beer Run's end of shift. */
function endShift(stats) {
  const chips = [
    `🚚 ${stats.deliveries} deliver${stats.deliveries === 1 ? 'y' : 'ies'}`, `🛢️ ${stats.kegs} kegs`, `🔥 best streak ×${stats.bestCombo.toFixed(2).replace(/0$/, '')}`,
    stats.rush && `⚡ ${stats.rush} rush`, stats.vip && `⭐ ${stats.vip} VIP ($${stats.tips} tips)`,
    stats.missed && `⌛ ${stats.missed} missed`, stats.broken && `💥 ${stats.broken} kegs broken`,
  ].filter(Boolean);
  endGame('beer', stats.cash, { title: `🏅 ${stats.title}`, chips, note: `${stats.deliveries} deliveries`, stars: stats.cash >= 1500 ? 3 : stats.cash >= 600 ? 2 : stats.cash > 0 ? 1 : 0 });
}
/** The end card for any game: score, stars, personal best, the room, the leaderboard. */
function endGame(mode, score, { title, chips, note, stars = 0 }) {
  const ui = GAME_UI[mode];
  const key = gameKey(mode);
  lastShift = { cash: score, note, vehicle: settings.vehicle, posted: false, key, mode };
  running = false;
  pausedFlight = false;
  leaveBot();
  $('hud').hidden = $('touch').hidden = $('labels').hidden = true;
  $('beerHud').hidden = $('beerDwell').hidden = true;
  document.body.classList.remove('beer');
  sound.blip(stars ? 'star' : 'cash');
  $('beerEnd').querySelector('h2').textContent = ui.over;
  $('beerEndCash').textContent = ui.fmt(score);
  $('beerEndTitle').textContent = title;
  $('beerAgain').textContent = ui.again;
  const best = logbook.best[key] || 0;
  if (score > best) logbook.best[key] = score;
  if (stars > (logbook.stars[key] || 0)) logbook.stars[key] = stars;
  saveLogbook();
  $('beerEndBest').textContent = score > best ? (best ? `New personal best! (was ${ui.fmt(best)})` : 'Your first try: now beat it!')
    : `Personal best: ${ui.fmt(best)}`;
  $('beerEndBest').classList.toggle('new', score > best);
  $('beerEndStats').replaceChildren(...chips.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  // Flying with others: how everyone playing is doing right now.
  const others = [...mp.players.values()].filter((pl) => pl.cash != null);
  $('beerEndRoom').hidden = !others.length;
  $('beerEndRoom').replaceChildren(...[{ name: `${mp.name || 'You'} (you)`, cash: score, color: '#c91a09' }, ...others]
    .sort((x, y) => y.cash - x.cash)
    .map((pl, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--c', pl.color);
      li.textContent = `${i + 1}. ${pl.name} · ${ui.fmt(pl.cash)}`;
      return li;
    }));
  $('beerName').value = mp.name || mpName || '';
  $('beerPost').hidden = !BOARD_OK || score <= 0 || !navigator.onLine;
  $('beerSubmit').disabled = false;
  $('beerSubmit').textContent = 'Post my score';
  $('beerPlaced').hidden = true;
  watchBoard();
  renderBoard();
  $('beerEnd').hidden = false;
  checkUnlocks();
}
$('beerAgain').onclick = () => start(false);
$('beerMenu').onclick = () => {
  $('beerEnd').hidden = true;
  $('menu').hidden = false;
  updateMenu();
};

// Leaderboards: this week's and all-time best, shared by everyone on the server.
const BOARD_OK = SERVER_OK;
let board = null;
let boardTab = 'week';
let boardWs = null;
let boardKey = null;
function watchBoard() {
  const key = lastShift && !$('beerEnd').hidden ? lastShift.key : gameKey();
  if (!BOARD_OK || (boardWs && boardKey === key)) return;
  if (boardWs) {
    boardWs.onclose = null;
    boardWs.close();
  }
  board = null;
  boardKey = key;
  const ws = (boardWs = new WebSocket(wsUrl(`role=board&game=${encodeURIComponent(key)}`)));
  ws.onmessage = (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.t === 'board') {
      board = m;
      renderBoard();
    } else if (m.t === 'placed') {
      const r = m.week || m.all;
      $('beerPlaced').hidden = false;
      $('beerPlaced').textContent = m.week ? `🏆 You're #${m.week} this week${m.all ? ` and #${m.all} of all time` : ''}!`
        : r ? `🏆 #${r} of all time!` : 'Posted! Not in the top 10 yet. Try again!';
    }
  };
  ws.onclose = () => {
    boardWs = null;
    if (!navigator.onLine) {
      // Offline (the PSG1 app can be): say so instead of "Loading…" forever.
      board = null;
      $('beerBoard').innerHTML = '<li class="muted">Leaderboards need an internet connection. Your best scores are saved on this device.</li>';
      $('beerPost').hidden = true;
    }
    setTimeout(() => (!$('beerEnd').hidden || gameMode() !== 'free' ? watchBoard() : null), 5000);
  };
}
function renderBoard() {
  const fmt = GAME_UI[(boardKey || 'beer').split(':')[0]]?.fmt || ((n) => String(n));
  const list = board?.[boardTab] || [];
  const me = lastShift?.posted && lastShift;
  $('beerBoard').replaceChildren(...(list.length ? list.map((e) => {
    const li = document.createElement('li');
    const sc = document.createElement('span');
    sc.className = 'sc';
    sc.textContent = fmt(e.score);
    li.append(`${e.name} ${VEHICLE_ICON[e.vehicle] || '✈️'}${e.note ? ` · ${e.note}` : e.deliveries ? ` · ${e.deliveries} deliveries` : ''}`, sc);
    if (me && e.name === me.postedName && e.score === me.cash) li.className = 'me';
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'muted', textContent: board ? 'No scores yet. Be the first!' : 'Leaderboard needs the game server.' })]));
  const top = board?.week?.slice(0, 3) || [];
  $('beerTop3').textContent = top.length ? `🏆 This week: ${top.map((e, i) => `${i + 1}. ${e.name} ${fmt(e.score)}`).join('  ')}` : '';
}
for (const b of document.querySelectorAll('.beer-tabs button')) {
  b.onclick = () => {
    boardTab = b.dataset.b;
    for (const x of document.querySelectorAll('.beer-tabs button')) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-pressed', String(x === b));
    }
    renderBoard();
  };
}
$('beerSubmit').onclick = () => {
  const name = $('beerName').value.trim().slice(0, 16) || 'Pilot';
  if (!lastShift || lastShift.posted || boardWs?.readyState !== 1) return;
  boardWs.send(JSON.stringify({ t: 'score', name, score: lastShift.cash, note: lastShift.note, vehicle: lastShift.vehicle }));
  lastShift.posted = true;
  lastShift.postedName = name;
  try {
    localStorage.setItem('legosky.name', name);
  } catch {}
  $('beerSubmit').disabled = true;
  $('beerSubmit').textContent = 'Posted ✓';
};

// ------------------------------------------------------------------ logbook and paint jobs
// The logbook remembers (on this device) where you've been and what you've done;
// its totals unlock paint jobs for the vehicle and its robot.
const logbook = { cities: {}, landmarks: {}, stars: {}, best: {}, smashed: 0, butter: 0, ...(() => {
  try {
    return JSON.parse(localStorage.getItem('legosky.log') || '{}');
  } catch {
    return {};
  }
})() };
function saveLogbook() {
  try {
    localStorage.setItem('legosky.log', JSON.stringify(logbook));
  } catch {}
}
const logCount = () => ({
  cities: Object.keys(logbook.cities).length, landmarks: Object.keys(logbook.landmarks).length,
  stars: Object.values(logbook.stars).reduce((a, n) => a + n, 0), smashed: logbook.smashed, butter: logbook.butter,
  squid: logbook.squid || 0,
});
const PAINTS = [
  { id: 'classic', name: 'Classic', color: null, need: () => true, how: '' },
  { id: 'red', name: 'Fire Red', color: 0xd01712, need: (c) => c.landmarks >= 5, how: 'Find 5 landmarks' },
  { id: 'blue', name: 'Sky Blue', color: 0x2f7fe0, need: (c) => c.cities >= 3, how: 'Fly in 3 cities' },
  { id: 'green', name: 'Racing Green', color: 0x1f8a43, need: (c) => c.stars >= 5, how: 'Earn 5 ★ in games' },
  { id: 'black', name: 'Stealth', color: 0x23272b, need: (c) => c.smashed >= 100, how: 'Smash 100 things as the robot' },
  { id: 'silver', name: 'Chrome', color: 0xc9d0d6, need: (c) => c.butter >= 1, how: 'Make a ★★★ butter landing' },
  { id: 'purple', name: 'Royal Purple', color: 0x7a3fd0, need: (c) => c.landmarks >= 25, how: 'Find 25 landmarks' },
  { id: 'gold', name: 'Gold', color: 0xe8b923, need: (c) => c.stars >= 15, how: 'Earn 15 ★ in games' },
  { id: 'ink', name: 'Squid Ink', color: 0x2a1a4a, need: (c) => c.squid >= 1, how: 'Beat the giant squid' },
  { id: 'redorange', name: 'Red-Orange', color: 0xff5a1f, need: () => true, how: '' },
  { id: 'rainbow', name: 'Rainbow', rainbow: true, need: () => true, how: '' },
];
const ACCENT = { plane: 0xf2cd37, heli: 0xf0368f, jet: JET_ACCENT, bat: BAT_ACCENT, redbird: REDBIRD_ACCENT, bibi: BIBI_ACCENT, balloon: BALLOON_YELLOW, airliner: AIRLINER_TAIL }; // the part of each vehicle that takes the paint
const RAINBOW = [0xff2a2a, 0xff8c1a, 0xffd21f, 0x2fc44a, 0x2f7fe0, 0x8a3fd0]; // red, orange, yellow, green, blue, purple
const hex6 = (h) => `#${h.toString(16).padStart(6, '0')}`;
/** The paint job you wear (unlocked, or classic). Friends see this one. */
function ownPaint() {
  const paint = PAINTS.find((x) => x.id === prefs.paint);
  return paint && paint.need(logCount()) ? paint.id : 'classic';
}
/**
 * Repaint a model's accent-colored parts. Rainbow: each accent part gets its own
 * colour, in bands from nose to tail (top to bottom on a robot), and the hues
 * drift slowly (driftRainbow), except on the PSG1 and Low graphics.
 */
function applyPaint(model, paintId = ownPaint(), vehicle = settings.vehicle) {
  const paint = PAINTS.find((x) => x.id === paintId);
  if (!paint || (!paint.color && !paint.rainbow)) return;
  const from = new THREE.Color(ACCENT[ownKind(vehicle)]);
  const near = (m) => m.color && Math.abs(m.color.r - from.r) + Math.abs(m.color.g - from.g) + Math.abs(m.color.b - from.b) < 0.02;
  if (!paint.rainbow) {
    model.group.traverse((o) => {
      for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) if (near(m)) m.color.setHex(paint.color);
    });
    return;
  }
  const meshes = [];
  model.group.updateMatrixWorld(true);
  const inv = model.group.matrixWorld.clone().invert();
  const p = new THREE.Vector3();
  model.group.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material) || !near(o.material)) return;
    p.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
    meshes.push({ o, key: model.kind === 'robot' ? -p.y : p.z }); // nose (-Z) first; a robot head first
  });
  meshes.sort((a, b) => a.key - b.key);
  const c = new THREE.Color();
  model.rainbow = meshes.map(({ o }, i) => {
    const m = o.material.clone(); // materials are shared between parts: each band gets its own
    m.onBeforeCompile = o.material.onBeforeCompile;
    m.customProgramCacheKey = o.material.customProgramCacheKey;
    m.color.setHex(RAINBOW[i % RAINBOW.length]);
    o.material = m;
    return { m, h: m.color.getHSL(c).h, s: c.s, l: c.l };
  });
}
/** A rainbow paint job's colours drift: one full turn in about 20 seconds (still on the PSG1 and Low). */
function driftRainbow(model, t) {
  if (!model?.rainbow?.length || prefs.low || isPsg1()) return;
  const turn = (t / 20) % 1;
  for (const r of model.rainbow) r.m.color.setHSL((r.h + turn) % 1, r.s, r.l);
}
let unlockedBefore = null;
/** Announce paint jobs that just unlocked, and refresh the menu's logbook. */
function checkUnlocks() {
  const c = logCount();
  const now = PAINTS.filter((x) => x.need(c)).map((x) => x.id);
  if (unlockedBefore) {
    for (const id of now) {
      if (!unlockedBefore.includes(id)) {
        toast(`🎨 New paint job unlocked: ${PAINTS.find((x) => x.id === id).name}! (Menu → Fly)`, '#e8b923');
        sound.blip('star');
      }
    }
  }
  unlockedBefore = now;
}
function renderLogbook() {
  const c = logCount();
  const here = world.landmarks.filter((l) => logbook.landmarks[`${settings.city}:${l.name}`]).length;
  $('logSummary').textContent = `· ${c.stars} ★ · ${c.landmarks} landmarks`;
  const rows = [
    ['Cities flown', `${c.cities} of ${Object.keys(CITIES).length}`], [`Landmarks found in ${CITIES[settings.city]}`, `${here} of ${world.landmarks.length}`],
    ['Landmarks found everywhere', c.landmarks], ['Stars earned in games', `${c.stars} ★`], ['Things smashed as the robot', c.smashed.toLocaleString()],
    ['Butter landings (★★★)', c.butter], ['Potty breaks taken 🚽', logbook.potty || 0], ['Giant squids beaten 🦑', c.squid],
    ['Airport trips boarded 🧳', logbook.trips || 0], ['Airliner takeoffs 🛫', logbook.airlinerTakeoffs || 0],
  ];
  $('logbook').replaceChildren(...rows.map(([k, v]) => {
    const d = document.createElement('div');
    d.className = 'row';
    d.append(Object.assign(document.createElement('span'), { textContent: k }), Object.assign(document.createElement('b'), { textContent: String(v) }));
    return d;
  }));
  // The paint buttons are rebuilt only when something about them changed (the menu
  // refreshes every few seconds, and a rebuild would throw the PSG1's highlight off them).
  const paintKey = `${PAINTS.map((x) => +x.need(c)).join('')}:${prefs.paint}:${building}:${settings.vehicle}`;
  if ($('paints').dataset.key === paintKey) return;
  $('paints').dataset.key = paintKey;
  $('paints').replaceChildren(...PAINTS.map((x) => {
    const b = document.createElement('button');
    const ok = x.need(c);
    b.disabled = !ok || building;
    b.title = ok ? x.name : `Locked: ${x.how}`;
    b.classList.toggle('on', prefs.paint === x.id);
    b.style.setProperty('--c', x.rainbow ? `linear-gradient(135deg, ${RAINBOW.map(hex6).join(', ')})` : hex6(x.color || ACCENT[ownKind(settings.vehicle)]));
    b.append(document.createElement('i'), ok ? x.name : `🔒 ${x.how}`);
    b.onclick = () => {
      prefs.paint = x.id;
      savePrefs();
      buildVehicle();
      updateMenu();
    };
    return b;
  }));
}

// ------------------------------------------------------------------ room games
// Plan 05, part 3. The room's host picks a game; a 30-second countdown lets
// everyone join; at zero everyone is put on the same start line in the same
// vehicle, held for 3-2-1-GO, and plays. The relay keeps the clock and the
// order of finishes, so every player sees the same winner. Robots' smashing
// is shared with the room all the time.
const ROOM_GAMES = {
  sky: { name: '🏁 Sky Race', about: 'Fly through the same rings across the city. Miss one and you must go back for it. Fastest time wins.', vehicle: true },
  rampage: { name: '🤖 Rampage Battle', about: 'Two minutes as robots in the same downtown. Every building counts once: if a friend smashes it first, it\'s gone. Most points wins.', robot: true },
  tag: { name: '🧟 Infection Tag', about: 'One player starts as IT. Everyone they catch joins the IT team. Last one free wins.', vehicle: true },
  keg: { name: '🍺 Keg Rush', about: 'One keg at a time somewhere in the city. Grab it, fly it to the drop-off. Bump the carrier to make them drop it. First to 5 deliveries wins.', vehicle: true },
  landing: { name: '🛬 Landing Contest', about: 'Everyone starts on approach to the runway. Land softly, on the centerline, near the target mark. Best of 3 landings.', plane: true },
  toss: { name: '🚗 Car Toss', about: 'Robots throw a supersized car as far as they can. Bonus for landing it on a toilet! Best of 3 throws.', robot: true },
  squid: { name: '🦑 Squid Hunt', about: 'Fight the giant squid boss together, as you are (plane, copter, shuttle or robot). Melons, punches, stomps and thrown cars score; freeing a friend 5; pulled under −3. More players, more health. Four minutes.', squid: true },
  potty: { name: '🚽 Potty Time', about: 'Robots race potty, snack, potty, snack across the city to the golden toilet. One seat per toilet: wait your turn! Mash SMASH on the seat.', robot: true, laps: true },
};
let rgGame = null; // the room's game record from the relay ({ game, phase, players, ... }), or null
let rgScores = null; // live scores during a game
let rgRun = null; // my part in a live game: { game, base, heading, started, done }
let rgGoShown = 0;
const nameOf = (id) => (id === mp.myId ? mp.name || 'You' : mp.players.get(id)?.name || rgGame?.names?.[id] || 'Someone');
const rgIn = () => !!rgGame && rgGame.players?.includes(mp.myId);
const rgFrozen = () => !!rgRun && !rgRun.started;
// (Potty Time's own stops: eating and accidents hold the robot inside the game.)

// ------------------------------------------------------------------ shared world (plan 05 part 1)
// Loose objects have the same id for everyone in a room (props.js), so picking
// one up, throwing it, supersizing it or driving it shows on every screen. Robot
// punches, stomps and shape changes play for everyone too. The relay remembers
// moved objects and smashed buildings for players who join later.
const propInfo = (it) => ({ pid: String(it.id), kind: it.kind, tint: it.tint, x: Math.round(it.x * 10) / 10, z: Math.round(it.z * 10) / 10, yaw: +it.yaw.toFixed(2), scale: it.scale || 1 });
function mpShareProp(type, it, extra) {
  tossTrack(type, it, extra);
  if (!mp.room || mp.status !== 'on') return;
  const m = { t: type, city: settings.city, ...propInfo(it) };
  if (type === 'prop') m.held = it.held ? 1 : 0;
  if (type === 'throw') {
    m.p = [extra.p.x, extra.p.y, extra.p.z].map((n) => Math.round(n * 10) / 10);
    m.v = [extra.v.x, extra.v.y, extra.v.z].map((n) => Math.round(n * 10) / 10);
  }
  mp.send(m);
}
/** The object a message is about (made here if it's new, like a car taken off the road). */
function propFor(m) {
  let it = props.byId.get(String(m.pid));
  if (!it && typeof m.kind === 'string' && props.info(m.kind)) it = props.add(m.kind, +m.x, +m.z, +m.yaw || 0, +m.tint || 0, String(m.pid));
  if (it && Number.isFinite(+m.scale) && +m.scale !== (it.scale || 1)) props.resize(it, Math.min(4, Math.max(0.25, +m.scale)));
  return it;
}
function onSharedProp(m) {
  if (m.city !== settings.city) return;
  const it = propFor(m);
  if (!it) return;
  const who = mp.players.get(m.id);
  if (m.t === 'pick') {
    // Whoever touched it last has it: if it was in my hands or I was driving it, let go.
    if (rampage.held?.item === it || rampage.driving?.item === it) rampage.release(flight);
    for (const o of [...rampage.flying]) if (o.item === it) {
      scene.remove(o.mesh);
      rampage.flying.splice(rampage.flying.indexOf(o), 1);
    }
    it.held = true;
    props._write(it);
    if (who) {
      who.carry?.removeFromParent();
      who.carry = props.mesh(it.kind, it.tint);
      who.carry.scale.setScalar(it.scale || 1);
      who.carryId = String(it.id);
    }
  } else if (m.t === 'throw') {
    if (who?.carryId === String(it.id)) {
      who.carry.removeFromParent();
      who.carry = who.carryId = null;
    }
    if (Array.isArray(m.p) && Array.isArray(m.v)) rampage.remoteThrow(it, { x: +m.p[0], y: +m.p[1], z: +m.p[2] }, { x: +m.v[0], y: +m.v[1], z: +m.v[2] });
  } else if (m.t === 'prop') {
    if (who?.carryId === String(it.id)) {
      who.carry.removeFromParent();
      who.carry = who.carryId = null;
    }
    for (const o of [...rampage.flying]) if (o.item === it) {
      scene.remove(o.mesh);
      rampage.flying.splice(rampage.flying.indexOf(o), 1);
    }
    if (m.held) {
      it.held = true;
      props._write(it);
    } else props.drop(it, +m.x, +m.z, +m.yaw || 0);
  }
}
mp.onCarryLost = (p) => {
  // They left while holding something: put it down where they were.
  const it = p.carryId && props.byId.get(p.carryId);
  if (it) props.drop(it, p.pos.x, p.pos.z, 0);
};
/** A friend's robot action, played on this screen. */
function onRobotAct(m) {
  const p = mp.players.get(m.id);
  if (!p?.model || p.city !== settings.city) return;
  if (m.a === 'punch') p.model.punch?.();
  else if (m.a === 'stomp') rampage.explode(p.pos.x, p.pos.y + 2, p.pos.z, 10 * (p.size || 1));
  else if (m.a === 'morph') rampage.burst(p.pos.x, p.pos.y + 6, p.pos.z, 10, 0x4fd8ff, 14);
  else if (m.a === 'burp') {
    rampage.burst(p.pos.x, p.pos.y + 12 * (p.size || 1), p.pos.z, 5, 0xbfe3ff, 10);
    sound.blip('miss', 1 / (1 + p.pos.distanceTo(flight.pos) / 100));
  }
}
const mpAct = (a) => mp.room && mp.send({ t: 'act', a });
let pendingCatchup = [];
function applyCatchup(m) {
  if (m.t === 'squid') return squid?.onMessage(m);
  for (const i of m.cars || []) traffic.removeIndex(Number(i));
  for (const pm of m.props || []) onSharedProp({ ...pm, t: 'prop', city: m.city, id: 0 });
  if (m.smashed?.length) mp.onEvent({ t: 'smash', city: m.city, ids: m.smashed });
}

// Smashing: tell the room which buildings and trees went down (batched).
let smashQueue = [];
mpSendSmash = (c) => mp.room && smashQueue.push(c.id);
setInterval(() => {
  if (!smashQueue.length) return;
  mp.send({ t: 'smash', city: settings.city, ids: smashQueue.splice(0, 60) });
}, 300);

for (const [k, g] of Object.entries(ROOM_GAMES)) $('rgGame').append(new Option(g.name, k));
function rgSyncPicker() {
  const g = ROOM_GAMES[$('rgGame').value];
  $('rgAbout').textContent = g?.about || '';
  $('rgVehicleRow').hidden = !g?.vehicle;
  $('rgLapsRow').hidden = !g?.laps;
}
$('rgGame').onchange = rgSyncPicker;
rgSyncPicker();
$('rgStart').onclick = () => {
  if ($('rgGame').value === 'squid' && !squid?.spots.length) return toast('No giant squid lives in this city: pick another game', '#7a3fd0');
  openRoomGames(false) || mp.send({ t: 'game-start', game: $('rgGame').value, name: mp.name,
    options: { vehicle: ROOM_GAMES[$('rgGame').value]?.vehicle ? $('rgVehicle').value : ROOM_GAMES[$('rgGame').value]?.plane ? 'plane' : 'bot',
      laps: Number($('rgLaps').value), spots: world.landmarks.length, boss: squid?.bossIndex(world.landmarks[0]) ?? 0 } });
};
$('rgGoNow').onclick = $('rgBannerGo').onclick = () => mp.send({ t: 'game-go-now' });
$('rgCancel').onclick = () => mp.send({ t: rgGame?.phase === 'live' ? 'game-end' : 'game-cancel' });
$('rgJoin').onclick = () => mp.send({ t: 'game-join', name: mp.name });
$('rgSkip').onclick = () => mp.send({ t: 'game-skip', name: mp.name });
$('rgAgain').onclick = () => {
  $('rgResults').hidden = true;
  mp.send({ t: 'game-start', game: rgGame?.game, options: rgGame?.options, name: mp.name });
};
$('rgDone').onclick = () => {
  $('rgResults').hidden = true;
  if (mp.isHost) mp.send({ t: 'game-close' });
};

// The room games panel lives inside the game (🎮 chip, or the emote wheel), so
// everyone gathers first and the host starts the game from the world.
function openRoomGames(on = $('rgPanel').hidden) {
  if (on && !(mp.room && running)) return;
  $('rgPanel').hidden = !on;
  if (on) updateMpUi();
}
$('rgChip').onclick = () => openRoomGames();
$('rgPanelClose').onclick = () => openRoomGames(false);
input.on('roomgames', () => openRoomGames());

/** Room games panel: who the host is, the host's game picker, who's in the room. */
function updateRoomGamesUi() {
  const phase = rgGame?.phase;
  const hostName = mp.host ? nameOf(mp.host) : '';
  $('rgHost').textContent = !mp.host ? '' : mp.isHost ? '👑 You are the host: pick a game for everyone'
    : `👑 ${hostName} is the host and picks the games`;
  $('rgPick').hidden = !mp.isHost || phase === 'countdown' || phase === 'live';
  $('rgShoveRow').hidden = !mp.isHost;
  $('rgHostLive').hidden = !mp.isHost || !(phase === 'countdown' || phase === 'live');
  $('rgGoNow').hidden = phase !== 'countdown';
  $('rgCancel').textContent = phase === 'live' ? 'End game now' : 'Cancel game';
  $('rgChip').hidden = !(mp.room && running && mp.status === 'on');
  $('rgChip').classList.toggle('on', mp.isHost && !phase);
  $('rgPanelList').replaceChildren(...[mp.myId, ...mp.players.keys()].map((id) => Object.assign(document.createElement('li'), {
    textContent: `${id === mp.host ? '👑 ' : ''}${id === mp.myId ? `${mp.name} (you)` : nameOf(id)}${mp.trophies?.[id] ? ` · ${mp.trophies[id]} 🏆` : ''}`,
  })));
}

// ---- Keg Rush, Landing Contest and Car Toss: the per-player parts.
let rgKeg = null; // { at, to, holder, x, z } from the server
const kegBeam = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 600, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
kegBeam.visible = false;
const kegLabel = Object.assign(document.createElement('div'), { className: 'label pin' });
kegLabel.style.setProperty('--pin', '#ffb300');
kegLabel.style.display = 'none';
$('labels').appendChild(kegLabel);
function kegSpot() {
  if (!rgKeg) return null;
  const me = rgKeg.holder === mp.myId;
  if (me) return { ...world.landmarks[rgKeg.to], what: 'Drop-off' };
  if (rgKeg.holder) {
    const pl = mp.players.get(rgKeg.holder);
    return pl ? { x: pl.pos.x, z: pl.pos.z, y: pl.pos.y, name: pl.name, what: 'Bump them!' } : null;
  }
  if (rgKeg.x !== null && rgKeg.x !== undefined) return { x: rgKeg.x, z: rgKeg.z, y: world.heightAt(rgKeg.x, rgKeg.z), name: 'dropped keg', what: 'Keg' };
  return { ...world.landmarks[rgKeg.at], what: 'Keg' };
}
function updateKeg() {
  const on = rgRun?.game === 'keg' && rgRun.started && rgGame?.phase === 'live' && rgKeg;
  kegBeam.visible = !!on;
  if (!on) return;
  if (!kegBeam.parent) scene.add(kegBeam);
  const s = kegSpot();
  if (!s) return;
  kegBeam.position.set(s.x, world.heightAt(s.x, s.z) + 300, s.z);
  kegBeam.material.color.setHex(rgKeg.holder === mp.myId ? 0x3ee06a : 0xffb300);
  const p = flight.pos;
  const d = Math.hypot(s.x - p.x, s.z - p.z);
  const agl = p.y - world.heightAt(p.x, p.z);
  const now = performance.now();
  if (now - (rgRun.kegAt || 0) < 1000) return;
  if (!rgKeg.holder && d < 90 && agl < 200) {
    rgRun.kegAt = now;
    mp.send({ t: 'game-keg-pick' });
  } else if (rgKeg.holder === mp.myId && d < 90 && agl < 200) {
    rgRun.kegAt = now;
    mp.send({ t: 'game-keg-deliver' });
  } else if (rgKeg.holder && rgKeg.holder !== mp.myId) {
    const pl = mp.players.get(rgKeg.holder);
    if (pl && pl.target.pos.distanceTo(p) < 35 && now - (rgRun.bumpAt || 0) > 3000) {
      rgRun.bumpAt = rgRun.kegAt = now;
      mp.send({ t: 'game-keg-bump', x: Math.round(pl.target.pos.x), z: Math.round(pl.target.pos.z) });
    }
  }
}
function onKeg(k) {
  const before = rgKeg;
  rgKeg = k;
  if (!k) return;
  if (k.holder === mp.myId && before?.holder !== mp.myId) {
    sound.blip('load');
    message(`🍺 Got the keg! Fly it to ${world.landmarks[k.to]?.name || 'the drop-off'} (green beam)`, 3);
  } else if (before?.holder === mp.myId && !k.holder && k.x !== null) {
    sound.blip('miss');
    message(`💥 ${nameOf(k.bumpedBy)} bumped you: you dropped the keg!`, 3);
  } else if (k.holder && k.holder !== mp.myId && before?.holder !== k.holder) {
    toast(`🍺 ${nameOf(k.holder)} has the keg!`, '#ffb300');
  } else if (before && k.at !== before.at && !k.holder) {
    sound.blip('cash');
  }
}
/** Landing Contest: score a touchdown, then back on approach for the next try (3 in all). */
function rgLanded({ sink, off, onRunway, p }) {
  if (rgRun?.game !== 'landing' || !rgRun.started || rgRun.done || rgRun.landing) return;
  const rw = world.runway;
  const thr = { x: rw.x - rw.fx * rw.length / 2, z: rw.z - rw.fz * rw.length / 2 };
  const along = (p.x - thr.x) * rw.fx + (p.z - thr.z) * rw.fz;
  const score = onRunway ? Math.max(0, Math.round(1000 - sink * 90 - off * 12 - Math.abs(along - 250) * 0.8)) : Math.max(0, Math.round(150 - sink * 20));
  rgLandingDone(score, `${onRunway ? '' : 'Off the runway! '}${score} points`);
}
function rgLandingDone(score, text) {
  rgRun.landing = true;
  rgRun.tries++;
  rgRun.best = Math.max(rgRun.best, score);
  const last = rgRun.tries >= 3;
  mp.send({ t: 'game-score', score: rgRun.best, ...(last ? { done: true } : {}) });
  message(`🛬 Landing ${rgRun.tries} of 3: ${text}<small>${last ? `Best: ${rgRun.best}. Waiting for the others…` : 'Back on approach in 3 s'}</small>`, 3);
  if (!last) {
    setTimeout(() => {
      if (rgRun?.game !== 'landing') return;
      const a = rgRun.approach;
      flight.resetAirborne();
      flight.pos.set(a.x, world.heightAt(a.x, a.z) + 180, a.z);
      flight.quat.setFromAxisAngle(Y_AXIS, a.yaw);
      $('crashBox').hidden = true;
      camInit = false;
      rgRun.landing = false;
    }, 3000);
  } else rgRun.done = true;
}
/** Car Toss: a supersized car to throw, next to the robot. */
function tossSpawnCar() {
  const f = flight.forward;
  const x = flight.pos.x + f.x * 14;
  const z = flight.pos.z + f.z * 14;
  const it = props.add('car', x, z, flight.yaw || 0, 0xd01712);
  if (!it) return;
  props.resize(it, 2);
  mpShareProp('prop', it);
  rgRun.tossCar = it;
  rampage.prefer = it;
}
/** Watch the thrown car: where it lands is the throw's length. */
function tossTrack(type, it, extra) {
  if (rgRun?.game !== 'toss' || !rgRun.started || rgRun.done || it !== rgRun.tossCar) return;
  if (type === 'throw') rgRun.tossFrom = { x: extra.p.x, z: extra.p.z };
  else if (type === 'prop' && rgRun.tossFrom && !it.held) {
    let dist = Math.round(Math.hypot(it.x - rgRun.tossFrom.x, it.z - rgRun.tossFrom.z));
    const potty = world.toilets.some((t) => Math.hypot(t.x - it.x, t.z - it.z) < 30);
    if (potty) dist += 200; // right on a toilet!
    rgRun.tossFrom = null;
    rgRun.throws++;
    rgRun.best = Math.max(rgRun.best, dist);
    const last = rgRun.throws >= 3;
    mp.send({ t: 'game-score', score: rgRun.best, ...(last ? { done: true } : {}) });
    message(`🚗 Throw ${rgRun.throws} of 3: ${dist} m${potty ? ' (TOILET BONUS +200!)' : ''}<small>${last ? `Best: ${rgRun.best} m. Waiting for the others…` : 'Here comes the next car'}</small>`, 3);
    if (last) rgRun.done = true;
    else setTimeout(() => rgRun?.game === 'toss' && tossSpawnCar(), 1500);
  }
}

function rgCleanup() {
  if (rgRun?.game === 'squid' && squid) squid.boss = -1;
  if (rampage) rampage.noDrive = false;
  if (rampage) rampage.prefer = null;
  if (rgRun?.started && game?.active) game.stop();
  if (game instanceof PottyTime) {
    game.dispose();
    game = null;
    if (potty.sitting > 0) potty.sitting = 0.01;
  }
  if (rgRun) {
    document.body.classList.remove('beer');
    $('beerHud').hidden = true;
  }
  rgRun = null;
  $('rgGo').hidden = true;
}

function onRoomGame(m) {
  if (m.now) mp.clockOffset = m.now - Date.now();
  const prev = rgGame;
  rgGame = m.phase === 'none' ? null : m;
  rgScores = m.scores || null;
  if (m.trophies) mp.trophies = m.trophies;
  if (m.keg !== undefined) onKeg(m.keg);
  if (!rgGame || m.phase === 'results') rgKeg = null;
  if (!rgGame) {
    rgCleanup();
  } else if (m.phase === 'countdown' && prev?.phase !== 'countdown') {
    $('rgResults').hidden = true;
    toast(`${ROOM_GAMES[m.game]?.name || 'A game'}: ${nameOf(mp.host)} started a countdown. Join in!`, '#e8590c');
    sound.blip('load');
  } else if (m.phase === 'live' && prev?.phase !== 'live') {
    if (rgIn()) rgPrepare(m);
  } else if (m.phase === 'results' && prev?.phase !== 'results') {
    rgCleanup();
    rgShowResults(m);
  }
  updateMpUi();
}

/** Everyone to the start line: same vehicle, side by side, held until GO. */
async function rgPrepare(m) {
  const spec = ROOM_GAMES[m.game];
  if (!spec) return;
  rgCleanup();
  game?.stop();
  beerRun?.stop();
  $('beerEnd').hidden = $('rgResults').hidden = true;
  if (spec.squid) {
    // Squid Hunt: everyone comes as they are, in a ring 400 m from the boss.
    const wasBot = isBot;
    $('menu').hidden = true;
    start(false, { roomGame: true });
    huntPlace(m.options?.boss ?? 0, m.slots?.[mp.myId] ?? 0, m.players?.length || 1, wasBot, 400);
    rgRun = { game: m.game, base: flight.pos.clone(), heading: 0, started: false, done: false };
    message(`${spec.name}<small>Get ready: everyone starts together</small>`, 3);
    return;
  }
  const v = ownKind(m.options?.vehicle);
  if (settings.vehicle !== v) await applySettings({ vehicle: v });
  $('menu').hidden = true;
  start(false, { roomGame: true });
  if (plane.batmobile && !spec.robot) setBatForm(false); // races and contests: the flying car (the car is locked until the end)
  const base = flight.pos.clone();
  const heading = flight.heading;
  const slot = m.slots?.[mp.myId] ?? 0;
  // Robot games start downtown, side by side. Planes line up one behind the other
  // on the runway; copters side by side.
  if (spec.robot) {
    transform();
    finishMorph();
    const sq = world.landmarks[0];
    const x = sq.x + 30 + slot * 22;
    const z = sq.z + 30;
    flight.place(new THREE.Vector3(x, world.heightAt(x, z), z), 0, null);
    flight.onGround = true;
    rgRun = { game: m.game, base: flight.pos.clone(), heading: 0, started: false, done: false, laps: m.options?.laps || 3 };
    camInit = false;
    message(`${spec.name}<small>Get ready: everyone starts together</small>`, 3);
    return;
  }
  if (spec.plane) {
    // On approach: lined up a couple of kilometres out, side by side, facing the runway.
    const rw = world.runway;
    const thr = { x: rw.x - rw.fx * rw.length / 2, z: rw.z - rw.fz * rw.length / 2 };
    const side = (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 45;
    const x = thr.x - rw.fx * 2200 - rw.fz * side;
    const z = thr.z - rw.fz * 2200 + rw.fx * side;
    flight.resetAirborne();
    flight.pos.set(x, world.heightAt(x, z) + 180, z);
    flight.quat.setFromAxisAngle(Y_AXIS, Math.atan2(-rw.fx, -rw.fz));
    rgRun = { game: m.game, base, heading, started: false, done: false, approach: { x, z, yaw: Math.atan2(-rw.fx, -rw.fz) }, tries: 0, best: 0 };
    camInit = false;
    message(`${spec.name}<small>Get ready: everyone starts together</small>`, 3);
    return;
  }
  if (isHeli) {
    const side = (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 26;
    flight.pos.addScaledVector(flight.right, side);
    flight.pos.y = world.heightAt(flight.pos.x, flight.pos.z) + plane.gearHeight;
  } else {
    flight.pos.addScaledVector(flight.forward.clone().setY(0).normalize(), -slot * 45);
  }
  camInit = false;
  rgRun = { game: m.game, base, heading, started: false, done: false };
  message(`${spec.name}<small>Get ready: everyone starts together</small>`, 3);
}

function rgGo() {
  rgRun.started = true;
  rgRun.startedAt = mp.serverNow();
  if (rgRun.game === 'sky') {
    game?.dispose();
    game = new RingRace(scene, world, $('labels'), {
      toast, sound: (k) => sound.blip(k),
      onRing: (n) => mp.send({ t: 'game-score', progress: n }),
      onEnd: (r) => {
        if (r.rings >= r.total) {
          rgRun.done = true;
          mp.send({ t: 'game-score', progress: r.total, done: true });
          postRoomScore(`rings:${settings.city}`, r.score, `room race ${fmtClock(r.time)}`);
          message(`🏁 Finished in ${fmtClock(r.time)}!<small>Waiting for the others…</small>`, 4);
        }
        document.body.classList.remove('beer');
        $('beerHud').hidden = true;
      },
    });
    game.start(rgRun.base, rgRun.heading, !isHeli);
    document.body.classList.add('beer');
    $('beerHud').hidden = false;
  } else if (rgRun.game === 'rampage') {
    // Shared city: whatever a friend smashes first is gone, so it can only be scored once.
    game?.dispose();
    game = new RampageGame(rampage, { toast, sound: (k) => sound.blip(k), onEnd: () => {} });
    game.start();
    document.body.classList.add('beer');
    $('beerHud').hidden = false;
    message('🤖 RAMPAGE BATTLE! Smash it before they do', 3);
  } else if (rgRun.game === 'tag') {
    rgRun.grace = 5; // seconds of head start for the others
    rgRun.goReal = performance.now();
    rgRun.tagCool = new Map();
    message(rgScores?.[mp.myId]?.it ? '🧟 You are IT! Catch the others (5 s head start for them)' : '🏃 Run! Someone is IT…', 3.5);
  } else if (rgRun.game === 'keg') {
    message('🍺 KEG RUSH! Follow the amber beam to the keg', 3);
  } else if (rgRun.game === 'landing') {
    message('🛬 Land on the runway: soft, on the centerline, at the target mark', 3.5);
  } else if (rgRun.game === 'toss') {
    rampage.noDrive = true;
    rgRun.throws = 0;
    rgRun.best = 0;
    tossSpawnCar();
    message('🚗 CAR TOSS! Grab the car and throw it as far as you can (3 throws)', 3.5);
  } else if (rgRun.game === 'squid') {
    squid.boss = rgGame?.options?.boss ?? 0;
    game?.dispose();
    game = new SquidHunt(squid, { toast, sound: (k) => sound.blip(k), room: true, onEnd: () => {} });
    game.start();
    document.body.classList.add('beer');
    $('beerHud').hidden = false;
    message('🦑 SQUID HUNT! Hit it with everything you have', 3);
  } else if (rgRun.game === 'potty') {
    game?.dispose();
    game = new PottyTime({
      world, scene, labelsEl: $('labels'), message, toast, sound: (k) => sound.blip(k), send: (msg) => mp.send(msg),
      bot: () => (isBot ? bot.walk : null), myId: () => mp.myId, progress: () => rgScores?.[mp.myId]?.progress || 0,
      sit: (t) => {
        flight.place(new THREE.Vector3(t.x, t.y + 3.4, t.z), t.yaw, null);
        flight.onGround = true;
        potty.sitting = 999; // until the server says we're done
        camInit = false;
      },
      stand: () => (potty.sitting = 0.01),
      puff: (pos, color) => rampage.burst(pos.x, pos.y + 3, pos.z, 6, color, 16),
      act: (a) => {
        if (a.startsWith('eat:')) return mp.send({ t: 'emote', e: a.slice(4) });
        if (a === 'plop') return rampage.burst(flight.pos.x, flight.pos.y + 2, flight.pos.z, 3, 0x6b3e1f, 6);
        if (a === 'burp') {
          // The burp knocks nearby robots back a step.
          for (const pl of friendsHere()) if (pl.bot && pl.target.pos.distanceTo(flight.pos) < 18) mp.send({ t: 'hit', to: pl.id, dx: +(pl.target.pos.x - flight.pos.x > 0 ? 0.7 : -0.7), dz: 0.7, k: 0.6 });
          mpAct('burp');
        }
      },
    }, rgRun.laps);
    game.start();
    document.body.classList.add('beer');
    $('beerHud').hidden = false;
    message('🚽 POTTY TIME! Follow the arrow to the toilet', 3);
  }
}

/** Best results from room games go on the weekly leaderboard too (marked as set in a room). */
function postRoomScore(key, score, note) {
  if (!BOARD_OK || !(score > 0)) return;
  try {
    const ws = new WebSocket(wsUrl(`role=board&game=${encodeURIComponent(key)}`));
    ws.onopen = () => ws.send(JSON.stringify({ t: 'score', name: mp.name || 'Pilot', score: Math.round(score), note, vehicle: settings.vehicle }));
    ws.onmessage = (e) => JSON.parse(e.data).t === 'placed' && ws.close();
    setTimeout(() => ws.close(), 8000);
  } catch {}
}

function rgShowResults(m) {
  const fmt = (r) => {
    if (m.game === 'rampage' || m.game === 'landing' || m.game === 'squid') return `${(r.score || 0).toLocaleString()} pts`;
    if (m.game === 'keg') return `${r.score || 0} 🍺`;
    if (m.game === 'toss') return `${r.score || 0} m`;
    if (m.game === 'tag') return r.caughtAt ? `caught at ${fmtClock(r.caughtAt / 1000)}` : r.it && !r.caughtAt ? 'started IT' : 'never caught!';
    if (r.done && r.time) return fmtClock(r.time / 1000);
    return m.game === 'sky' ? `${r.progress || 0} rings` : m.game === 'potty' ? `${r.progress || 0} stops` : String(r.score || 0);
  };
  $('rgResTitle').textContent = `${ROOM_GAMES[m.game]?.name || 'Game'}: results`;
  $('rgResList').replaceChildren(...(m.results || []).map((r) => {
    const li = document.createElement('li');
    if (r.id === mp.myId) li.className = 'me';
    const medal = ['🥇', '🥈', '🥉'][r.place - 1] || `${r.place}.`;
    li.append(Object.assign(document.createElement('span'), { textContent: `${medal} ${r.id === mp.myId ? `${r.name} (you)` : r.name}${r.left ? ' (left)' : ''}` }),
      Object.assign(document.createElement('b'), { textContent: fmt(r) }));
    return li;
  }));
  const t = Object.entries(m.trophies || {}).filter(([, n]) => n > 0).map(([id, n]) => `${nameOf(Number(id))} ${n} 🏆`);
  $('rgResTrophies').textContent = t.length ? `Room trophies: ${t.join(' · ')}` : '';
  $('rgAgain').hidden = !mp.isHost;
  $('rgResNote').textContent = mp.isHost ? '' : `${nameOf(mp.host)} (the host) can start a rematch.`;
  $('rgResults').hidden = false;
  const won = m.results?.[0]?.id === mp.myId;
  sound.blip(won ? 'star' : 'cash');
  if (won) message('🏆 You won!', 3);
}

mp.onEvent = (m) => {
  if (m.t === 'smash' && m.city === settings.city && Array.isArray(m.ids)) {
    for (const id of m.ids.slice(0, 60)) {
      const c = world.byId[id];
      if (!c || google) continue;
      if (c.lm) {
        world.destroyLandmark(c.lm); // a friend's giant robot knocked down a landmark
        continue;
      }
      if (!world.breakable(c)) continue;
      world.destroy(c);
      if (c.t !== 'tree' && Math.hypot(c.x - flight.pos.x, c.z - flight.pos.z) < 3000) rampage.explode(c.x, c.base + Math.min(c.h, 30) / 2, c.z, 14);
    }
  } else if (m.t === 'pick' || m.t === 'throw' || m.t === 'prop') {
    onSharedProp(m);
  } else if (m.t === 'act') {
    onRobotAct(m);
  } else if (m.t === 'formation') {
    onFormation(m);
  } else if (m.t === 'carry' || m.t === 'carry-throw') {
    onCarry(m);
  } else if (m.t === 'car-gone') {
    if (m.city === settings.city && !google) traffic.removeIndex(Number(m.i));
  } else if (['emote', 'honk', 'ping', 'hit', 'room-opts'].includes(m.t)) {
    onFriendEvent(m);
  } else if (m.t === 'catchup') {
    // Joined late: everything already moved, resized or smashed in this room.
    // (It can arrive before the city has loaded: then it waits.)
    if (building || !props || m.city !== settings.city) pendingCatchup.push(m);
    else applyCatchup(m);
  } else if (m.t === 'melon') {
    // A friend's watermelon, flying the same way here (their game decides what it hit).
    if (m.city === settings.city && melons && Array.isArray(m.p)) {
      const p = new THREE.Vector3(+m.p[0], +m.p[1], +m.p[2]);
      if (m.at != null && squid?.squids[m.at]) melons.launch(p, new THREE.Vector3(), { mine: false, at: squid.squids[m.at] });
      else if (Array.isArray(m.v)) melons.launch(p, new THREE.Vector3(+m.v[0], +m.v[1], +m.v[2]), { mine: false });
    }
  } else if (m.t === 'squid') {
    // (Before the city has loaded, it waits with the rest of the catch-up.)
    if (building || !squid || m.city !== settings.city) pendingCatchup.push(m);
    else squid.onMessage(m);
  } else if (m.t === 'game') {
    onRoomGame(m);
  } else if (m.t === 'game-scores') {
    rgScores = m.scores;
    if (rgGame) rgGame.finished = m.finished;
  } else if (m.t === 'keg') {
    onKeg(m.keg);
  } else if (m.t === 'potty-seat') {
    if (game instanceof PottyTime) game.onSeat(m);
  } else if (m.t === 'potty-done') {
    if (game instanceof PottyTime) game.onDone(m);
  } else if (m.t === 'tag-hit') {
    // Caught in Infection Tag: tell the server (it keeps who is IT for everyone).
    if (m.to === mp.myId && rgRun?.game === 'tag' && rgRun.started && !rgScores?.[mp.myId]?.it) {
      mp.send({ t: 'game-score', caught: true, by: m.id });
      if (rgScores?.[mp.myId]) rgScores[mp.myId].it = true;
      sound.blip('potty');
      message(`🧟 ${nameOf(m.id)} caught you! Now you're IT: catch the others`, 3);
    }
  } else if (m.t === 'host') {
    if (m.host === mp.myId) toast('👑 You are now the room host', '#e8b923');
    updateMpUi();
  }
};

/** Each frame: countdown banner, 3-2-1-GO, live places. */
function updateRoomGames() {
  if (!mp.room && (rgGame || rgRun)) {
    rgGame = null;
    rgCleanup();
  }
  const now = mp.serverNow();
  const g = rgGame;
  const spec = g && ROOM_GAMES[g.game];
  // Countdown banner (or "in progress" for those watching).
  const banner = g && (g.phase === 'countdown' || (g.phase === 'live' && !rgIn()));
  $('rgBanner').hidden = !banner;
  if (banner) {
    const joined = rgIn();
    if (g.phase === 'countdown') {
      const secs = Math.max(0, Math.ceil((g.startsAt - now) / 1000));
      $('rgBannerText').textContent = `${spec?.name || 'Game'} starts in 0:${String(secs).padStart(2, '0')} · ${g.players.length} in${joined ? ' (you too)' : ''}`;
    } else $('rgBannerText').textContent = `${spec?.name || 'Game'} in progress: you're watching`;
    $('rgJoin').hidden = g.phase !== 'countdown' || joined;
    $('rgSkip').hidden = g.phase !== 'countdown' || !joined;
    $('rgBannerGo').hidden = g.phase !== 'countdown' || !mp.isHost;
  }
  // Held on the start line, then 3, 2, 1, GO.
  if (rgRun && !rgRun.started && g?.goAt) {
    const left = (g.goAt - now) / 1000;
    $('rgGo').hidden = left > 3.2;
    $('rgGo').classList.remove('go');
    $('rgGo').textContent = String(Math.max(1, Math.ceil(left)));
    if (left <= 0) {
      rgGo();
      rgGoShown = performance.now();
      $('rgGo').textContent = 'GO!';
      $('rgGo').classList.add('go');
      sound.blip('star');
    }
  } else if (rgGoShown > 0 && performance.now() - rgGoShown > 900) {
    rgGoShown = 0;
    $('rgGo').hidden = true;
  }
  updateKeg();
  // Rampage Battle: report my score every second. Infection Tag: catch friends in range.
  if (rgRun?.started && g?.phase === 'live') {
    const nowMs = performance.now();
    if (rgRun.game === 'squid' && game instanceof SquidHunt) game.total = rgScores?.[mp.myId]?.score || 0; // the relay keeps the score
    if (rgRun.game === 'rampage' && game?.total !== undefined && nowMs - (rgRun.sentAt || 0) > 1000) {
      rgRun.sentAt = nowMs;
      mp.send({ t: 'game-score', score: Math.round(game.total) });
    }
    if (rgRun.game === 'tag' && rgScores?.[mp.myId]?.it) {
      if (nowMs - rgRun.goReal > rgRun.grace * 1000) {
        for (const pl of friendsHere()) {
          if (rgScores[pl.id]?.it || !g.players.includes(pl.id)) continue;
          const range = (!flight.onGround ? 60 : 20) + 13 * Math.max(pl.size || 1, isBot ? bot.walk.size : 1) * 0.5;
          if (pl.target.pos.distanceTo(flight.pos) < range && performance.now() - (rgRun.tagCool.get(pl.id) || 0) > 2000) {
            rgRun.tagCool.set(pl.id, performance.now());
            mp.send({ t: 'tag-hit', to: pl.id });
            toast(`🧟 You caught ${pl.name}!`, '#7fbf3f');
            sound.blip('star');
          }
        }
      }
    }
  }
  // Live places.
  const chip = [];
  if (g?.phase === 'live' && rgScores) {
    const fin = g.finished || [];
    const ids = Object.keys(rgScores).map(Number);
    if (g.game === 'tag') {
      const it = ids.filter((id) => rgScores[id].it);
      chip.push(rgScores[mp.myId]?.it ? `🧟 You're IT · ${ids.length - it.length} still free` : rgIn() ? `🏃 Run! ${it.length} IT · ${ids.length - it.length} free` : `🧟 ${it.length} IT · ${ids.length - it.length} free`);
    } else {
      const byScore = ['rampage', 'keg', 'landing', 'toss', 'squid'].includes(g.game);
      const key = (id) => (byScore ? -rgScores[id].score : fin.includes(id) ? -1000 + fin.indexOf(id) : -rgScores[id].progress);
      const order = ids.sort((a, b) => key(a) - key(b));
      chip.push(order.slice(0, 4).map((id, i) => `${i + 1}. ${id === mp.myId ? 'You' : nameOf(id)}${byScore ? ` ${rgScores[id].score}${g.game === 'toss' ? ' m' : g.game === 'keg' ? '🍺' : ''}` : ''}${fin.includes(id) ? ' 🏁' : ''}`).join('  '));
    }
    if (g.endsAt) {
      const left = Math.max(0, Math.round((g.endsAt - now) / 1000));
      if (left < 120) chip.push(`⏱ ${fmtClock(left)}`);
    }
  }
  $('roomGame').hidden = !chip.length;
  $('roomGame').textContent = chip.join('  ·  ');
}

// ------------------------------------------------------------------ friends up close (plan 05 part 2)
// Emotes and quick phrases (shown over you on friends' screens), a horn they
// hear (louder when close), teleport to a friend, high-fives, robots shoving
// each other (the host can switch it off) and ping markers.
const EMOTES = ['👋', '👍', '😂', '😮', '❤️', '🔥'];
const PHRASES = ['Race you!', 'Follow me', 'Nice!', 'Oops', 'Again!', 'Wait for me'];
let roomOpts = { shove: true };
let pings = []; // { x, y, z, name, color, until, label }
for (const [i, t] of [...EMOTES, ...PHRASES].entries()) {
  const b = document.createElement('button');
  b.textContent = t;
  b.onclick = () => sendEmote(t);
  if (i === EMOTES.length) b.style.gridColumn = '1';
  $('emoteGrid').appendChild(b);
}
function openEmotes(on = $('emoteWheel').hidden) {
  if (on && !(mp.room && running)) return;
  $('emoteWheel').hidden = !on;
}
$('emoteChip').onclick = () => openEmotes();
input.on('emotes', () => openEmotes());
input.on('select', () => (mp.room && running ? openEmotes() : toggleMap()));
for (const b of document.querySelectorAll('.emote-acts button')) {
  b.onclick = () => {
    openEmotes(false);
    ({ horn: honk, goto: () => goToFriend(), ping: sendPing, games: () => openRoomGames(true), map: toggleMap, close: () => {} })[b.dataset.do]();
  };
}
function sendEmote(t) {
  openEmotes(false);
  mp.send({ t: 'emote', e: t });
  sound.blip('emote');
  message(`You: ${t}`, 1.5);
}
function honk() {
  if (!running) return;
  sound.blip('horn');
  if (isBot && rampage.driving && squid?.holding) squid.press('smash');
  else if (isBot && rampage.driving) rampage.honk(flight);
  mp.send({ t: 'honk' });
}
input.on('horn', honk);
function sendPing() {
  const p = flight.pos;
  addPing({ x: p.x, y: world.heightAt(p.x, p.z), z: p.z, name: 'You', color: '#c91a09' });
  mp.send({ t: 'ping', x: Math.round(p.x), z: Math.round(p.z) });
}
function addPing(pg) {
  pings = pings.filter((x) => x.name !== pg.name || (x.label.remove(), false));
  pg.until = performance.now() + 30000;
  pg.label = Object.assign(document.createElement('div'), { className: 'label pin' });
  pg.label.style.setProperty('--pin', pg.color);
  $('labels').appendChild(pg.label);
  pings.push(pg);
}
/** Teleport next to a friend (beside them, never inside them or a building). */
function goToFriend(pl = null) {
  if (!running) return;
  pl ||= [...mp.visible(settings.city)].sort((a, b) => a.pos.distanceTo(flight.pos) - b.pos.distanceTo(flight.pos))[0];
  if (!pl) return message(mp.players.size ? 'Your friends are in another city' : 'Nobody else is in the room yet', 2.5);
  if (pl.city !== settings.city) return message(`${pl.name} is in ${CITIES[pl.city] || 'another city'}`, 2.5);
  if (rgRun) return message('Not during a room game!', 2);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.quat).setY(0).normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const ground = world.heightAt(pl.pos.x, pl.pos.z);
  const air = pl.pos.y - ground > 25 && !pl.bot;
  let spot = null;
  // A friend inside the airport terminal: you arrive outside its doors.
  if (world.airport?.inside(pl.pos)) spot = world.airport.doorOutside();
  for (const [a, b] of spot ? [] : [[1, -1], [-1, -1], [1, 0], [-1, 0], [0, -1.5], [2, -2]]) {
    const gap = air ? 40 : 18 + 13 * (pl.size || 1) * 0.6;
    const x = pl.pos.x + right.x * a * gap + fwd.x * b * gap;
    const z = pl.pos.z + right.z * a * gap + fwd.z * b * gap;
    const y = air ? pl.pos.y : world.heightAt(x, z);
    if (!world.hitsObstacle({ x, y: y + 5, z }, 8)) {
      spot = { x, y, z };
      break;
    }
  }
  if (!spot) return message(`No room next to ${pl.name} right now`, 2);
  const yaw = Math.atan2(-fwd.x, -fwd.z);
  if (isBot) {
    rampage.release(flight);
    flight.place(new THREE.Vector3(spot.x, spot.y, spot.z), yaw, null);
  } else if (air) {
    flight.resetAirborne();
    flight.pos.set(spot.x, spot.y, spot.z);
    if (isHeli) {
      flight.yaw = yaw;
      flight._updateQuat();
    } else flight.quat.setFromAxisAngle(Y_AXIS, yaw);
  } else {
    flight.reset();
    flight.pos.set(spot.x, spot.y + plane.gearHeight, spot.z);
    if (isHeli) {
      flight.yaw = yaw;
      flight._updateQuat();
    } else flight.quat.setFromAxisAngle(Y_AXIS, yaw);
  }
  camInit = false;
  trail = [];
  sound.blip('transform');
  message(`🧲 Next to ${pl.name}!`, 2);
}
/** High-five: both press within 6 seconds while close. */
// Friends in this city heard from recently (a little more forgiving than drawing them).
const friendsHere = () => [...mp.players.values()].filter((pl) => pl.city === settings.city && performance.now() - pl.seen < 15000);
const nearFriend = () => {
  const p = flight.pos;
  return friendsHere().find((pl) => {
    const d = pl.target.pos.distanceTo(p); // their latest reported spot, not the smoothed one
    const range = !flight.onGround ? 80 : (isBot ? 25 : 50) + 13 * Math.max(pl.size || 1, isBot ? bot.walk.size : 1);
    return d < range;
  });
};
// (High-fives were removed on the owner's request, 2026-11-15: the prompt got in the way.)
/** Robots shoving: my punch landed near a friend's robot. */
function shoveCheck() {
  if (!mp.room || !roomOpts.shove || !isBot) return;
  const k = bot.walk.size;
  const f = flight.forward;
  const fx = flight.pos.x + f.x * 7 * k;
  const fz = flight.pos.z + f.z * 7 * k;
  for (const pl of friendsHere()) {
    if (!pl.bot || pl.ride) continue;
    const q = pl.target.pos; // latest reported position
    if (Math.hypot(q.x - fx, q.z - fz) < 10 * k + 3 * (pl.size || 1) && Math.abs(q.y - flight.pos.y) < 13 * k) {
      mp.send({ t: 'hit', to: pl.id, dx: +f.x.toFixed(3), dz: +f.z.toFixed(3), k });
      rampage.burst(pl.pos.x, pl.pos.y + 8, pl.pos.z, 6, 0xffffff, 10);
    }
  }
}
function onFriendEvent(m) {
  const pl = mp.players.get(m.id);
  if (m.t === 'emote' && pl) {
    pl.emote = { text: String(m.e).slice(0, 16), until: performance.now() + 3500 };
    sound.blip('emote', pl.city === settings.city ? 0.6 : 0.3);
    if (pl.city !== settings.city || pl.pos.distanceTo(flight.pos) > 2000) toast(`${pl.name}: ${pl.emote.text}`, pl.color);
  } else if (m.t === 'honk' && pl && pl.city === settings.city) {
    sound.blip('horn', 1 / (1 + pl.pos.distanceTo(flight.pos) / 150)); // louder when closer
  } else if (m.t === 'ping' && pl && pl.city === settings.city) {
    addPing({ x: +m.x, y: world.heightAt(+m.x, +m.z), z: +m.z, name: pl.name, color: pl.color });
    toast(`📍 ${pl.name} pinged a spot: look for the marker`, pl.color);
    sound.blip('ring');
  } else if (m.t === 'toilet' && m.city === settings.city && world?.toilets[m.i]) {
    world.resizeToilet(world.toilets[m.i], THREE.MathUtils.clamp(+m.scale || 1, 1, 8));
  } else if (m.t === 'hit' && pl && m.to === mp.myId && roomOpts.shove && isBot && !rampage.driving && potty.sitting <= 0 && !rgFrozen()) {
    // Shoved by a friend's robot: knocked back a few steps, no damage. Bigger robots shove harder;
    // bigger targets move less.
    const w = bot.walk;
    const push = 26 * Math.sqrt(+m.k || 1) / Math.sqrt(w.size);
    w.vel.x += (+m.dx || 0) * push;
    w.vel.z += (+m.dz || 0) * push;
    w.vel.y = Math.max(w.vel.y, 9);
    w.onGround = false;
    shake = Math.min(1.4, shake + 0.6);
    sound.noiseHit('boom', 0.4);
    message(`💥 ${pl.name} shoved you!`, 1.5);
  } else if (m.t === 'room-opts') {
    roomOpts = { ...roomOpts, ...m.opts };
    $('rgShove').checked = roomOpts.shove !== false;
  }
}
$('rgShove').onchange = () => mp.isHost && mp.send({ t: 'room-opts', opts: { shove: $('rgShove').checked } });
/**
 * Multiplayer: cars, trucks and boats crash into each other instead of driving
 * through. Each player's game bounces its own car off friends' cars (both see
 * the overlap, so both bounce), with a bang and a shake.
 */
let carBumpAt = 0;
function carCollisions() {
  const dr = isBot && rampage?.driving;
  if (!dr || !mp.room || !running) return;
  const me = flight.pos;
  const myR = props.radius(dr.item);
  for (const pl of friendsHere()) {
    if (!pl.ride || !props.kinds[pl.ride.kind] || !pl.pos) continue;
    const theirR = props.kinds[pl.ride.kind].r * (pl.ride.scale || 1);
    const dx = me.x - pl.pos.x;
    const dz = me.z - pl.pos.z;
    const d = Math.hypot(dx, dz) || 0.01;
    const touch = (myR + theirR) * 0.85;
    if (d >= touch || Math.abs(me.y - pl.pos.y) > 4 * Math.max(1, dr.item.scale || 1)) continue;
    // Push apart, and bounce away (harder the faster we were going).
    const nx = dx / d;
    const nz = dz / d;
    me.x += nx * (touch - d);
    me.z += nz * (touch - d);
    const speed = Math.hypot(flight.vel.x, flight.vel.z) + (pl.speed || 0);
    flight.vel.x = nx * Math.max(4, speed * 0.45);
    flight.vel.z = nz * Math.max(4, speed * 0.45);
    if (performance.now() - carBumpAt > 600) {
      carBumpAt = performance.now();
      const k = Math.min(1, speed / 30);
      rampage.burst((me.x + pl.pos.x) / 2, me.y + 2, (me.z + pl.pos.z) / 2, 3 + 4 * k, 0xd8d8d8, 6 + Math.round(10 * k));
      if (speed > 12) rampage.explode((me.x + pl.pos.x) / 2, me.y + 2, (me.z + pl.pos.z) / 2, 3 + 3 * k);
      sound.noiseHit('crash', 0.3 + 0.7 * k);
      shake = Math.min(1.6, shake + 0.3 + 0.7 * k);
      message(`💥 Crashed into ${pl.name}!`, 1.2);
    }
  }
}
/** Each frame: the emote chip, old pings. */
function updateFriends() {
  $('emoteChip').hidden = !(mp.room && running);
  $('rgChip').hidden = !(mp.room && running && mp.status === 'on');
  if (!running || !mp.room) $('rgPanel').hidden = true;
  const now = performance.now();
  for (const pg of pings.filter((x) => x.until < now)) pg.label.remove();
  pings = pings.filter((x) => x.until >= now);
  if (!mp.room && pings.length) {
    for (const pg of pings) pg.label.remove();
    pings = [];
  }
}
// The friend chips at the top of the screen: tap one to go to that friend.
$('buddies').addEventListener('click', (e) => {
  const el = e.target.closest('.buddy');
  if (!el) return;
  const pl = [...mp.players.values()][[...$('buddies').children].indexOf(el)];
  if (pl) goToFriend(pl);
});

// ------------------------------------------------------------------ formation flying and carrying friends (plan 05 step 8)
// Fly close behind a friend for 5 seconds: both get coloured smoke trails and
// the one behind gets a little extra speed (slipstream). A giant robot (4x or
// bigger) can pick up a friend's plane, copter or a smaller robot and throw it;
// the thrown player gets control back in the air.
class SmokeTrail {
  constructor(color) {
    this.n = 160;
    this.pos = new Float32Array(this.n * 3);
    this.i = 0;
    this.count = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 7, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.t = 0;
  }
  push(p, dt) {
    this.t += dt;
    if (this.t < 0.05) return;
    this.t = 0;
    this.pos.set([p.x + (Math.random() - 0.5) * 1.5, p.y + (Math.random() - 0.5) * 1.5, p.z + (Math.random() - 0.5) * 1.5], this.i * 3);
    this.i = (this.i + 1) % this.n;
    this.count = Math.min(this.n, this.count + 1);
    this.points.geometry.setDrawRange(0, this.count);
    this.points.geometry.attributes.position.needsUpdate = true;
  }
  dispose() {
    scene.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
const formation = { with: null, t: 0, mine: null, theirs: null, partnerTrail: new Map() };
function updateFormation(dt) {
  const flying = running && !isBot && !flight.onGround && !flight.crashed && mp.room;
  let lead = null;
  if (flying) {
    const f = flight.forward;
    for (const pl of friendsHere()) {
      if (pl.bot) continue;
      const d = pl.target.pos.clone().sub(flight.pos);
      const dist = d.length();
      // In their wake: they're ahead of me, within 70 m, roughly in front.
      if (dist > 8 && dist < 70 && d.dot(f) / dist > 0.85) lead = pl;
    }
  }
  // 5 seconds (real time) in the same friend's wake.
  if (!lead || lead !== formation.lead) formation.since = performance.now();
  formation.t = lead ? (performance.now() - formation.since) / 1000 : 0;
  formation.lead = lead;
  const on = !!lead && formation.t > 5;
  if (on && formation.with !== lead.id) {
    formation.with = lead.id;
    mp.send({ t: 'formation', with: lead.id, on: true });
    message(`💨 Formation with ${lead.name}! Slipstream boost`, 2.5);
    sound.blip('ring');
  } else if (!on && formation.with !== null && formation.t === 0) {
    mp.send({ t: 'formation', with: formation.with, on: false });
    formation.with = null;
  }
  // My trail while in formation (mine or a friend's); trails fade when it ends.
  const active = formation.with !== null || formation.partnerTrail.size > 0;
  if (active && flying) {
    formation.mine ||= new SmokeTrail(0xff5fa2);
    formation.mine.push(plane.group.position, dt);
  } else if (formation.mine && !active) {
    formation.mine.dispose();
    formation.mine = null;
  }
  // Slipstream: a little extra speed for the one behind.
  if (formation.with !== null && flying) flight.pos.addScaledVector(flight.forward, 3 * dt);
  // Partners' trails on my screen.
  for (const [id, trail] of formation.partnerTrail) {
    if (id === mp.myId) continue; // (marks that someone is in formation with me)
    const pl = mp.players.get(id);
    if (!pl) {
      trail.dispose();
      formation.partnerTrail.delete(id);
      continue;
    }
    trail.push(pl.pos, dt);
  }
}
function onFormation(m) {
  const pl = mp.players.get(m.id);
  if (!pl) return;
  // Both the follower and the leader get trails, on every screen.
  const ids = [m.id, m.with].filter((id) => id !== mp.myId);
  for (const id of ids) {
    const has = formation.partnerTrail.get(id);
    if (m.on && !has) formation.partnerTrail.set(id, new SmokeTrail(new THREE.Color(mp.players.get(id)?.color || '#ffffff').getHex()));
    if (!m.on && has) {
      has.dispose();
      formation.partnerTrail.delete(id);
    }
  }
  if (m.with === mp.myId) {
    if (m.on) message(`💨 ${pl.name} is flying in formation with you!`, 2.5);
    formation.partnerTrail.set(mp.myId, formation.partnerTrail.get(mp.myId) || { push() {}, dispose() {} });
    if (!m.on) formation.partnerTrail.delete(mp.myId);
  }
}

// Carrying friends: { by } when a friend's giant robot holds me, { who } when I hold a friend.
const carry = { by: null, who: null, since: 0 };
function tryCarryFriend() {
  if (!isBot || bot.walk.size < 4 || rampage.held || rampage.driving || !mp.room) return false;
  const k = bot.walk.size;
  const f = flight.forward;
  const hx = flight.pos.x + f.x * 5 * k;
  const hz = flight.pos.z + f.z * 5 * k;
  const pl = friendsHere().find((p) => (!p.bot || (p.size || 1) * 2 <= k) && !p.ride && Math.hypot(p.target.pos.x - hx, p.target.pos.z - hz) < 9 * k);
  if (!pl) return false;
  carry.who = pl.id;
  mp.send({ t: 'carry', to: pl.id });
  message(`🤖 Got ${pl.name}! GRAB again to throw them (gently)`, 2.5);
  sound.blip('load');
  return true;
}
function throwFriend() {
  const k = bot.walk.size;
  const f = flight.forward;
  mp.send({ t: 'carry-throw', to: carry.who, v: [+(f.x * 45).toFixed(1), 25, +(f.z * 45).toFixed(1)] });
  sound.blip('throw');
  message(`🤾 Threw ${nameOf(carry.who)}!`, 2);
  carry.who = null;
}
function onCarry(m) {
  if (m.to !== mp.myId) {
    if (m.t === 'carry-throw' || m.t === 'carry-free') return;
    return;
  }
  const pl = mp.players.get(m.id);
  if (m.t === 'carry' && pl) {
    if (rgRun) return; // not during room games
    if (isBot) rampage.release(flight);
    carry.by = m.id;
    carry.since = performance.now();
    message(`😱 ${pl.name}'s giant robot picked you up!`, 2.5);
  } else if (m.t === 'carry-throw' && carry.by === m.id) {
    carry.by = null;
    const v = new THREE.Vector3(+m.v[0] || 0, +m.v[1] || 0, +m.v[2] || 0);
    if (isBot) {
      bot.walk.vel.copy(v);
      bot.walk.onGround = false;
    } else {
      flight.resetAirborne(); // control back in the air
      flight.pos.y += 20;
    }
    message('🌀 Wheee! You have control again', 2);
  }
}
/** While carried: ride in the friend's robot hands (no control). Returns true when carried. */
function updateCarried() {
  if (!carry.by) return false;
  const pl = mp.players.get(carry.by);
  if (!pl || performance.now() - carry.since > 12000) {
    carry.by = null; // they left, or long enough: let go
    if (!isBot) flight.resetAirborne();
    return false;
  }
  const k = pl.size || 1;
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.quat).setY(0).normalize();
  flight.pos.set(pl.pos.x + fwd.x * 4 * k, pl.pos.y + 13 * k + (isBot ? 0 : plane.gearHeight), pl.pos.z + fwd.z * 4 * k);
  if (flight.vel) flight.vel.set(0, 0, 0);
  return true;
}

// ------------------------------------------------------------------ gamepad menus and PSG1 buttons
// With a gamepad, the menu and every pop-up work without touching the screen:
// the D-pad moves a highlight, A presses, B goes back, L1/R1 change city.
function navRoot() {
  for (const id of ['nameAsk', 'rgPanel', 'emoteWheel', 'rgResults', 'beerEnd', 'phonePanel', 'crashBox']) if (!$(id).hidden) return $(id);
  if (!running && !$('menu').hidden) return $('menuPanel');
  return null;
}
const padNav = new PadNav(navRoot);
// Room code picker for controllers: A on the code box, then the D-pad picks the
// letters (up/down change one, left/right move), A joins, B cancels. No typing.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
let codePick = null; // { letters: [4 indexes], slot }
function drawCodePick() {
  $('mpCodePick').innerHTML = codePick.letters
    .map((i, k) => `<b class="${k === codePick.slot ? 'on' : ''}">${CODE_LETTERS[i]}</b>`).join('') + '<small>▲▼ letter · ◀▶ move · A join · B cancel</small>';
}
function startCodePick() {
  const v = ($('mpCode').value.toUpperCase() + 'AAAA').slice(0, 4);
  codePick = { letters: [...v].map((c) => Math.max(0, CODE_LETTERS.indexOf(c))), slot: 0 };
  $('mpCode').hidden = true;
  $('mpCodePick').hidden = false;
  drawCodePick();
}
function endCodePick(join) {
  if (!codePick) return;
  $('mpCode').value = codePick.letters.map((i) => CODE_LETTERS[i]).join('');
  codePick = null;
  $('mpCode').hidden = false;
  $('mpCodePick').hidden = true;
  padNav.focus($('mpCode'));
  if (join) $('mpJoin').onclick();
}
input.on('nav', (dir) => {
  const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  if (codePick) {
    if (dy) codePick.letters[codePick.slot] = (codePick.letters[codePick.slot] - dy + CODE_LETTERS.length) % CODE_LETTERS.length;
    else codePick.slot = Math.min(3, Math.max(0, codePick.slot + dx));
    return drawCodePick();
  }
  if (dx && padNav.nudge(dx)) return;
  padNav.move(dx, dy);
});
input.on('navPress', () => {
  if (codePick) return endCodePick(true);
  if (padNav.current === $('mpCode')) return startCodePick();
  padNav.press();
});
input.on('navBack', () => {
  if (codePick) return endCodePick(false);
  if (!$('emoteWheel').hidden) return openEmotes(false);
  if (!$('rgPanel').hidden) return openRoomGames(false);
  const el = padNav.current;
  const d = el?.closest('details[open]');
  if (d) {
    d.open = false;
    padNav.focus(d.querySelector('summary'));
  } else if (!$('phonePanel').hidden) $('phonePanel').hidden = true;
  else if (!running && pausedFlight) $('resumeBtn').onclick();
});
input.on('navStart', () => {
  if (!$('crashBox').hidden) return respawnHere();
  if (!$('beerEnd').hidden) return $('beerAgain').click();
  if (!running && !building) (pausedFlight ? $('resumeBtn') : $('startRunway')).click();
});
input.on('navCity', (step) => {
  if (running || building) return;
  const keys = Object.keys(CITIES);
  applySetting('city', keys[(keys.indexOf(settings.city) + step + keys.length) % keys.length]);
});
// PSG1-only buttons while playing (see Input.pollButtons for the full layout).
input.on('l1', () => (melonPrompt() ? throwMelon() : isBot ? setTurbo((flight.turbo % 3) + 1) : running && startAutoLand()));
input.on('dUp', () => (isBot ? running && rampage.resize(flight, 2) && updateBotHud() : toggleMap()));
input.on('dDown', () => (isBot ? running && rampage.resize(flight, 0.5) && updateBotHud() : goPotty()));
// D-pad left/right: potty and "not now"; in a police car, ambulance or fire truck, lights and siren
// (in the ice cream truck, lights and music).
input.on('dLeft', () => (emVehicle() ? toggleEmLights() : goPotty()));
input.on('dRight', () => (emVehicle() ? padSong() : potty.need ? skipPotty() : coach && nextCoach()));
// A controller plugged into a phone (like a GameSir) or a computer: once it's
// used, the on-screen touch buttons go away so more of the screen is visible,
// and hints name the controller's buttons (Xbox layout). Unplugging it, or
// touching the screen's controls area, brings the touch buttons back.
let padPlay = false;
const PAD_HINTS = { autoLandBtn: 'LB', driveBtn: 'X', crashRespawn: 'START', crashRetry: '', crashMenu: '' };
function setPadPlay(on) {
  if (__PSG1__ || padPlay === on) return;
  padPlay = on;
  document.body.classList.toggle('pad-play', on);
  for (const [id, name] of Object.entries(PAD_HINTS)) {
    const k = $(id)?.querySelector('kbd');
    if (!k) continue;
    k.dataset.key ??= k.textContent;
    k.textContent = on ? name : k.dataset.key;
    k.classList.toggle('pad', on);
    k.hidden = on && !name;
  }
  if (on && running) message('🎮 Controller on: touch buttons hidden<small>Menu → Controls &amp; tips lists the buttons</small>', 3);
}
input.on('padActive', (gp) => {
  if (!__PSG1__ && isPsg1Pad(gp) && !isPsg1()) startBrowserPsg1();
  setPadPlay(true);
});
/**
 * Playing in the PSG1's own browser (the PSG1 app can't be installed by ADB):
 * when its built-in controller is used, switch to the PSG1 layout, button names
 * (A on the right) and graphics settings. Other website players never see this.
 */
function startBrowserPsg1() {
  enablePsg1();
  usePsg1Prefs();
  import('./psg1.css');
  Object.assign(PAD_HINTS, { autoLandBtn: 'L1', driveBtn: 'Y' });
  document.querySelector('details.help .controls')?.insertAdjacentHTML('beforebegin', PSG1_CONTROLS);
  camera.fov = 72;
  camera.updateProjectionMatrix();
  applyQuality();
  if (!$('pottyBtn').querySelector('kbd')) $('pottyBtn').insertAdjacentHTML('beforeend', pad('◀'));
  if (!$('pottySkip').querySelector('kbd')) $('pottySkip').insertAdjacentHTML('beforeend', ` ${pad('▶')}`);
  toast('🎮 PSG1 controls on', '#2f7fe0');
}
input.on('padGone', () => {
  setPadPlay(false);
  if (running) message('Controller unplugged: touch buttons are back', 2.5);
});
if (!__PSG1__) {
  document.querySelector('details.help .controls')?.insertAdjacentHTML('beforebegin', `
<div class="controls pad-only xbox-guide">
  <div><b>Left stick</b> steer &amp; climb · <b>right stick</b> ◀▶ rudder, ▲▼ throttle (or <kbd class="pad">RT</kbd>/<kbd class="pad">LT</kbd>) · <kbd class="pad pad-A">A</kbd> brake</div>
  <div>Copter: <b>left stick</b> ◀▶ turn, ▲▼ speed · <b>right stick</b> ▲▼ up / down</div>
  <div><kbd class="pad pad-B">B</kbd> floats · <kbd class="pad">RB</kbd> turbo · <kbd class="pad">LB</kbd> auto-land · <kbd class="pad pad-Y">Y</kbd> camera</div>
  <div><kbd class="pad pad-X">X</kbd> robot mode: left stick walks (all the way to run), <kbd class="pad pad-A">A</kbd> jump (hold to fly), <kbd class="pad">RB</kbd> smash,
    <kbd class="pad pad-B">B</kbd> grab and throw, <kbd class="pad pad-X">X</kbd> drive (next to a car, boat or plane), <kbd class="pad">LB</kbd> turbo, <kbd class="pad">▲</kbd><kbd class="pad">▼</kbd> supersizer,
    click the <b>right stick</b> to grow the robot, the <b>left stick</b> to shrink it</div>
  <div><kbd class="pad">◀</kbd> potty · <kbd class="pad">▶</kbd> not now · <kbd class="pad">VIEW</kbd> big map · <kbd class="pad">MENU</kbd> pause</div>
  <div>Menus: D-pad moves · <kbd class="pad pad-A">A</kbd> choose · <kbd class="pad pad-B">B</kbd> back · <kbd class="pad">LB</kbd><kbd class="pad">RB</kbd> city · <kbd class="pad">MENU</kbd> play</div>
</div>`);
}

/** Button names as printed on the PSG1 instead of keyboard keys. */
function applyPsg1Hints() {
  const kbd = (id, html) => {
    const k = $(id)?.querySelector('kbd');
    if (k) k.outerHTML = html;
  };
  kbd('autoLandBtn', pad('L1'));
  kbd('driveBtn', pad('Y'));
  kbd('crashRespawn', pad('START'));
  if (!$('pottyBtn').querySelector('kbd')) $('pottyBtn').insertAdjacentHTML('beforeend', pad('◀'));
  if (!$('pottySkip').querySelector('kbd')) $('pottySkip').insertAdjacentHTML('beforeend', ` ${pad('▶')}`);
  // The PSG1 controls guide, and a device check page, in the menu.
  document.querySelector('details.help .controls')?.insertAdjacentHTML('beforebegin', PSG1_CONTROLS);
  $('tutorialBtn').insertAdjacentHTML('afterend', '<a class="small-btn" id="diagLink" href="./psg1/diag.html">Device check (buttons, screen, graphics)</a>');
  // Online or not: everything plays offline; rooms and leaderboards need a connection.
  $('menuPanel').querySelector('.menu-head')?.insertAdjacentHTML('afterend', '<div id="netNote"></div>');
  const net = () => {
    const on = navigator.onLine;
    $('netNote').classList.toggle('offline', !on);
    $('netNote').innerHTML = on
      ? '📶 <b>Online</b>: multiplayer rooms and leaderboards are on'
      : '✈️ <b>Offline</b>: every city and game works. Connect to Wi-Fi for multiplayer rooms and leaderboards';
  };
  addEventListener('online', net); // (the lobby reconnects by itself every few seconds)
  addEventListener('offline', net);
  net();
}
const PSG1_CONTROLS = `
<div class="controls psg1-only">
            <div><b>Left stick</b> steer &amp; climb · <b>Right stick</b> ◀▶ rudder, ▲▼ throttle · <kbd class="pad">B</kbd> brake</div>
            <div>Copter: <b>left stick</b> ◀▶ turn, ▲▼ speed · <b>right stick</b> ▲▼ up / down</div>
            <div><kbd class="pad">A</kbd> floats (shuttle: hover mode) · <kbd class="pad">R1</kbd> turbo · <kbd class="pad">L1</kbd> auto-land · <kbd class="pad">X</kbd> camera</div>
            <div><kbd class="pad">Y</kbd> robot mode: walk with the left stick (all the way to run), <kbd class="pad">B</kbd> jump (hold to fly),
              <kbd class="pad">R1</kbd> smash, <kbd class="pad">A</kbd> grab and throw, <kbd class="pad">Y</kbd> drive (next to a car, boat or plane), <kbd class="pad">L1</kbd> turbo, <kbd class="pad">▲</kbd><kbd class="pad">▼</kbd> supersizer,
              click the <b>right stick</b> to grow the robot, the <b>left stick</b> to shrink it</div>
            <div><kbd class="pad">◀</kbd> potty · <kbd class="pad">▶</kbd> not now · <kbd class="pad">SELECT</kbd> big map · <kbd class="pad">START</kbd> menu</div>
            <div>Menus: <kbd class="pad">✚</kbd> move · <kbd class="pad">A</kbd> choose · <kbd class="pad">B</kbd> back · <kbd class="pad">L1</kbd><kbd class="pad">R1</kbd> city · <kbd class="pad">START</kbd> play</div>
          </div>`;
if (__PSG1__) applyPsg1Hints();

// ------------------------------------------------------------------ Android app
// The app (android/) is a window onto this page and adds "LegoSkyApp/<version>" to
// its user agent. Phone Back while flying opens the menu; from the menu it leaves the app.
window.legoSkyBack = () => {
  if (!$('phonePanel').hidden) $('phonePanel').hidden = true;
  else if (running) $('helpBtn').onclick();
  else return false;
  return true;
};
{
  const appVersion = __PSG1__ ? 0 : +(navigator.userAgent.match(/LegoSkyApp\/(\d+)/)?.[1] || 0);
  const link = $('androidLink');
  if (appVersion) {
    // In the app: offer the newer APK when the server has one.
    fetch(new URL('/downloads/lego-sky.json', SITE), { cache: 'no-store' }) // (the server's, also from the built-in copy)
      .then((r) => r.json())
      .then((latest) => {
        if (latest.versionCode > appVersion) {
          link.textContent = `📲 Update the app (version ${latest.versionName})`;
          link.href = new URL('/downloads/lego-sky.apk', SITE).href;
          link.hidden = false;
        }
      })
      .catch(() => {});
  } else if (/Android/i.test(navigator.userAgent) && !__PSG1__) {
    link.hidden = false;
  }
}

// ------------------------------------------------------------------ phone controller
const STATUS = {
  waiting: ['Waiting for your phone…', ''],
  connected: ['Phone connected! ✅', 'ok'],
  offline: ["Can't reach the phone relay. It only works when the game is hosted on your server.", 'bad'],
};
const remote = new RemoteLink(input, {
  onStatus(state) {
    const [text, cls] = STATUS[state];
    $('phoneStatus').textContent = state === 'connected' && remote.pads > 1 ? `${remote.pads} phones connected ✅` : text;
    $('phoneStatus').className = `status ${cls}`;
    $('phoneChip').classList.toggle('on', state === 'connected');
    if (state === 'connected' && !$('phonePanel').hidden) setTimeout(() => ($('phonePanel').hidden = true), 1500);
  },
});
async function showPhonePanel() {
  remote.connect();
  $('roomCode').textContent = remote.code;
  $('padUrl').textContent = remote.padUrl;
  $('qr').src = await remote.qrDataUrl();
  $('phonePanel').hidden = false;
}
$('phoneBtn').onclick = showPhonePanel;
$('phoneChip').onclick = showPhonePanel;
// Phones in a browser: a button to go fullscreen again (the address bar eats the screen).
const goFullscreen = () => document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
  .then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
$('fsChip').onclick = goFullscreen;
const updateFsChip = () => ($('fsChip').hidden = !input.isTouch || !document.fullscreenEnabled || !!document.fullscreenElement);
document.addEventListener('fullscreenchange', updateFsChip);
updateFsChip();
$('phoneDone').onclick = () => ($('phonePanel').hidden = true);
setInterval(() => {
  if (!plane) return;
  const p = plane.group.position;
  remote.sendTelemetry({
    menu: !running,
    spd: Math.round(flight.speed * 1.944),
    alt: Math.round((p.y - plane.gearHeight + world.baseElevation) * 3.281),
    gear: isBot ? 'ROBOT' : flight.isCar ? 'CAR' : plane.hovercraft && isHeli ? 'HOVER' : flight.floats ? 'FLOATS' : isHeli ? 'LEGS' : 'WHEELS',
    bot: isBot,
    turbo: flight.turbo,
    vehicle: isHeli ? 'heli' : ownKind(settings.vehicle), // (hover mode: the phone shows the LIFT slider)
    crashed: flight.crashed,
    thr: flight.throttle,
  });
}, 200);

input.on('cam', () => (camMode = (camMode + 1) % CAMS.length));
input.on('autoland', () => running && !isBot && startAutoLand());
$('autoLandBtn').onclick = () => startAutoLand();
input.on('floats', () => (isBot ? botGrab() : toggleFloats()));
// Turbo modes: 1X normal, T2X and T3X multiply top speed by 2 and 3.
const turboName = (t) => (t === 1 ? '1X' : `T${t}X`);
function setTurbo(t) {
  if (!running) return;
  flight.turbo = t;
  if (!isBot) $('turboChip').textContent = t === 1 ? 'TURBO' : turboName(t); // (the robot's is SMASH)
  if (!isBot) $('turboChip').classList.toggle('on', t > 1);
  $('botTurboChip').textContent = t === 1 ? 'TURBO' : turboName(t);
  $('botTurboChip').classList.toggle('on', t > 1);
  message(t === 1 ? 'Turbo off — normal speed' : isBot ? `🚀 ${turboName(t)} — rocket legs, ${t}× speed and higher jumps!` : `🚀 ${turboName(t)} — ${t}× speed!`, 1.8);
}
input.on('turbo', () => (isBot ? botSmash() : setTurbo((flight.turbo % 3) + 1)));
input.on('turbo1', () => setTurbo(1));
input.on('turbo2', () => setTurbo(2));
input.on('turbo3', () => setTurbo(3));
input.on('map', toggleMap);
input.on('menuStart', () => !running && start(false));
input.on('menuAir', () => !running && start(true));
input.on('reset', () => running && start(false));
input.on('air', () => running && start(true));
input.on('pause', () => (running ? $('helpBtn').onclick() : pausedFlight && $('resumeBtn').onclick()));

// ------------------------------------------------------------------ robot mode
// F (or the 🤖 button) unfolds the vehicle into a giant robot and back. On the
// ground the robot walks; changing in the air drops it, and it lands with a
// stomp. Changing back on the ground parks the vehicle there; in the air (off a
// jump or a rooftop) it flies off.
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function transform() {
  if (!running || autoLand || (!isBot && flight.crashed)) return;
  if (morph) finishMorph(); // changing again mid-change: skip to the end of the first
  if (!isBot && plane.batmobile && flight.isCar) return batCarToFly(); // car -> flying car -> robot -> car
  const from = plane.group;
  if (trainOn) return message('🚆 Get off the train first', 1.5);
  if (isBot && world.airport?.inside(flight.pos)) return message('🧍 Go outside to change back<small>There\'s no room for a plane in here!</small>', 2.5);
  if (!isBot) {
    ensureBotFor(plane);
    unfold = -0.3; // the kit parts swing out as it finishes growing
    bot.model.setUnfold(0);
    const p = flight.pos;
    const yaw = -THREE.MathUtils.degToRad(flight.heading);
    bot.walk.place(new THREE.Vector3(p.x, p.y - plane.gearHeight, p.z), yaw, flight.vel);
    bot.walk.turbo = bot.walk.turboNow = flight.turbo || 1; // turbo carries over
    vehicle = { model: plane, flight };
    plane = bot.model;
    flight = bot.walk;
    isBot = true;
    message(isPsg1() ? `🤖 Robot mode!<small>R1 smash · A grab, throw or drive · B jump (hold to fly) · stick all the way to run · Y change back</small>`
      : padPlay ? '🤖 Robot mode!<small>RB smash · B grab, throw or drive · A jump (hold to fly) · stick all the way to run · X change back</small>'
      : input.isTouch ? '🤖 Robot mode! SMASH buildings, GRAB things and throw them'
      : '🤖 Robot mode!<small>X smash · G grab and throw · Space jump (hold to fly) · Shift run · F change back</small>', 4);
  } else {
    rampage.release(flight);
    if (ownStale) rebuildOwnVehicle(); // the parked plane you flew was left somewhere: your own is back
    clearLeftBehind(); // you're your own vehicle again: no copy waiting somewhere
    const p = flight.pos;
    const yaw = flight.yaw;
    const parked = flight.onGround && p.y - world.heightAt(p.x, p.z) < 1.5;
    const { turbo } = flight; // turbo carries back
    plane = vehicle.model;
    flight = vehicle.flight;
    vehicle = null;
    isBot = false;
    // The Batmobile: the car if the robot stands on the ground, else the flying car.
    if (plane.batmobile) setBatForm(parked && !batCarLocked());
    parked ? flight.reset() : flight.resetAirborne();
    flight.turbo = turbo || 1;
    flight.pos.set(p.x, p.y + plane.gearHeight + (parked ? 0 : 3), p.z);
    if (isHeli) {
      flight.yaw = yaw;
      flight._updateQuat();
    } else {
      flight.quat.setFromAxisAngle(Y_AXIS, yaw);
      tilt = parked && !plane.level ? GROUND_TILT : 0;
    }
    if (flight.isCar) flight.place(p, yaw, 0);
    if (parked && world.isWater(p.x, p.z) && !plane.batmobile) flight.floats = true; // changing back in a lake: floats out
    input.syncThrottle(flight.throttle);
    input.resetLift();
    wasOnGround.v = flight.onGround;
    message(flight.isCar ? '🚗 Back to the car!<small>Stick or W/S: gas and reverse · steer left and right · change again to fly</small>'
      : parked ? 'Back to the vehicle. Ready for takeoff!' : 'Back to the vehicle. Fly!', 2);
  }
  morph = { t: 0, from, to: plane.group };
  plane.group.visible = true;
  camInit = false;
  trail = [];
  sound.blip('transform');
  mpAct('morph');
  setBotUi();
}

function finishMorph() {
  if (unfold < 1) {
    unfold = 1;
    bot.model.setUnfold(1);
  }
  if (!morph) return;
  morph.from.visible = false;
  morph.from.scale.setScalar(morphSize(morph.from));
  morph.to.scale.setScalar(morphSize(morph.to));
  morph = null;
}

/** Back to the vehicle at once, with no animation (restarts, menu changes). */
function leaveBot() {
  finishMorph();
  if (!isBot) return;
  rampage?.release(flight);
  bot.model.group.visible = false;
  plane = vehicle.model;
  flight = vehicle.flight;
  plane.group.visible = true;
  vehicle = null;
  isBot = false;
  setBotUi();
}

/** Full size of a shape: the robot keeps its grown size. */
const morphSize = (g) => (g === bot.model.group ? bot.walk.size : 1);

/** The shape change: the old shape spins and shrinks while the new one grows. */
function updateMorph(dt) {
  morph.t = Math.min(1, morph.t + dt / 0.55);
  const u = morph.t * morph.t * (3 - 2 * morph.t);
  morph.from.position.copy(plane.group.position);
  morph.from.scale.setScalar(Math.max(0.001, 1 - u) * morphSize(morph.from));
  morph.from.rotation.y += dt * 14;
  morph.to.scale.setScalar(Math.max(0.001, u) * morphSize(morph.to));
  if (morph.t >= 1) finishMorph();
}

function setBotUi() {
  document.body.classList.toggle('bot', isBot);
  input.botMode = isBot;
  // While driving a supersized car: JUMP and GRAB get out, SMASH honks (and boosts).
  const car = isBot && !!rampage?.driving;
  const hoverBtn = !isBot && plane?.hovercraft ? (isHeli ? 'FLY' : 'HOVER') : 'FLOATS'; // the shuttle: hover mode switch
  for (const [act, label] of [['brake', ['BRAKE', 'JUMP', 'EXIT']], ['floats', [hoverBtn, 'GRAB', 'EXIT']]]) {
    document.querySelector(`#touchButtons [data-act=${act}]`).textContent = label[car ? 2 : +isBot];
  }
  $('turboChip').textContent = car ? 'HORN' : isBot ? 'SMASH' : flight.turbo > 1 ? turboName(flight.turbo) : 'TURBO';
  $('turboChip').classList.toggle('on', !isBot && flight.turbo > 1);
  $('botChip').classList.toggle('on', isBot);
  // The transform button names what comes next (the Batmobile has three forms).
  const next = nextForm();
  $('botChip').textContent = next.icon;
  $('botChip').title = next.name;
  $('botTurboChip').textContent = flight.turbo > 1 ? turboName(flight.turbo) : 'TURBO';
  $('botTurboChip').classList.toggle('on', flight.turbo > 1);
  updateBotHud();
}

function updateBotHud() {
  const n = rampage?.total || 0;
  $('botHud').hidden = !isBot && !n;
  $('botHud').textContent = `🤖${bot?.walk.size !== 1 ? ` ${sizeName(bot.walk.size)}×` : ''} 💥 ${n} smashed${rampage?.held ? ` · holding ${props.info(rampage.held.item.kind).name}` : ''}${rampage?.driving ? ` · driving ${props.info(rampage.driving.item.kind).name}` : ''}`;
}
function botSmash() {
  if (!running || !isBot) return;
  if (squid?.holding) {
    // In the squid's grip: punch the tentacle (or mash the boat's horn boost).
    if (rampage.driving) sound.blip('horn');
    else {
      bot.model.punch?.();
      mpAct('punch');
    }
    squid.press('smash');
    return;
  }
  if (game instanceof PottyTime && potty.sitting > 0) return game.mash(); // mash to go faster
  if (!rampage.driving && !rampage.held) {
    mpAct('punch');
    setTimeout(shoveCheck, 160); // when the fist lands
  }
  rampage.smash(flight);
  setTimeout(updateBotHud, 300);
}
function botGrab() {
  if (!running || !isBot) return;
  if (carry.who) return throwFriend();
  if (!rampage.held && tryCarryFriend()) return;
  rampage.grabOrThrow(flight);
  updateBotHud();
}
// Next to a car, boat or parked plane (the DRIVE prompt is showing), the robot
// button gets in it; anywhere else it changes shape.
input.on('transform', () => (isBot && driveTargetNow && !rampage.driving ? enterVehicle() : transform()));
// The T key and the robot's own TURBO button cycle turbo in either shape
// (the vehicle's TURBO button doubles as SMASH for the robot).
input.on('turboKey', () => setTurbo((flight.turbo % 3) + 1));
input.on('botTurbo', () => setTurbo((flight.turbo % 3) + 1));
// Growing the robot itself: 1/4x, 1/2x, 1x, 2x, 4x, 8x. A bigger robot breaks
// taller buildings, and at 8x even the hand-built landmarks; a shrunk one only sheds and small houses.
function growBot(step) {
  if (!running || !isBot || potty.sitting > 0) return;
  const w = bot.walk;
  const i = ROBOT_SIZES.indexOf(w.size);
  const next = ROBOT_SIZES[THREE.MathUtils.clamp(i + step, 0, ROBOT_SIZES.length - 1)];
  if (next === w.size) return message(step > 0 ? '🤖 That\'s as big as the robot gets (8×)!' : '🤖 That\'s as small as the robot gets (Mini)!', 2);
  if (step > 0 && world.airport?.inside(w.pos)) return message('🧍 Too cramped to grow in here!<small>Go outside first</small>', 2);
  rampage.release(w);
  w.setSize(next);
  rampage.power = next;
  sound.blip(step > 0 ? 'grow' : 'shrink');
  shake = Math.min(1.6, shake + (step > 0 ? 0.8 : 0.3));
  rampage.burst(w.pos.x, w.pos.y + 6 * next, w.pos.z, 8 * next, step > 0 ? 0x4fd8ff : 0xc06bff, 16);
  const can = { 0.125: 'nothing: just the right size for doorways', 0.25: 'sheds and the smallest houses', 0.5: 'small houses up to 30 m', 1: 'buildings up to 80 m', 2: 'buildings up to 200 m', 4: 'any building', 8: 'any building AND landmarks' }[next];
  message(`🤖 ${step > 0 ? 'Grew' : 'Shrank'} to ${next === 0.125 ? 'Mini' : `${sizeName(next)}×`}!<small>${next === 0.125 ? 'Person-sized: walk into the airport!' : `Can smash ${can}`}</small>`, 3);
  updateBotHud();
}
input.on('grow', () => growBot(1));
input.on('shrink', () => growBot(-1));
input.on('bigger', () => running && isBot && rampage.resize(flight, 2) && updateBotHud());
input.on('smaller', () => running && isBot && rampage.resize(flight, 0.5) && updateBotHud());
input.on('smash', botSmash);
input.on('grab', botGrab);
setInterval(() => isBot && updateBotHud(), 500);

// ------------------------------------------------------------------ settings, sky, quality
// Time of day: sky and fog color, light color and direction, and how lit the windows are.
const SKIES = {
  day: { sky: SKY, hemi: [0xdff0ff, 0x6a8a50, 1.6], sun: [0xfff4e0, 2.2], dir: [-0.45, 0.8, 0.35], night: 0 },
  sunset: { sky: 0xf0a56c, hemi: [0xffd9b0, 0x6a5a48, 1.0], sun: [0xff9a4a, 1.9], dir: [-0.85, 0.22, 0.3], night: 0.35 },
  night: { sky: 0x0b1430, hemi: [0x8fa8ff, 0x1c2433, 0.45], sun: [0xaab8ff, 0.55], dir: [0.4, 0.75, -0.3], night: 1 },
};
function applySky() {
  const k = SKIES[prefs.sky] || SKIES.day;
  scene.background.setHex(k.sky);
  scene.fog.color.setHex(k.sky);
  hemi.color.setHex(k.hemi[0]);
  hemi.groundColor.setHex(k.hemi[1]);
  hemi.intensity = k.hemi[2];
  sun.color.setHex(k.sun[0]);
  sun.intensity = k.sun[1];
  SUN_DIR.set(...k.dir).normalize();
  NIGHT.value = k.night;
  applyNight();
}
/** Night lights for this look: street lamps, car lights, Google 3D dimmed with lit windows. */
function applyNight() {
  const v = NIGHT.value;
  nightLights?.setNight(v);
  traffic?.setNight(v);
  setVehicleLightsNight(v);
  google?.setNight(v, prefs.sky === 'sunset');
}
for (const b of $('segSky').querySelectorAll('button')) {
  b.onclick = () => {
    prefs.sky = b.dataset.v;
    savePrefs();
    applySky();
    updateMenu();
  };
}
/**
 * How many screen pixels per CSS pixel to draw. The PSG1 preset draws at the
 * screen's native resolution (1240 x 1080), times the automatic render scale.
 */
let renderScale = 1;
function pixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  // PSG1: native resolution times the automatic scale, Low or not. There, Low
  // (no shadows, fewer cars, nearer fog) frees time so the scale can stay high.
  if (isPsg1()) return dpr * renderScale;
  if (prefs.low) return Math.min(dpr, 1) * 0.8;
  return Math.min(dpr, IS_TOUCH ? 1.25 : 2) * renderScale;
}
// Automatic scaling (on in PSG1 mode, or with ?autoscale): if frames take longer
// than 22 ms for two seconds, draw fewer pixels; give them back when there's room.
const AUTO_SCALE_Q = new URLSearchParams(location.search).has('autoscale');
const autoScale = () => isPsg1() || AUTO_SCALE_Q;
const SCALES = [1, 0.85, 0.72, 0.6, 0.5];
const perf = { avg: 16, slow: 0, fast: 0, fps: 60, shown: 0, frames: 0, t: 0 };
function updatePerf(rawDt) {
  perf.avg += (rawDt * 1000 - perf.avg) * 0.1;
  perf.frames++;
  perf.t += rawDt;
  if (perf.t >= 0.5) {
    perf.fps = perf.frames / perf.t;
    perf.frames = perf.t = 0;
    if ($('fps')) $('fps').textContent = `${Math.round(perf.fps)} fps · ${Math.round(perf.avg)} ms · ${Math.round(renderScale * 100)}%`;
  }
  if (!autoScale() || !running || (prefs.low && !isPsg1())) return;
  perf.slow = perf.avg > 22 ? perf.slow + rawDt : 0;
  perf.fast = perf.avg < 14 ? perf.fast + rawDt : 0;
  const i = SCALES.indexOf(renderScale);
  if (perf.slow > 2 && i < SCALES.length - 1) setRenderScale(SCALES[i + 1]);
  else if (perf.fast > 6 && i > 0) setRenderScale(SCALES[i - 1]);
}
function setRenderScale(s) {
  renderScale = s;
  perf.slow = perf.fast = 0;
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight);
}
if (new URLSearchParams(location.search).has('fps')) {
  const el = Object.assign(document.createElement('div'), { id: 'fps' });
  document.body.appendChild(el);
}

/** Low graphics: lower resolution, no shadows, nearer fog (and fewer cars from the next city load). */
/**
 * How far the fog reaches (nearer with Low graphics), and how far the camera
 * draws. On the PSG1 nothing is drawn past the fog: beyond it everything is
 * already sky-colored, and the big cities can't afford the extra drawing.
 */
function setViewRange() {
  scene.fog.far = (google ? 30000 : data.fog?.[1] ?? 11000) * (prefs.low ? 0.6 : 1);
  if (isPsg1() && !google) {
    // Hong Kong's harbour view reaches 24 km; the PSG1 stops at 9.
    scene.fog.far = Math.min(scene.fog.far, 9000);
    scene.fog.near = Math.min(scene.fog.near, scene.fog.far * 0.4);
  }
  camera.far = isPsg1() && !google ? scene.fog.far + 200 : google ? 60000 : 40000;
  camera.updateProjectionMatrix();
}
function applyQuality() {
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !prefs.low;
  sun.castShadow = !prefs.low;
  if (world) setViewRange();
  scene.traverse((o) => o.material && (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)));
}
/**
 * In the PSG1's browser: switch to the PSG1's own settings, starting (the first
 * time) from the website's with Low graphics on, the PSG1 preset.
 */
function usePsg1Prefs() {
  if (PREFS_KEY === 'legosky.psg1.prefs') return;
  PREFS_KEY = 'legosky.psg1.prefs';
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
  } catch {}
  Object.assign(prefs, saved || { low: true });
  if (!saved?.pottyOffOnce) Object.assign(prefs, { potty: 'off', pottyOffOnce: 1 }); // no potty pop-up (see above)
  savePrefs();
  applyPrefs();
}
function applyPrefs() {
  input.sens = prefs.sens / 100;
  input.invertPitch = prefs.invert;
  sound.muted = !prefs.sound;
  sound.setMusic?.(prefs.music);
  $('setSens').value = prefs.sens;
  $('setSensOut').textContent = `${prefs.sens}%`;
  $('setInvert').checked = prefs.invert;
  $('setSound').checked = prefs.sound;
  $('setMusic').checked = prefs.music;
  $('setLow').checked = prefs.low;
  for (const b of $('setPotty').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === prefs.potty);
  for (const b of $('setMonster').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === prefs.monster);
  squid?.setOn(prefs.monster !== 'off');
}
for (const b of $('setMonster').querySelectorAll('button')) {
  b.onclick = () => {
    prefs.monster = b.dataset.v;
    savePrefs();
    applyPrefs();
  };
}
for (const b of $('setPotty').querySelectorAll('button')) {
  b.onclick = () => {
    const was = prefs.potty;
    prefs.potty = b.dataset.v;
    savePrefs();
    applyPrefs();
    // Switching from Off (or to a slower pace) restarts the countdown at the new pace.
    if (was !== prefs.potty && pottyRate()) potty.timer = pottyRate().first;
  };
}
$('setSens').oninput = () => {
  prefs.sens = Number($('setSens').value);
  savePrefs();
  applyPrefs();
};
for (const [id, key] of [['setInvert', 'invert'], ['setSound', 'sound'], ['setMusic', 'music'], ['setLow', 'low']]) {
  $(id).onchange = () => {
    prefs[key] = $(id).checked;
    savePrefs();
    applyPrefs();
    if (key === 'low') applyQuality();
  };
}
input.on('invert', () => {
  prefs.invert = input.invertPitch;
  savePrefs();
  applyPrefs();
  message(input.invertPitch ? 'Pitch inverted (flight-sim style)' : 'Pitch normal', 1.5);
});
input.on('mute', () => {
  prefs.sound = !prefs.sound;
  savePrefs();
  applyPrefs();
});

// ------------------------------------------------------------------ the flying lesson
// A first-time player gets one instruction at a time until they have taken off,
// steered, become a robot, smashed and thrown something, and changed back.
let coach = null; // { steps, i, mark }
function coachSteps() {
  const t = input.isTouch;
  // PSG1, or any controller in use: hints name buttons (Xbox names on a controller).
  const P = isPsg1() || padPlay;
  const XBOX = { Y: 'X', A: 'B', R1: 'RB', L1: 'LB' };
  const pad = (k) => padGlyph(isPsg1() ? k : XBOX[k] || k);
  const tiltOn = () => input.tilt.active;
  const K = (k) => `<kbd>${k}</kbd>`;
  const agl = () => flight.pos.y - plane.gearHeight - world.heightAt(flight.pos.x, flight.pos.z);
  const fly = isHeli ? [
    { text: () => (P ? `Push the right stick up to lift off` : t ? 'Slide <b>LIFT</b> up to take off' : `Hold ${K('W')} to lift off`), done: () => !isBot && agl() > 20 },
    { text: () => (P ? 'Push the left stick up to fly forward' : t ? 'Slide <b>SPEED</b> up to fly forward' : `Hold ${K('Shift')} to fly forward`), done: () => flight.speed > 15 },
  ] : [
    { text: () => (P ? 'Hold the right stick up until the throttle bar is full' : t ? 'Slide the <b>THROTTLE</b> all the way up' : `Hold ${K('Shift')} until the throttle bar is full`), done: () => flight.throttle > 0.9 || !flight.onGround },
    { text: () => (P ? `At 60 mph, ${prefs.invert ? 'pull the left stick back' : 'push the left stick up'} to lift off` : t ? (tiltOn() ? 'At 60 mph, tip the top of the phone toward you to lift off' : 'At 60 mph, push the stick up to lift off')
      : `At 60 mph, hold ${K('W')} to lift off`), done: () => !isBot && agl() > 25 },
  ];
  return [
    ...fly,
    { text: () => (P ? 'Turn with the left stick' : t ? (tiltOn() ? 'Tilt the phone like a steering wheel to turn' : 'Move the stick left or right to turn') : `Turn with ${K('A')} and ${K('D')}`),
      start: () => (coach.mark = flight.heading), done: () => Math.abs(((flight.heading - coach.mark + 540) % 360) - 180) > 40 },
    { text: () => (P ? `Press ${pad('Y')} to turn into a giant robot. It works in mid-air!` : t ? 'Tap <b>🤖</b> to turn into a giant robot. It works in mid-air!' : `Press ${K('F')} to turn into a giant robot. It works in mid-air!`), done: () => isBot },
    { text: () => (P ? `Walk up to a building with the left stick and press ${pad('R1')} to smash it` : t ? 'Walk up to a building with the stick and tap <b>SMASH</b>' : `Walk up to a building (${K('W')}${K('A')}${K('S')}${K('D')}) and press ${K('X')} to smash it`), done: () => isBot && rampage.total > 0 },
    { text: () => (P ? `Find a car or boulder, press ${pad('A')} to grab it, and ${pad('A')} again to throw` : t ? 'Find a car or boulder, tap <b>GRAB</b>, then <b>GRAB</b> again to throw it' : `Find a car or boulder, press ${K('G')} to grab it, and ${K('G')} again to throw`),
      done: () => rampage.stats.thrown > 0 },
    { text: () => (P ? `Press ${pad('Y')} again to change back, and fly!` : t ? 'Tap <b>🤖</b> again to change back, and fly!' : `Press ${K('F')} again to change back, and fly!`), done: () => !isBot },
  ];
}
function startCoach() {
  coach = { steps: coachSteps(), i: -1 };
  nextCoach();
}
function nextCoach() {
  coach.i++;
  const step = coach.steps[coach.i];
  if (!step) return endCoach(true);
  step.start?.();
  $('coach').hidden = false;
  $('coachStep').textContent = `Step ${coach.i + 1} of ${coach.steps.length}`;
}
function endCoach(finished) {
  coach = null;
  $('coach').hidden = true;
  try {
    localStorage.setItem('legosky.lesson', '1');
  } catch {}
  if (finished) message('🎓 Lesson complete! Try a game from the menu', 4);
}
function updateCoach() {
  if (!coach) return;
  const step = coach.steps[coach.i];
  $('coachText').innerHTML = step.text();
  if (step.done()) {
    sound.blip('load');
    nextCoach();
  }
}
$('coachSkip').onclick = () => coach && nextCoach();
$('coachEnd').onclick = () => endCoach(false);
$('tutorialBtn').onclick = () => {
  settings.mode = 'free';
  saveSettings();
  start(false, { lesson: true });
};

// ------------------------------------------------------------------ potty breaks
// Now and then the vehicle needs to go: a 💩 button pops up and a tag points to
// the nearest giant toilet (one by the helipad, one by the runway). It's optional:
// Settings → Potty breaks (Off / Sometimes / Often), "Not now" waves a prompt
// away, an ignored prompt leaves on its own, and games and the lesson are never
// interrupted. The toilets work any time: walk or land next to one to sit.
const POTTY_RATES = { off: null, some: { first: 300, every: 600 }, often: { first: 75, every: 210 } };
const POTTY_REACH = 45; // meters from the toilet
const POTTY_WAIT = 60; // an ignored prompt goes away after this many seconds
const pottyRate = () => (prefs.potty in POTTY_RATES ? POTTY_RATES[prefs.potty] : POTTY_RATES.some);
const potty = { timer: pottyRate()?.first ?? 0, need: false, sitting: 0, shown: 0 };
const pottyLabel = document.createElement('div');
pottyLabel.className = 'label pin potty';
pottyLabel.style.display = 'none';
$('labels').appendChild(pottyLabel);

function nearestToilet() {
  const p = flight.pos;
  return [...world.toilets].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
}
const toiletScale = (t) => t?.scale || 1;
/** How big a robot this player would be on the seat: a plane or copter turns into a 1x robot. */
const sitterSize = () => (isBot ? bot.walk?.size || 1 : 1);
function pottyReady() {
  const t = nearestToilet();
  return !!t && Math.hypot(t.x - flight.pos.x, t.z - flight.pos.z) < POTTY_REACH + 10 * Math.max(toiletScale(t), sitterSize()) && (isBot || flight.onGround) && !flight.crashed && !bot.walk?.driving;
}
/** A grown robot can't sit on a small toilet: it has to supersize the toilet first. */
const toiletTooSmall = () => toiletScale(nearestToilet()) < sitterSize();
/** Wave the prompt away until the next interval. */
function skipPotty() {
  potty.need = false;
  potty.timer = pottyRate()?.every ?? 0;
  potty.shown = 0;
  $('pottyBtn').hidden = $('pottySkip').hidden = true;
}
function updatePotty(dt) {
  if (potty.sitting > 0) {
    potty.sitting -= dt;
    if (potty.sitting <= 0) {
      // Done: stand up in front of the toilet.
      const f = flight.forward;
      const k = toiletScale(nearestToilet());
      flight.pos.x += f.x * 9 * k;
      flight.pos.z += f.z * 9 * k;
      flight.pos.y = world.heightAt(flight.pos.x, flight.pos.z);
      message('Ahh! All better ✨🚽', 2.5);
    }
    return;
  }
  const rate = pottyRate();
  const busy = !!play() || !!coach || !!autoLand;
  if (potty.need && (!rate || busy)) skipPotty(); // turned off, or a game started
  if (!potty.need && rate && !busy) {
    potty.timer -= dt;
    if (potty.timer <= 0) {
      potty.need = true;
      potty.shown = 0;
      sound.blip('potty');
      message('💩 Uh-oh… potty time!<small>Follow the 🚽 tag to the toilet, or tap ✕ for not now</small>', 3.5);
    }
  }
  const ready = pottyReady();
  if (potty.need) {
    potty.shown += dt;
    if (potty.shown > POTTY_WAIT && !ready) return skipPotty();
  }
  // With no prompt, a toilet you're standing next to still offers a seat.
  const show = potty.need || (ready && !busy);
  $('pottyBtn').hidden = !show;
  $('pottySkip').hidden = !potty.need;
  if (!show) return;
  $('pottyBtn').classList.toggle('ready', ready);
  $('pottyText').textContent = ready ? (toiletTooSmall() ? `🚽 Too small! Grow it to ${sitterSize()}×` : potty.need ? 'Sit on the toilet' : '🚽 Sit') : `Potty! 🚽 ${fmtDist(Math.hypot(nearestToilet().x - flight.pos.x, nearestToilet().z - flight.pos.z))}`;
}
function goPotty() {
  if (!running || potty.sitting > 0) return;
  if (!pottyReady()) {
    if (potty.need) message(`The 🚽 is next to the ${world.data.helipad ? 'helipad and the ' : ''}runway. Land or walk right up to it!`, 3);
    return;
  }
  if (toiletTooSmall()) {
    const grow = isPsg1() || padPlay ? '<kbd class="pad">▲</kbd>' : input.isTouch ? 'the supersizer' : '<kbd>.</kbd>';
    message(`🚽 This toilet is too small for a ${sitterSize()}× robot!<small>Face it and grow it with ${grow} until it's ${sitterSize()}×</small>`, 3.5);
    return;
  }
  // Only a robot can sit down: change shape if needed, then take a seat.
  if (!isBot) transform();
  finishMorph();
  const t = nearestToilet();
  flight.place(new THREE.Vector3(t.x, t.y + 3.4 * toiletScale(t), t.z), t.yaw, null);
  flight.onGround = true;
  camInit = false;
  potty.need = false;
  potty.timer = pottyRate()?.every ?? 0;
  potty.shown = 0;
  potty.sitting = 3.5;
  $('pottyBtn').hidden = $('pottySkip').hidden = true;
  logbook.potty = (logbook.potty || 0) + 1;
  saveLogbook();
  message('🚽 …', 2.5);
  setTimeout(() => sound.blip('flush'), 2300);
}
$('pottyBtn').onclick = goPotty;
$('pottySkip').onclick = skipPotty;
input.on('potty', goPotty);

// ------------------------------------------------------------------ airplane pose
// Tail-dragger: sits nose-up on the ground and lifts its tail as it speeds up.
// The tilt pivots around the main wheels' contact point so they stay on the ground.
let tilt = 0;
const tiltQ = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0);
function poseAirplane(dt) {
  if (isBot) {
    plane.group.position.copy(flight.pos);
    plane.group.quaternion.copy(flight.quat);
    plane.animate({ sitting: potty.sitting > 0, speed: flight.driving ? 0 : flight.speed, onGround: flight.onGround, vy: flight.vel.y, wading: flight.onWater, carrying: !!rampage.held }, dt);
    return;
  }
  if (isHeli) {
    plane.group.position.copy(flight.pos);
    plane.group.quaternion.copy(flight.quat);
    plane.animate?.(flight, dt); // (the shuttle hovering has no rotor to spin)
    return;
  }
  const want = flight.onGround && !flight.floats && !plane.level ? GROUND_TILT * THREE.MathUtils.clamp(1 - flight.speed / 24, 0, 1) : 0;
  tilt += (want - tilt) * (1 - Math.exp(-dt * 5));
  tiltQ.setFromAxisAngle(AXIS_X, tilt);
  const offset = MAIN_CONTACT.clone().sub(MAIN_CONTACT.clone().applyQuaternion(tiltQ)).applyQuaternion(flight.quat);
  plane.group.position.copy(flight.pos).add(offset);
  plane.group.quaternion.copy(flight.quat).multiply(tiltQ);
  if (plane.airliner) return plane.animate(flight, dt); // (its own flaps, rudder, gear and fans)

  const c = flight.ctrl;
  const [left, right] = plane.controls.ailerons;
  left.rotation.x = c.roll * 0.35;
  right.rotation.x = -c.roll * 0.35;
  plane.controls.elevator.rotation.x = -c.pitch * 0.4;
  plane.controls.rudder.rotation.y = c.yaw * 0.4;
}

// ------------------------------------------------------------------ respawn in place
// A short trail of recent positions; after a crash, "Respawn here" puts the
// vehicle back where it was a few seconds earlier, lifted clear of trouble.
let trail = [];
let trailTimer = 0;
function recordTrail(dt) {
  trailTimer -= dt;
  if (trailTimer > 0 || flight.crashed || autoLand) return;
  trailTimer = 0.5;
  trail.push({ pos: flight.pos.clone(), heading: flight.heading });
  if (trail.length > 12) trail.shift();
}

function respawnHere() {
  if (!running || !flight.crashed || isBot) return;
  // About 3 seconds before the crash (or the oldest point we have).
  const snap = trail[Math.max(0, trail.length - 7)] || { pos: flight.pos.clone(), heading: flight.heading };
  const { floats, turbo } = flight;
  clearDebris();
  airborneRestart();
  flight.floats = floats;
  flight.turbo = turbo || 1;
  flight.turboNow = flight.turbo;
  // Safe height: well above the ground and clear of buildings and trees.
  const pos = snap.pos.clone();
  pos.y = Math.max(pos.y, world.heightAt(pos.x, pos.z) + plane.gearHeight + (isHeli ? 25 : 60));
  for (let i = 0; i < 40 && world.hitsObstacle(pos, 8); i++) pos.y += 10;
  flight.pos.copy(pos);
  const yaw = -THREE.MathUtils.degToRad(snap.heading);
  if (isHeli) {
    flight.yaw = yaw;
    flight._updateQuat();
  } else {
    flight.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  }
  trail = [{ pos: pos.clone(), heading: snap.heading }];
  input.syncThrottle(flight.throttle);
  wasOnGround.v = false;
  camInit = false;
  $('crashBox').hidden = true;
  message('Back in the air!', 1.5);
}

// ------------------------------------------------------------------ auto-land
// Within 500 ft of a landmark or map pin, an "Auto-land" button appears. It flies
// the vehicle down to a clear spot in front of the landmark and parks it facing it.
const AUTO_LAND_RANGE = 152; // meters (500 ft)
let autoLand = null; // active landing: { from, ctrl, to, yaw, t, dur, name }
let autoLandTarget = null; // landmark offered by the button

function nearestLandmark() {
  const p = flight.pos;
  let best = null;
  let bestD = AUTO_LAND_RANGE;
  for (const l of [...world.landmarks, ...world.locators]) {
    const d = Math.hypot(l.x - p.x, l.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

/** A clear, fairly flat spot near the landmark, on the side we're coming from. */
function findLandingSpot(l) {
  const p = flight.pos;
  const toUs = Math.atan2(p.z - l.z, p.x - l.x);
  const clear = (x, z) => {
    const y = world.heightAt(x, z);
    if (world.isWater(x, z) && !flight.floats) return null;
    for (const [dx, dz] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]]) {
      if (Math.abs(world.heightAt(x + dx, z + dz) - y) > 2.5) return null; // too steep
      if (world.hitsObstacle({ x: x + dx, y: y + 3, z: z + dz }, 5)) return null;
    }
    return y;
  };
  for (const r of [35, 50, 65, 80, 100, 125, 150]) {
    for (let i = 0; i < 16; i++) {
      // Try straight in front first, then alternate left/right around the landmark.
      const a = toUs + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
      const x = l.x + Math.cos(a) * r;
      const z = l.z + Math.sin(a) * r;
      const y = clear(x, z);
      if (y !== null) return { x, y, z };
    }
  }
  return null;
}

function startAutoLand() {
  if (isBot) return;
  const l = autoLandTarget;
  if (!l || autoLand || flight.crashed || flight.onGround) return;
  const spot = findLandingSpot(l);
  if (!spot) {
    message(`No clear spot to land near ${l.name}`, 2.5);
    return;
  }
  const from = flight.pos.clone();
  const to = new THREE.Vector3(spot.x, spot.y + plane.gearHeight, spot.z);
  const dist = from.distanceTo(to);
  // Keep the current direction of travel at first, then curve in to the spot.
  const ctrl = from.clone().addScaledVector(flight.forward.clone().setY(0).normalize(), Math.min(dist * 0.5, 150));
  autoLand = {
    from, ctrl, to, name: l.name, t: 0,
    dur: THREE.MathUtils.clamp(dist / 22, 5, 10),
    yaw: Math.atan2(-(l.x - spot.x), -(l.z - spot.z)), // face the landmark
  };
  $('autoLandBtn').hidden = true;
  message(`🛬 Auto-landing at ${l.name}…`, 2);
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
function updateAutoLand(dt) {
  const a = autoLand;
  a.t = Math.min(1, a.t + dt / a.dur);
  const t = a.t;
  const s = t * t * (3 - 2 * t); // ease in and out
  // Horizontal: curve from the current heading into the spot.
  const x = (1 - s) ** 2 * a.from.x + 2 * (1 - s) * s * a.ctrl.x + s * s * a.to.x;
  const z = (1 - s) ** 2 * a.from.z + 2 * (1 - s) * s * a.ctrl.z + s * s * a.to.z;
  // Height: glide down, staying above the ground until the very end.
  const descent = a.from.y + (a.to.y - a.from.y) * (1 - Math.cos(Math.min(1, t * 1.15) * Math.PI)) / 2;
  const floor = world.heightAt(x, z) + plane.gearHeight + 35 * (1 - t) ** 2;
  const y = t >= 1 ? a.to.y : Math.max(descent, floor);
  const prev = flight.pos.clone();
  flight.pos.set(x, y, z);
  // Face the direction of travel, turning to face the landmark at the end.
  const move = flight.pos.clone().sub(prev);
  const travelYaw = move.lengthSq() > 1e-4 ? Math.atan2(-move.x, -move.z) : a.yaw;
  let dy = a.yaw - travelYaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  const yaw = travelYaw + dy * THREE.MathUtils.smoothstep(t, 0.7, 1);
  const pitch = t < 1 ? THREE.MathUtils.clamp(Math.atan2(move.y, Math.hypot(move.x, move.z) || 1), -0.25, 0.2) * (1 - t) : 0;
  flight.speed = move.length() / Math.max(dt, 1e-3);
  flight.verticalSpeed = move.y / Math.max(dt, 1e-3);
  if (isHeli) {
    flight.yaw = yaw;
    flight.tilt.pitch = -0.1 * (1 - t);
    flight.tilt.roll = 0;
    flight._updateQuat();
  } else {
    flight.quat.setFromEuler(_e.set(pitch, yaw, 0));
  }
  if (t >= 1) {
    // Parked: stopped on the ground, ready to take off again.
    flight.onGround = true;
    flight.speed = 0;
    flight.verticalSpeed = 0;
    flight.throttle = 0;
    flight.vel.set(0, 0, 0);
    flight.ctrl = { pitch: 0, roll: 0, yaw: 0 };
    input.syncThrottle(0);
    wasOnGround.v = true;
    message(`Landed at ${a.name} 📍`, 3);
    autoLand = null;
  }
}

// Nothing that stops the robot should be invisible: after half a second against
// something unbreakable, its collision shape flashes (and ?debug logs it).
// Also: say so at the edge of the map, and explain Google 3D's see-through city.
let edgeCool = 0;
let flashed = null;
let ghostNoted = false;
function updateBlockers(dt) {
  colView.update(dt, flight.pos);
  if (!isBot) return;
  if (flight.blockedT > 0.5 && flight.blocker !== flashed && !flight.blocker?.quiet) { // (the airport's walls don't flash)
    flashed = flight.blocker;
    colView.flash(flashed);
    if (DEBUG) console.log('robot blocked by', flashed.t, { id: flashed.id, x: Math.round(flashed.x ?? flashed.minx), z: Math.round(flashed.z ?? flashed.minz), bottom: flashed.bottom, top: Math.round(flashed.top), breakable: world.breakable(flashed) });
  }
  if (!flight.blocker) flashed = null;
  edgeCool -= dt;
  if (flight.atEdge && edgeCool <= 0) {
    message('🚧 Edge of the map<small>Turn around: there\'s nothing more out here</small>', 2.5);
    edgeCool = 6;
  }
  if (google && !ghostNoted) {
    ghostNoted = true;
    message('🤖 In Google 3D the robot walks through buildings<small>Pick the Lego or Realistic look to smash them</small>', 4);
  }
}
input.on('colliders', () => {
  colView.on = !colView.on;
  message(colView.on ? 'Collision view on: yellow breakable, red solid, green trees' : 'Collision view off', 2);
});

// The DRIVE prompt: a supersized car (or bus, cart, truck) within reach.
let driveTargetNow = null;
/** Plan 10: what the action button does at the airport right now ({ verb, act }), or null. */
let airportPrompt = null;
function updateAirportPrompt(dt) {
  airportPrompt = null;
  const ap = world.airport;
  if (!ap?.rooms || !isBot || !running || flight.crashed || rampage.driving) {
    if (bot?.walk) bot.walk.indoors = false;
    return;
  }
  const mini = bot.walk.size === 0.125;
  if (trainOn) {
    airportPrompt = train.atStop ? { verb: '🚪 GET OFF', act: leaveTrain } : null;
    return;
  }
  bot.walk.indoors = ap.inside(flight.pos);
  if (trip) airportPrompt = trip.update(dt, flight.pos, mini);
  // At a train station's entrance (DIA): ride the train.
  const st = !airportPrompt && train?.entranceNear(flight.pos.x, flight.pos.z, 6 + 4 * bot.walk.size);
  if (st) airportPrompt = { verb: '🚆 TRAIN', act: () => boardTrain(st) };
  // A bigger robot by a terminal door: shrink straight to Mini.
  if (!airportPrompt && !mini && ap.doors?.some((d) => { const p = d; return Math.hypot(p.x - flight.pos.x, p.z - flight.pos.z) < 15 + 6 * bot.walk.size; })) {
    airportPrompt = { verb: '🧍 GO MINI', act: goMini };
  }
}
function goMini() {
  const w = bot.walk;
  rampage.release(w);
  w.setSize(0.125);
  rampage.power = 0.125;
  sound.blip('shrink');
  rampage.burst(w.pos.x, w.pos.y + 1, w.pos.z, 3, 0xc06bff, 12);
  message('🧍 Mini size!<small>Walk in through the Departures door</small>', 3);
  updateBotHud();
}
function updateDriveButton() {
  if (running && !isBot && !flight.crashed && airOps?.stage === 'gate') {
    if (driveTargetNow !== 'push') {
      driveTargetNow = 'push';
      $('driveVerb').textContent = '🚜 PUSHBACK';
      $('driveName').textContent = '';
    }
    $('driveBtn').hidden = false;
    return;
  }
  if (driveTargetNow === 'push') driveTargetNow = null;
  const ok = isBot && running && !flight.crashed && potty.sitting <= 0;
  if (ok && airportPrompt) {
    if (driveTargetNow !== airportPrompt.verb) {
      sound.blip('ring');
      driveTargetNow = airportPrompt.verb;
      $('driveVerb').textContent = airportPrompt.verb;
      $('driveName').textContent = '';
    }
    $('driveBtn').hidden = false;
    return;
  }
  if (typeof driveTargetNow === 'string') driveTargetNow = null;
  let it = ok ? rampage.driveTarget(flight) : null;
  // Your own plane or copter, parked where you left it: closer than anything else wins.
  if (ok && leftBehind && !rampage.driving && !rampage.held) {
    const d = Math.hypot(leftBehind.x - flight.pos.x, leftBehind.z - flight.pos.z) - 8;
    const dIt = it ? Math.hypot(it.x - flight.pos.x, it.z - flight.pos.z) - props.radius(it) : Infinity;
    if (d < 12 * Math.max(1, bot.walk.size) && d < dIt) it = leftBehind;
  }
  if (it !== driveTargetNow) {
    if (it && !driveTargetNow) sound.blip('ring');
    driveTargetNow = it;
    if (it === leftBehind) {
      $('driveName').textContent = `your ${VEHICLE_SHORT[leftBehind.vehicle]}`;
      $('driveVerb').textContent = leftBehind.vehicle === 'heli' ? '🚁 FLY' : leftBehind.vehicle === 'jet' ? '🛫 FLY' : BAT_FAMILY.has(leftBehind.vehicle) ? (leftBehind.vehicle === 'bibi' ? '🏍️ RIDE' : '🚗 DRIVE') : leftBehind.vehicle === 'balloon' ? '🎈 FLY' : '✈️ FLY';
    } else if (it) {
      const info = props.info(it.kind);
      $('driveName').textContent = `${info.proper ? '' : 'the '}${info.name}`;
      $('driveVerb').textContent = info.lift ? '🚁 FLY' : info.fly ? '✈️ FLY' : info.water ? '⛵ SAIL' : '🚗 DRIVE';
    }
  }
  $('driveBtn').hidden = !it;
}
/** Get in the car, bus, boat or parked plane next to the robot. */
function enterVehicle() {
  if (running && !isBot && airOps?.stage === 'gate') return startPushback();
  if (airportPrompt && isBot && running) {
    const p = airportPrompt;
    airportPrompt = null;
    driveTargetNow = null;
    if (p.act === goMini || p.act === leaveTrain || p.verb === '🚆 TRAIN') p.act();
    else trip?.action();
    return true;
  }
  const it = driveTargetNow;
  if (!it || rampage.driving || !isBot || !running) return false;
  if (it === leftBehind) return getBackIn();
  if (props.info(it.kind).fly) enterParkedAircraft(it);
  else rampage.enterCar(flight, it);
  updateBotHud();
  return true;
}
$('driveBtn').onclick = enterVehicle;

// ------------------------------------------------------------------ emergency vehicles
// A police car, ambulance or fire truck: flashing lights (on unless switched off,
// by day too) and a siren, each switched with a button, a key (O, U) or the D-pad.
// The ice cream truck works the same way: its roof bulbs (off until switched on)
// and its music in place of a siren. (`item.siren` is the music for the truck.)
/** The emergency vehicle (or ice cream truck) being driven, or null. */
const emVehicle = () => {
  const k = isBot && running && rampage?.driving && props.kinds[rampage.driving.item.kind];
  return k && (k.emergency || k.chime) ? rampage.driving : null;
};
const emLit = (dr) => lightsOn(dr.item, props.kinds[dr.item.kind]);
const emState = () => {
  const dr = emVehicle();
  return dr ? (emLit(dr) ? 1 : 0) | (dr.item.siren ? 2 : 0) | (isTruck(dr) ? songOf(dr.item) << 2 : 0) : 0; // (bits 2-3: the truck's song)
};
const isTruck = (dr) => !!props.kinds[dr.item.kind]?.chime;
/** The song a truck plays: its own pick, or your last pick. */
const songOf = (item) => item.song ?? settings.song ?? 0;
function toggleEmLights() {
  const dr = emVehicle();
  if (!dr) return;
  dr.item.lights = !emLit(dr);
  if (dr.em) dr.em.userData.on = dr.item.lights;
  sound.blip('ring', 0.5);
  message(dr.item.lights ? (isTruck(dr) ? '💡 Lights on' : '🚨 Lights on') : 'Lights off', 1.2);
  updateEmButtons();
}
function toggleSiren() {
  const dr = emVehicle();
  if (!dr) return;
  dr.item.siren = !dr.item.siren;
  message(isTruck(dr) ? (dr.item.siren ? '🎵 Ice cream music on' : 'Music off') : dr.item.siren ? '📢 Siren on' : 'Siren off', 1.2);
  updateEmButtons();
}
/** The truck's next song (1 -> 2 -> 3 -> 1); switches the music on. Remembered as your favourite. */
function nextSong() {
  const dr = emVehicle();
  if (!dr || !isTruck(dr)) return;
  dr.item.song = dr.item.siren ? (songOf(dr.item) + 1) % SONGS.length : songOf(dr.item);
  dr.item.siren = true;
  settings.song = dr.item.song;
  saveSettings();
  message(`🎵 Song ${dr.item.song + 1} of ${SONGS.length}: ${SONGS[dr.item.song].name}`, 2);
  updateEmButtons();
}
/** D-pad right in the truck (no spare direction on a controller): off -> song 1 -> 2 -> 3 -> off. */
function padSong() {
  const dr = emVehicle();
  if (!isTruck(dr)) return toggleSiren();
  if (!dr.item.siren) {
    dr.item.song = 0;
    return nextSong();
  }
  if (songOf(dr.item) < SONGS.length - 1) return nextSong();
  toggleSiren();
}
function updateEmButtons() {
  const dr = emVehicle();
  $('emBtns').hidden = !dr;
  if (!dr) return;
  const truck = isTruck(dr);
  $('emLightsBtn').classList.toggle('on', emLit(dr));
  $('emSirenBtn').classList.toggle('on', !!dr.item.siren);
  const pad = isPsg1() || padPlay;
  $('emLightsBtn').firstChild.textContent = truck ? '💡 Lights' : '🚨 Lights';
  $('emSirenBtn').firstChild.textContent = truck ? '🎵 Music' : '📢 Siren';
  $('emLightsBtn').querySelector('kbd').textContent = pad ? '◀' : 'O';
  $('emSirenBtn').querySelector('kbd').textContent = pad ? '▶' : 'U';
  $('emSongBtn').hidden = !truck || pad; // (a controller steps through the songs with D-pad right)
}
$('emLightsBtn').onclick = toggleEmLights;
$('emSirenBtn').onclick = toggleSiren;
input.on('elights', toggleEmLights);
input.on('siren', toggleSiren);
$('emSongBtn').onclick = nextSong;
input.on('song', nextSong);
/** Each frame: my siren, or else the loudest friend's siren nearby (fading with distance). */
function updateSiren() {
  const dr = emVehicle();
  sound.lite = prefs.low || isPsg1(); // simpler music-box notes
  if (dr?.item.siren) return sound.siren(dr.item.kind, 1, songOf(dr.item));
  let best = null;
  let vol = 0;
  let song = 0;
  if (running && mp.room) {
    for (const p of mp.players.values()) {
      if (!(p.ride?.em & 2) || p.city !== settings.city || !p.pos) continue;
      const v = 1 / (1 + p.pos.distanceTo(flight.pos) / 120);
      if (v > vol && v > 0.08) {
        vol = v;
        best = p.ride.kind;
        song = (p.ride.em >> 2) & 3; // the song their truck plays
      }
    }
  }
  sound.siren(best, vol, song);
}
input.on('drive', enterVehicle);
let takenPlane = null; // a parked plane this player flew off in (put back on restart)

// ------------------------------------------------------------------ leaving a vehicle behind
// When the robot gets into another vehicle, the one you came in stays where you
// left it: your own plane or copter is parked there (walk back and FLY it), and a
// parked plane you'd been flying becomes a parked plane again. Changing back
// anywhere (F) gives you your own vehicle and the parked copy goes away.
/**
 * Leave the vehicle you came in next to (x, z), clear of something `clear` metres
 * across (the car or plane you're getting into), on the robot's side of it.
 */
function parkOwnVehicle(x, z, clear, at = null) {
  if (!isBot || !vehicle) return;
  if (at) {
    // Somewhere given (the airport's car park): exactly there.
    x = at.x;
    z = at.z;
    clear = -10;
  }
  let dx = at ? 0 : flight.pos.x - x;
  let dz = at ? 0 : flight.pos.z - z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5) {
    dx = flight.right.x;
    dz = flight.right.z;
  } else {
    dx /= d;
    dz /= d;
  }
  const px = x + dx * (clear + 10);
  const pz = z + dz * (clear + 10);
  const yaw = at?.yaw ?? flight.yaw;
  if (takenPlane) {
    // The parked plane you'd been flying: parked again, for anyone to take.
    const it = takenPlane.it;
    props.drop(it, px, pz, yaw);
    mpShareProp('prop', it);
    if (settings.vehicle !== takenPlane.prevVehicle) {
      settings.vehicle = takenPlane.prevVehicle;
      saveSettings();
    }
    takenPlane = null;
    ownStale = true;
    return;
  }
  if (leftBehind) return; // your own is already parked somewhere
  const kind = ownKind(settings.vehicle);
  const model = createOwnModel(kind);
  addNavLights(model, kind);
  model.setFlight?.(0); // a Batmobile waits as the car (and its aircraft lights off)
  applyPaint(model);
  const y = world.heightAt(px, pz) + model.gearHeight;
  model.group.position.set(px, y, pz);
  model.group.quaternion.setFromAxisAngle(Y_AXIS, yaw);
  if (kind === 'plane' && !model.level) model.group.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), GROUND_TILT));
  scene.add(model.group);
  leftBehind = { vehicle: kind, x: px, z: pz, yaw, model };
}
function clearLeftBehind() {
  if (!leftBehind) return;
  disposeObjects([leftBehind.model.group]);
  if (driveTargetNow === leftBehind) driveTargetNow = null;
  leftBehind = null;
}
/** Your own vehicle again, in place of the parked plane you had been flying (you're the robot now). */
function rebuildOwnVehicle() {
  ownStale = false;
  disposeObjects([vehicle.model.group]);
  isHeli = liftKind(settings.vehicle);
  const model = createOwnModel(ownKind(settings.vehicle));
  model.group.visible = false;
  scene.add(model.group);
  addNavLights(model, ownKind(settings.vehicle));
  applyPaint(model);
  vehicle = { model, flight: newFlight(model, ownKind(settings.vehicle)) };
  input.heliMode = isHeli;
  document.body.classList.toggle('heli', isHeli);
  $('throttleLabel').textContent = isHeli ? 'SPEED' : 'THROTTLE';
}
/** Walked back to your parked plane or copter: get in (change back right there, facing its way). */
function getBackIn() {
  const lb = leftBehind;
  rampage.release(flight);
  flight.place(new THREE.Vector3(lb.x, world.heightAt(lb.x, lb.z), lb.z), lb.yaw, null);
  flight.onGround = true;
  transform(); // (clears the parked copy)
  finishMorph();
  message(`${lb.vehicle === 'heli' ? '🚁' : VEHICLE_ICON[lb.vehicle]} Back in your ${VEHICLE_SHORT[lb.vehicle]}!`, 2.5);
  return true;
}
/**
 * Climb into a parked plane or helicopter: it becomes your aircraft, in its colour,
 * where it was parked (a helicopter flies with the copter's controls).
 */
function enterParkedAircraft(it, gate = null) {
  const info = props.info(it.kind);
  if (info.airliner) return enterAirliner(it, gate);
  const lift = !!info.lift;
  const at = { x: it.x, z: it.z, yaw: it.yaw };
  rampage.release(flight);
  parkOwnVehicle(it.x, it.z, props.radius(it)); // the plane (or copter) you came in waits here
  it.held = true;
  props._write(it);
  mpShareProp('pick', it);
  takenPlane = { it, kind: it.kind, x: at.x, z: at.z, yaw: at.yaw, prevVehicle: takenPlane?.prevVehicle ?? settings.vehicle };
  const want = lift ? 'heli' : 'plane';
  if (isHeli !== lift || ownStale || settings.vehicle !== want || plane.parked) {
    ownStale = false;
    settings.vehicle = want;
    saveSettings();
    buildVehicle();
  } else leaveBot();
  dressAsParked(plane, it);
  flight.reset();
  if (lift) {
    // (HeliFlight.reset() jumps to the hospital's pad: put it back where the helicopter stood.)
    flight.pos.set(at.x, world.heightAt(at.x, at.z) + plane.gearHeight, at.z);
    flight.yaw = at.yaw;
    flight._updateQuat();
    tilt = 0;
  } else {
    flight.pos.set(at.x, world.heightAt(at.x, at.z) + plane.gearHeight, at.z);
    flight.quat.setFromAxisAngle(Y_AXIS, at.yaw);
    tilt = GROUND_TILT;
  }
  input.syncThrottle(flight.throttle);
  input.resetLift();
  camInit = false;
  plane.group.visible = true;
  setBotUi();
  sound.blip('transform');
  message(lift ? `🚁 You took the ${info.name}!<small>${input.isTouch ? 'Push LIFT up' : isPsg1() || padPlay ? 'Right stick up' : 'Hold W (or the LIFT slider)'} to take off</small>`
    : '✈️ You took the parked plane!<small>Full throttle to take off</small>', 3);
}
/**
 * Fly the aircraft you found as it is: its own shape, colour and size (the flying
 * itself uses the plane's or the copter's flight model). Stays that way through robot
 * changes until a restart gives you your own vehicle back.
 */
function dressAsParked(model, it) {
  const lift = !!props.info(it.kind)?.lift;
  for (const c of model.group.children) if (c !== model.floats) c.visible = false;
  const mesh = props.aircraftBodyMesh(it.kind, it.tint);
  const sc = it.scale || 1;
  const prop = new THREE.Group();
  let disc;
  if (lift) {
    // A main rotor (two long blades and a blur disc) on the mast, and a tail rotor.
    prop.position.set(0, 3.55, 0.3);
    const bladeMat = new THREE.MeshLambertMaterial({ color: 0x2b2f33 });
    for (const a of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(10, 0.08, 0.35), bladeMat);
      blade.rotation.y = a;
      prop.add(blade);
    }
    disc = new THREE.Mesh(new THREE.CircleGeometry(5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    prop.add(disc);
    model.animate = (fl, dt) => {
      prop.rotation.y += (18 + fl.throttle * 20) * dt;
      disc.material.opacity = fl.onGround ? 0.04 : 0.1;
    };
  } else {
    // Its own propeller, separate so it spins (two blades, a blur disc when fast).
    prop.position.set(0, 1.9, -3.42);
    const bladeMat = new THREE.MeshLambertMaterial({ color: 0x2b2f33 });
    for (const a of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 0.08), bladeMat);
      blade.rotation.z = a;
      blade.rotation.y = 0.25;
      prop.add(blade);
    }
    disc = new THREE.Mesh(new THREE.CircleGeometry(1.35, 32), new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    prop.add(disc);
  }
  mesh.add(prop);
  model.propBlur?.removeFromParent(); // the bush plane's cockpit blur, if it had one
  model.propBlur = null;
  model.propeller = prop;
  model.propDisc = disc;
  mesh.scale.setScalar(sc);
  mesh.position.y = -model.gearHeight; // its wheels (or skids) on the ground
  model.group.add(mesh);
  model.parked = { mesh, kind: it.kind, tint: it.tint, scale: sc };
  model.cockpitHidden = [];
  // First person: in its own cabin.
  model.cockpitEye = lift ? new THREE.Vector3(0, 2.4 * sc - model.gearHeight, -1.3 * sc) : new THREE.Vector3(0, 2.8 * sc - model.gearHeight, -2.15 * sc);
  model.updateBoosters = () => {}; // (the bush plane's turbo flames would float in the wrong place)
  model.wheels = []; // its own wheels are part of its model
  addNavLights(model, lift ? parkedHeliSpec(sc, model.gearHeight) : parkedPlaneSpec(sc, model.gearHeight)); // lights on its own body
}
/** Give a model's accent parts a colour (a parked plane you took keeps its paint). */
function paintModel(model, hex) {
  const from = new THREE.Color(ACCENT.plane);
  model.group.traverse((o) => {
    for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) {
      if (m.color && Math.abs(m.color.r - from.r) + Math.abs(m.color.g - from.g) + Math.abs(m.color.b - from.b) < 0.02) m.color.setHex(hex);
    }
  });
}

function updateAutoLandButton() {
  const l = !isBot && !autoLand && !flight.crashed && !flight.onGround ? nearestLandmark() : null;
  if (l !== autoLandTarget) {
    autoLandTarget = l;
    if (l) $('autoLandName').textContent = l.name;
  }
  $('autoLandBtn').hidden = !l;
}

// ------------------------------------------------------------------ Google 3D ground
// The start position comes from the elevation grid, which can be a few meters
// off from Google's real 3D ground (and the tiles load after the start). While
// the vehicle is parked or rolling (not climbing), keep it on the real surface.
function snapToGoogleGround() {
  if (!google || isBot || flight.crashed || !flight.onGround || flight.verticalSpeed > 0.05) return;
  const g = google.heightAt(flight.pos.x, flight.pos.z);
  if (g !== null) flight.pos.y = g + plane.gearHeight;
}

// ------------------------------------------------------------------ giant squid (plan 07)
// Squids hide in each city's deep water (squid.js, squidplay.js). This part
// tells them who the player is and what happens when one wins or lets go.
// ------------------------------------------------------------------ the airliner (plan 10 part D)
// Board at the gate (the trip's last step, or FLY on the apron): the jet becomes your
// vehicle. Pushback (scripted), taxi with green arrows to the hold-short bar, the
// tower's clearance, line up, take off. Then it's free flight.
let airOps = null; // { stage: 'gate' | 'push' | 'taxi' | 'hold' | 'lineup' | 'roll', gate, t, ... }
let taxiArrows = null;
let pushTug = null;
function enterAirliner(it, gate) {
  const ap = world.airport;
  const at = { x: it.x, z: it.z, yaw: it.yaw };
  rampage.release(flight);
  // Your own vehicle waits outside the terminal (or beside the jet, away from an airport).
  parkOwnVehicle(it.x, it.z, props.radius(it), ap?.tf ? ap.parkSpot() : null);
  it.held = true;
  props._write(it);
  mpShareProp('pick', it);
  takenPlane = { it, kind: it.kind, x: at.x, z: at.z, yaw: at.yaw, prevVehicle: settings.vehicle, gate };
  if (isBot) bot.walk.setSize(1); // (the Mini robot that walked on board: a normal one next time)
  settings.vehicle = 'airliner'; // (not saved: a restart gives your own back)
  airlinerTail = JET_TAILS[it.kind] ?? AIRLINER_TAIL; // (in its airline's colours)
  buildVehicle();
  airlinerTail = AIRLINER_TAIL;
  flight.reset();
  flight.pos.set(at.x, world.heightAt(at.x, at.z) + plane.gearHeight, at.z);
  flight.quat.setFromAxisAngle(Y_AXIS, at.yaw);
  tilt = 0;
  input.syncThrottle(0);
  camInit = false;
  plane.group.visible = true;
  setBotUi();
  sound.blip('transform');
  // At a stand: pushback first. Anywhere else: drive off.
  const st = gate?.st || ap?.stands.find((q) => Math.hypot(q.x - at.x, q.z - at.z) < 6);
  if (st) {
    airOps = { stage: 'gate', gate: gate || ap.gates?.find((g) => g.st === st) || { st }, st, t: 0 };
    message(`👨‍✈️ Captain, the plane is yours!<small>Press ${isPsg1() || padPlay ? '' : input.isTouch ? '' : 'V or '}🚜 PUSHBACK to leave the gate</small>`, 4);
  } else {
    airOps = { stage: 'taxi', gate: null, t: 0, route: ap ? ap.taxiRoute(at.x, at.z) : null };
    message('👨‍✈️ Captain, the plane is yours!<small>Taxi to the runway</small>', 3);
  }
  updateAirHud();
}
/**
 * The pushback's curve from a stand: straight back from the wall, then the tail swings
 * so the nose points along the way to the runway. Four world points (a Bézier curve).
 */
function pushbackCurve(st) {
  const ap = world.airport;
  const fx = -Math.sin(st.yaw);
  const fz = -Math.cos(st.yaw);
  const tx = -fz;
  const tz = fx;
  // Try the tail swinging either way along the wall; keep the one that leaves the nose
  // pointing along the way to the runway.
  let best = null;
  for (const e of [-1, 1]) {
    const P = [[st.x, st.z], [st.x - fx * 25, st.z - fz * 25], [st.x - fx * 40 + tx * e * 6, st.z - fz * 40 + tz * e * 6], [st.x - fx * 43 + tx * e * 22, st.z - fz * 43 + tz * e * 22]];
    const nx = -tx * e; // the nose ends up facing away from the swing
    const nz = -tz * e;
    const yaw = Math.atan2(-nx, -nz);
    const route = ap.taxiRoute(P[3][0], P[3][1], yaw);
    const far = route.find((p) => Math.hypot(p[0] - P[3][0], p[1] - P[3][1]) > 40) || route[route.length - 1];
    const L = Math.hypot(far[0] - P[3][0], far[1] - P[3][1]) || 1;
    const score = ((far[0] - P[3][0]) * nx + (far[1] - P[3][1]) * nz) / L;
    if (!best || score > best.score) best = { score, P };
  }
  return best.P;
}
function startPushback() {
  const ap = world.airport;
  airOps.stage = 'push';
  airOps.t = 0;
  airOps.curve = pushbackCurve(airOps.st);
  const br = ap.bridges?.find((b) => b.st === airOps.st);
  if (br) br.want = 0; // the jet bridge pulls back
  pushTug?.removeFromParent();
  pushTug = props.mesh('pushback');
  scene.add(pushTug);
  sound.blip('ring');
  message('🚜 Pushback!<small>The tug pushes you back from the gate</small>', 3);
  updateAirHud();
}
const PUSH_SECS = 9;
function updatePushback(dt) {
  const ap = world.airport;
  airOps.t += dt;
  const P = airOps.curve;
  const k = THREE.MathUtils.clamp((airOps.t - 1.2) / (PUSH_SECS - 1.2), 0, 1);
  const e = k * k * (3 - 2 * k);
  const bez = (t, i) => (1 - t) ** 3 * P[0][i] + 3 * (1 - t) ** 2 * t * P[1][i] + 3 * (1 - t) * t * t * P[2][i] + t ** 3 * P[3][i];
  const der = (t, i) => 3 * (1 - t) ** 2 * (P[1][i] - P[0][i]) + 6 * (1 - t) * t * (P[2][i] - P[1][i]) + 3 * t * t * (P[3][i] - P[2][i]);
  const x = bez(e, 0);
  const z = bez(e, 1);
  const te = Math.max(e, 0.02);
  const yaw = Math.atan2(der(te, 0), der(te, 1)); // facing against the way it's pushed
  flight.pos.set(x, world.heightAt(x, z) + plane.gearHeight, z);
  flight.quat.setFromAxisAngle(Y_AXIS, yaw);
  flight.speed = 0;
  flight.onGround = true;
  flight.throttle = 0;
  if (pushTug) {
    const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const tx = x + f.x * 21;
    const tz = z + f.z * 21;
    pushTug.position.set(tx, world.heightAt(tx, tz), tz);
    pushTug.rotation.y = yaw + Math.PI;
  }
  if (k >= 1) {
    airOps.stage = 'taxi';
    airOps.route = ap.taxiRoute(x, z, yaw);
    airOps.t = 0;
    pushTug?.removeFromParent();
    pushTug = null;
    const br = ap.bridges?.find((b) => b.st === airOps.st);
    if (br) br.want = 1;
    sound.blip('ring');
    message('🟢 Taxi to the runway<small>Follow the green arrows · throttle a little, steer, brake to stop</small>', 4);
    updateAirHud();
  }
}
let slowMsgAt = 0;
function updateAirOps(dt) {
  const ap = world.airport;
  if (!ap || !airOps) return;
  const rw = world.runway;
  airOps.t += dt;
  const kt = flight.speed * 1.944;
  if (airOps.stage === 'taxi' || airOps.stage === 'hold') {
    drawTaxiArrows();
    // Over 40 kt on a taxiway: ease the speed down.
    if (flight.onGround && kt > 40 && !world.isOnRunway(flight.pos.x, flight.pos.z)) {
      flight.speed -= (flight.speed - 20.6) * Math.min(1, dt * 2);
      if (performance.now() - slowMsgAt > 5000) {
        slowMsgAt = performance.now();
        message('🐢 Taxi slowly<small>Under 40 knots on the taxiway</small>', 2);
      }
    }
    if (flight.onGrass && performance.now() - slowMsgAt > 5000) {
      slowMsgAt = performance.now();
      message('🛑 Stay on the taxiway!<small>The jet is too heavy for the grass</small>', 2);
    }
    const end = airOps.route?.[airOps.route.length - 1];
    if (end) {
      const d = Math.hypot(flight.pos.x - end[0], flight.pos.z - end[1]);
      const ox = flight.pos.x - rw.x;
      const oz = flight.pos.z - rw.z;
      const past = Math.abs(-ox * rw.fz + oz * rw.fx) < rw.width / 2 + 16 && d < 120; // the nose over the bar, onto the runway
      if (airOps.stage === 'taxi' && (d < 14 || past)) {
        airOps.stage = 'hold';
        airOps.hold = 0;
        message('🛑 Hold short<small>Stop at the runway and wait for the tower</small>', 2.5);
        updateAirHud();
      }
      if (airOps.stage === 'hold') {
        const busy = runwayBusy();
        if (flight.speed < 3 || past) airOps.hold += dt;
        if (busy && airOps.hold > 1) {
          if (!airOps.waitSaid) message('🗼 Tower: hold short, traffic on the runway', 2.5);
          airOps.waitSaid = true;
          airOps.hold = 1;
        } else if (airOps.hold > 1.5) {
          airOps.stage = 'lineup';
          clearTaxiArrows();
          sound.blip('star');
          message(`🗼 Tower: Lego Sky 21, runway ${rw.names?.[0] ?? ''}, cleared for takeoff 🟢<small>Turn onto the runway</small>`, 4);
          updateAirHud();
        }
      }
    }
  } else if (airOps.stage === 'lineup') {
    const hd = ((flight.heading - rw.heading + 540) % 360) - 180;
    if (world.isOnRunway(flight.pos.x, flight.pos.z) && Math.abs(hd) < 12) {
      airOps.stage = 'roll';
      airOps.dev = 0;
      message('🔥 Full throttle!<small>Pull up at 115 knots</small>', 3);
      updateAirHud();
    }
  } else if (airOps.stage === 'roll') {
    if (flight.onGround) {
      const ox = flight.pos.x - rw.x;
      const oz = flight.pos.z - rw.z;
      airOps.dev = Math.max(airOps.dev, Math.abs(-ox * rw.fz + oz * rw.fx));
    }
    const agl = flight.pos.y - plane.gearHeight - world.heightAt(flight.pos.x, flight.pos.z);
    if (!flight.onGround && agl > 30) {
      const stars = airOps.dev < 4 ? 3 : airOps.dev < 10 ? 2 : 1;
      logbook.airlinerTakeoffs = (logbook.airlinerTakeoffs || 0) + 1;
      saveLogbook();
      const first = logbook.airlinerTakeoffs === 1;
      sound.blip('star');
      message(`🛫 Takeoff! ${'⭐'.repeat(stars)}<small>${stars === 3 ? 'Right down the middle!' : stars === 2 ? 'Nice and steady' : 'Up and away!'}${first ? ' · The airliner is now in your vehicle menu' : ''}</small>`, 4);
      if (first) toast('🛬 Lego Sky Air jet unlocked! (Menu → Fly)', '#1d6fd8');
      airOps = null;
      trip?.reset();
      updateAirHud();
    }
  }
}
/** Is a friend on the runway (taking off or landing)? */
function runwayBusy() {
  for (const p of mp.players.values()) {
    if (p.city !== settings.city || !p.pos || performance.now() - p.seen > 5000) continue;
    if (world.isOnRunway(p.pos.x, p.pos.z) && p.pos.y - world.heightAt(p.pos.x, p.pos.z) < 30) return true;
  }
  return false;
}
/** Green chevrons on the pavement for the next 150 m of the taxi route, in a wave toward the runway. */
function drawTaxiArrows() {
  const route = airOps.route;
  if (!route || route.length < 2) return;
  if (!taxiArrows) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 2.2);
    sh.lineTo(2.2, -0.6);
    sh.lineTo(1.2, -0.6);
    sh.lineTo(0, 0.9);
    sh.lineTo(-1.2, -0.6);
    sh.lineTo(-2.2, -0.6);
    sh.closePath();
    taxiArrows = new THREE.InstancedMesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3ee06a, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8 }), 40);
    taxiArrows.frustumCulled = false;
    scene.add(taxiArrows);
  }
  // The nearest point on the route, then onward.
  const x = flight.pos.x;
  const z = flight.pos.z;
  let best = 1;
  let bd = Infinity;
  let bt = 0;
  for (let i = 1; i < route.length; i++) {
    const [a0, s0] = route[i - 1];
    const [a1, s1] = route[i];
    const L2 = (a1 - a0) ** 2 + (s1 - s0) ** 2 || 1;
    const t = THREE.MathUtils.clamp(((x - a0) * (a1 - a0) + (z - s0) * (s1 - s0)) / L2, 0, 1);
    const d = Math.hypot(x - (a0 + (a1 - a0) * t), z - (s0 + (s1 - s0) * t));
    if (d < bd) {
      bd = d;
      best = i;
      bt = t;
    }
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const wave = (performance.now() / 600) % 1;
  let n = 0;
  let left = 150;
  let from = [route[best - 1][0] + (route[best][0] - route[best - 1][0]) * bt, route[best - 1][1] + (route[best][1] - route[best - 1][1]) * bt];
  let carry = 18;
  for (let i = best; i < route.length && left > 0 && n < 40; i++) {
    const to = route[i];
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    let d = carry;
    for (; d < len && d < left && n < 40; d += 10) {
      const t = d / len;
      const px = from[0] + (to[0] - from[0]) * t;
      const pz = from[1] + (to[1] - from[1]) * t;
      q.setFromAxisAngle(Y_AXIS, Math.atan2(-(to[0] - from[0]), -(to[1] - from[1])));
      const sc = 1 + 0.35 * Math.max(0, 1 - Math.abs((((n / 15 - wave) % 1) + 1) % 1 - 0.5) * 6);
      m.compose(new THREE.Vector3(px, world.heightAt(px, pz) + 0.25, pz), q, new THREE.Vector3(sc, 1, sc));
      taxiArrows.setMatrixAt(n++, m);
    }
    carry = d - len; // (how far into the next stretch the next arrow goes)
    left -= len;
    from = to;
  }
  taxiArrows.count = n;
  taxiArrows.instanceMatrix.needsUpdate = true;
  taxiArrows.visible = true;
}
function clearTaxiArrows() {
  if (taxiArrows) taxiArrows.visible = false;
}
/** The airliner's line on the HUD: the stage and the speed in knots. */
function updateAirHud() {
  const el = $('airOps');
  if (!el) return;
  const on = running && !isBot && plane?.airliner;
  el.hidden = !on;
  if (!on) return;
  const stage = airOps ? { gate: 'AT GATE', push: 'PUSHBACK', taxi: 'TAXI', hold: 'HOLD SHORT', lineup: 'LINE UP', roll: 'TAKEOFF' }[airOps.stage] : 'FLY';
  el.textContent = `🛬 ${stage} · ${Math.round(flight.speed * 1.944)} kt · gear ${plane.gearOut > 0.5 ? 'down' : 'up'}`;
}
// ------------------------------------------------------------------ DIA's concourse train (plan 11)
let train = null;
let trainOn = false;
function makeTrain() {
  train?.dispose();
  train = null;
  trainOn = false;
  const t = data.airportReal?.train;
  if (t && world.airport && t.stations?.length >= 2) train = new AirportTrain(scene, world, world.airport, t);
}
/**
 * Start as the robot right beside the train's first entrance (the Jeppesen Terminal at
 * DIA), facing its sign; at an airport with no train, outside the walk-in terminal's doors.
 */
function startAtTrain() {
  const ap = world.airport;
  if (!ap?.tf) return start(false);
  start(false, { noLesson: true });
  transform();
  finishMorph();
  const w = bot.walk;
  let x, z, y, msg;
  const e = train?.stations[0].entrance;
  if (e) {
    const a = e.inside ? 0 : e.face || 0;
    x = e.x + Math.cos(a) * 14;
    z = e.z + Math.sin(a) * 14;
    y = e.inside ? ap.tf.y : world.heightAt(x, z);
    msg = `🚆 The train is right here!<small>Walk to the 🚆 TRAIN sign and press 🚆 TRAIN</small>`;
    w.place(new THREE.Vector3(x, y, z), Math.atan2(-(e.x - x), -(e.z - z)), null);
  } else {
    const d = ap.doorOutside();
    const p = ap.landside(ap.doors[0].u, 10); // (close: a concourse can have jets parked on both sides)
    msg = `🧳 The terminal is right here!<small>Walk in through the Departures door</small>`;
    w.place(new THREE.Vector3(p.x, world.heightAt(p.x, p.z), p.z), Math.atan2(-(d.x - p.x), -(d.z - p.z)), null);
  }
  w.onGround = true;
  camInit = false;
  message(msg, 4);
}
function boardTrain(st) {
  if (!train || trainOn || !isBot) return;
  rampage.release(flight);
  if (bot.walk.size !== 0.125) {
    bot.walk.setSize(0.125); // (person-sized, to fit on the train)
    rampage.power = 0.125;
  }
  fadeFlash();
  train.board(st);
  trainOn = true;
  bot.model.group.visible = false;
  sound.blip('ring');
  message(`🚆 All aboard at ${st.label}!<small>The train stops at every station: press 🚪 GET OFF at yours</small>`, 4);
  updateBotHud();
}
function updateTrainRide(dt) {
  const ev = train.update(dt);
  if (ev?.left) message(`🚆 Doors closing… Next stop: <b>${ev.next.label}</b>`, 3);
  if (ev?.arrived) {
    sound.blip('ring');
    message(`🚆 <b>${ev.arrived.label}</b><small>Press 🚪 GET OFF to get off here</small>`, 4);
  }
}
function leaveTrain() {
  if (!trainOn) return;
  const st = train.leave();
  trainOn = false;
  const e = st.entrance;
  fadeFlash();
  // Up the escalator: out beside the entrance (into the hall, at the walk-in terminal).
  const ap = world.airport;
  let x = e.x;
  let z = e.z;
  let yaw = 0;
  if (e.inside && ap?.tf) {
    const p = ap.termWorld(e.u - 5, 8);
    x = p.x;
    z = p.z;
    yaw = Math.atan2(ap.tf.ux, ap.tf.uz);
  } else {
    x = e.x + Math.cos(e.face || 0) * 5;
    z = e.z + Math.sin(e.face || 0) * 5;
  }
  flight.place(new THREE.Vector3(x, e.inside ? ap.tf.y : world.heightAt(x, z), z), yaw, null);
  flight.onGround = true;
  bot.model.group.visible = true;
  camInit = false;
  message(`🚶 ${st.label}`, 2.5);
}
let squid = null;
// ------------------------------------------------------------------ the airport trip (plan 10 part C)
let trip = null;
let tripCase = null; // the suitcase in the robot's hand
function makeTrip() {
  trip?.dispose();
  trip = null;
  if (!world.airport?.rooms) return;
  trip = new AirportTrip(scene, world.airport, {
    city: settings.city,
    message: (t, secs) => message(t, secs),
    sound: (k) => sound.blip(k),
    holdCase: (colour) => {
      tripCase?.removeFromParent();
      tripCase = null;
      if (colour == null || !bot) return;
      // A suitcase in the robot's right hand (robot units: it scales with the robot).
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3, 1.1), new THREE.MeshLambertMaterial({ color: colour }));
      const handle = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 0.3), new THREE.MeshLambertMaterial({ color: 0x222222 }));
      handle.position.y = 1.7;
      g.add(body, handle);
      g.position.set(3.4, 3.2, -0.4);
      bot.model.group.add(g);
      tripCase = g;
    },
    // A gate whose jet is still there (a friend may have flown off in one), different
    // for each player in a room where there's a choice.
    freeGate: (gates) => {
      const ap = world.airport;
      const free = gates.filter((g) => g.st.board && props.items.some((x) => x.kind === 'airliner' && !x.held && Math.hypot(x.x - g.st.x, x.z - g.st.z) < 6));
      if (!free.length) return gates.find((g) => g.st.board) || gates[0];
      const me = String(mp.myId || '');
      const k = [...me].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0);
      return free[k % free.length];
    },
    onStart: () => {},
    onBoard: (gate) => boardAirliner(gate),
  });
}
/** The last step of the trip: on board at the gate (part D takes over from here). */
function boardAirliner(gate) {
  logbook.trips = (logbook.trips || 0) + 1;
  saveLogbook();
  const ap = world.airport;
  const sp = gate.st;
  const it = props.items.find((x) => x.kind === 'airliner' && !x.held && Math.hypot(x.x - sp.x, x.z - sp.z) < 6);
  if (!it) return message('🛫 That jet has just left!<small>Pick another gate at a kiosk</small>', 3);
  fadeFlash();
  enterParkedAircraft(it, gate);
}
/** A quick fade to black and back (stepping on board). */
function fadeFlash() {
  const f = $('fade');
  if (!f) return;
  f.classList.remove('on');
  void f.offsetWidth;
  f.classList.add('on');
}
function makeSquid() {
  squid?.dispose();
  squid = new SquidPlay(scene, world, {
    light: isPsg1() || prefs.low, city: settings.city,
    hooks: {
      player: squidPlayer,
      room: () => !!mp.room && mp.status === 'on',
      send: (m) => mp.send(m), serverNow: () => mp.serverNow(), myId: () => mp.myId,
      friendPos: (id) => {
        const pl = mp.players.get(id);
        return pl && pl.city === settings.city ? pl.pos : null;
      },
      camera: () => camera,
      message, toast, sound: (k) => sound.blip(k), noise: (k, s) => sound.noiseHit(k, s),
      shake: (k) => (shake = Math.min(1.6, shake + k)),
      burst: (x, y, z, s, hex, n) => rampage.burst(x, y, z, s, hex, n),
      lose: squidLose, freed: squidFreed, beaten: squidBeaten, splat: squidSplat,
      zap: (sq) => melons?.zap(sq),
      onHit: (o, mine) => game instanceof SquidHunt && game.onHit(o, mine, isBot ? bot.walk.size : 1),
      bossBeaten: (o) => game instanceof SquidHunt && game.onBeaten(o, o.by === (mp.room && mp.status === 'on' ? mp.myId : 'me')),
    },
  });
  squid.setOn(prefs.monster !== 'off');
  melons?.dispose();
  melons = new Melons(scene, world, {
    squid: () => squid, burst: (x, y, z, s, hex, n) => rampage.burst(x, y, z, s, hex, n),
    noise: (k, s) => sound.noiseHit(k, s), sound: (k) => sound.blip(k), message,
  });
}
// ---- giant watermelons (melon.js): Z, the 🍉 chip, the phone's 🍉, or L1 when the prompt shows.
let melons = null;
let melonCool = 0;
/** Throw one: the robot overhand where it faces, aircraft lob it forward and down from the nose. */
function throwMelon() {
  if (!running || flight.crashed || !melons || melonCool > 0) return false;
  if (isBot && rampage.driving) {
    message('Get out to throw a 🍉 (or use the horn)', 2);
    return false;
  }
  melonCool = MELON_COOLDOWN;
  const f = flight.forward;
  const p = flight.pos;
  const holder = squid?.holder;
  if (holder && !(isBot && bot.walk.size < 1)) {
    // From the squid's own grip it always hits.
    const from = new THREE.Vector3(p.x, p.y + (isBot ? 10 * bot.walk.size : 0), p.z);
    melons.launch(from, new THREE.Vector3(), { at: holder });
    mp.room && mp.send({ t: 'melon', city: settings.city, p: [from.x, from.y, from.z].map(Math.round), at: holder.spot.i });
    return true;
  }
  let from;
  let v;
  if (isBot) {
    const k = bot.walk.size;
    from = new THREE.Vector3(p.x + f.x * 2 * k, p.y + (13 + 2) * k, p.z + f.z * 2 * k);
    v = new THREE.Vector3(f.x * 46 + flight.vel.x, 16 + Math.max(0, flight.vel.y), f.z * 46 + flight.vel.z);
  } else {
    from = new THREE.Vector3(p.x + f.x * 5, p.y - 1, p.z + f.z * 5);
    v = flight.vel.clone().addScaledVector(f, 15);
    v.y -= 6;
  }
  melons.launch(from, v);
  mp.room && mp.send({ t: 'melon', city: settings.city, p: [from.x, from.y, from.z].map((n) => Math.round(n * 10) / 10), v: [v.x, v.y, v.z].map((n) => Math.round(n * 10) / 10) });
  return true;
}
input.on('melon', throwMelon);
$('melonBtn').onclick = () => throwMelon();
/** Controllers and the PSG1 have no spare button: near an awake squid (or held by one) "🍉 Throw" shows and L1 throws. */
const melonPrompt = () => running && !!squid && !flight.crashed && !(isBot && rampage.driving)
  && (squid.holding || squid.awakeNear(flight.pos.x, flight.pos.z));
function updateMelon(dt) {
  melonCool = Math.max(0, melonCool - dt);
  melons?.update(dt);
  const show = melonPrompt();
  $('melonBtn').hidden = !show;
  if (show) {
    $('autoLandBtn').hidden = true; // Auto-land gives way while it shows
    const key = input.pad() ? pad(isPsg1() ? 'L1' : 'LB') : input.isTouch ? '' : '<kbd>Z</kbd>';
    if ($('melonBtn').dataset.k !== key) {
      $('melonBtn').dataset.k = key;
      $('melonBtn').innerHTML = `🍉 Throw a watermelon ${key}`;
    }
  }
}
/** Who the squid sees: where you are, in what, and whether it may grab you. */
function squidPlayer() {
  if (!plane || !flight || !running) return { el: false, pos: flight?.pos };
  const kind = isBot ? (rampage.driving ? (flight.boat ? 'boat' : 'car') : 'bot') : flight instanceof HeliFlight ? 'heli' : 'plane';
  const p = flight.pos;
  // Never during the flying lesson, auto-land, a potty break, being carried, or other room games.
  let el = !flight.isCar && !flight.crashed && !autoLand && !coach && !morph && potty.sitting <= 0 && !carry.by && prefs.monster !== 'off'
    && !(rgRun && rgRun.game !== 'squid') && !rgFrozen();
  if (el) {
    // Safe on a bridge deck.
    const deck = world.deckAt(p.x, p.z, p.y);
    if (deck != null && Math.abs(p.y - (isBot ? 0 : plane.gearHeight) - deck) < 6) el = false;
  }
  return { el, kind, pos: p, size: isBot ? bot.walk.size : 1, throttle: flight.throttle, turbo: flight.turbo || 1 };
}
/** Held by a tentacle: the squid moves you; the throttle still works (it's how a plane pulls free). */
function squidHold(dt, ctl) {
  squid.holdPos(flight.pos);
  if (!isBot) {
    if (ctl.throttleSet !== undefined) flight.throttle = ctl.throttleSet;
    else flight.throttle = THREE.MathUtils.clamp(flight.throttle + (ctl.throttle || 0) * dt * 0.6, 0, 1);
    flight.vel?.set(0, 0, 0);
    if (flight instanceof HeliFlight) flight.onGround = false;
  } else {
    flight.vel.set(0, 0, 0);
    flight.onGround = false;
  }
}
/** Squid Hunt: in a ring `dist` out from the boss (slot of n): aircraft 120 m up facing it, robots on the nearest shore. */
function huntPlace(i, slot = 0, n = 1, asBot = isBot, dist = 400) {
  const sp = squid.squids[i]?.spot;
  if (!sp) return;
  const ang = (slot / Math.max(1, n)) * Math.PI * 2 + 0.6;
  const x = sp.x + Math.cos(ang) * dist;
  const z = sp.z + Math.sin(ang) * dist;
  $('crashBox').hidden = true;
  if (asBot) {
    if (!isBot) {
      transform();
      finishMorph();
    }
    const s = nearestShore(world, x, z) || { x, z };
    flight.place(new THREE.Vector3(s.x, world.groundAt(s.x, s.z), s.z), Math.atan2(-(sp.x - s.x), -(sp.z - s.z)), null);
    flight.onGround = true;
  } else {
    flight.resetAirborne();
    flight.pos.set(x, sp.y + 120, z);
    const yaw = Math.atan2(-(sp.x - x), -(sp.z - z));
    if (flight instanceof HeliFlight) {
      flight.yaw = yaw;
      flight._updateQuat();
    } else flight.quat.setFromAxisAngle(Y_AXIS, yaw);
  }
  trail = [];
  camInit = false;
}
let huntBack = 0; // Squid Hunt: seconds until you're back after being pulled under
function huntTick(dt) {
  if (huntBack <= 0) return;
  huntBack -= dt;
  if (huntBack > 0) return;
  if (!(game instanceof SquidHunt) || !game.active) return;
  huntPlace(squid.boss, Math.floor(Math.random() * 6), 6, isBot, 300);
  message('🦑 Back in the hunt!', 1.5);
}
/** The struggle ran out: aircraft are pulled under; a boat capsizes; the robot is dunked and spat out ashore. */
function squidLose(kind) {
  const sp = squid.nearest(flight.pos.x, flight.pos.z)?.sq.spot;
  if (game instanceof SquidHunt && game.active) {
    game.onLost(); // −3, back in 5 seconds, 300 m out
    huntBack = 5;
  }
  if (!isBot) {
    if (sp) flight.pos.y = sp.y + 1;
    flight.crash('Grabbed by the giant squid! 🦑');
    showCrash();
    return;
  }
  const boat = !!rampage.driving;
  rampage.release(flight); // out of the boat or car, and whatever was carried is lost
  const s = nearestShore(world, flight.pos.x, flight.pos.z);
  if (s) flight.place(new THREE.Vector3(s.x, world.groundAt(s.x, s.z), s.z), flight.yaw, new THREE.Vector3(0, 10, 0));
  camInit = false;
  shake = 1.2;
  updateBotHud();
  message(boat ? '🌊 Capsized! The squid flipped you over and spat you out on the shore' : '🦑 Dunked! The squid pulled you under and spat you out on the shore', 3.5);
}
/** Broke free: a push up and away, so you don't drop straight back in. */
function squidFreed() {
  const sp = squid.nearest(flight.pos.x, flight.pos.z)?.sq.spot;
  const water = sp ? sp.y : world.heightAt(flight.pos.x, flight.pos.z);
  if (isBot) {
    flight.vel.set(0, 16, 0);
    flight.onGround = false;
    return;
  }
  flight.pos.y = Math.max(flight.pos.y, water + 22);
  if (flight instanceof HeliFlight) {
    flight.vel.set(0, 8, 0);
    flight.onGround = false;
    return;
  }
  const yaw = -THREE.MathUtils.degToRad(flight.heading);
  flight.quat.setFromEuler(new THREE.Euler(0.22, yaw, 0, 'YXZ'));
  flight.speed = Math.max(flight.speed, 48);
  flight.onGround = false;
}
function squidBeaten() {
  logbook.squid = (logbook.squid || 0) + 1;
  saveLogbook();
  checkUnlocks();
}
let splatTimer = 0;
/** Ink on the screen for two seconds. */
function squidSplat() {
  const el = squid.inkEl;
  el.hidden = false;
  el.style.transition = 'none';
  el.style.opacity = '1';
  clearTimeout(splatTimer);
  splatTimer = setTimeout(() => {
    el.style.transition = 'opacity 0.6s';
    el.style.opacity = '0';
    splatTimer = setTimeout(() => (el.hidden = true), 650);
  }, 1400);
}
/** The crash screen (any crash: the city, the ground, the water, the squid). */
function showCrash() {
  explode();
  sound.noiseHit(/Splash|squid/.test(flight.crashReason) ? 'splash' : 'crash');
  shake = 1.2;
  beerRun?.onCrash();
  if (rgRun?.game === 'landing' && rgRun.started && !rgRun.done && !rgRun.landing) rgLandingDone(0, 'Crashed! 0 points');
  crashTimer = 0;
  $('crashReason').textContent = `💥 ${flight.crashReason}`;
  $('crashBox').hidden = false;
  message('', 0.01);
}

// ------------------------------------------------------------------ barrel roll
// Tap left (or right) twice quickly, on the keys, a stick or the phone, and the
// plane does a full roll that way.
const barrelTap = { dir: 0, at: 0, held: 0 };
const ROLL_KEYS = ['KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'];
/** One tap left (-1) or right (+1): the second in the same direction within 0.4 s rolls. */
function rollTap(dir) {
  const now = performance.now();
  if (dir === barrelTap.dir && now - barrelTap.at < 400) {
    barrelTap.dir = 0;
    if (running && squid?.holding && !isBot) {
      // In the squid's grip: a barrel roll snaps the tentacle.
      if (squid.press('roll')) message('🌀 Barrel roll! The tentacle snaps!', 1.5);
    } else if (running && !isBot && !isHeli && flight.barrelRoll(dir)) {
      sound.blip('load', 0.6);
      message(dir > 0 ? '🌀 Barrel roll! ➡️' : '🌀 Barrel roll! ⬅️', 1.2);
    }
  } else {
    barrelTap.dir = dir;
    barrelTap.at = now;
  }
}
input.on('rollTap', rollTap); // keys
/** Sticks, touch and the phone: a push past 0.6 after letting go counts as a tap. */
function checkBarrelRoll(roll) {
  if (ROLL_KEYS.some((k) => input.keys.has(k))) return; // keys report their own taps
  const dir = roll > 0.6 ? 1 : roll < -0.6 ? -1 : 0;
  if (dir && !barrelTap.held) rollTap(dir);
  if (Math.abs(roll) < 0.2) barrelTap.held = 0;
  else if (dir) barrelTap.held = dir;
}

// ------------------------------------------------------------------ loop
const timer = new THREE.Timer();
function frame() {
  requestAnimationFrame(frame);
  timer.update();
  const rawDt = timer.getDelta();
  const dt = Math.min(rawDt, 0.05);
  updatePerf(Math.min(rawDt, 0.25));
  if (input.pad() && !codePick) padNav.sync();
  updateNavLights(timer.getElapsed(), NIGHT.value);
  if (!running && dashboard.visible) {
    dashboard.show(null);
    setDashView(0);
  }
  updateEmergencyLights(timer.getElapsed(), NIGHT.value);
  if (running && emergencyProps) emergencyProps.update(flight.pos.x, flight.pos.z);
  updateSiren();
  if (running && grownLights) grownLights.update(flight.pos.x, flight.pos.z, NIGHT.value);
  updateRoomGames(); // countdowns run in the menu too
  updateFriends();
  if (running) updateFormation(dt);
  if (pendingCatchup.length && !building && props) {
    const ready = pendingCatchup.filter((m) => m.city === settings.city);
    pendingCatchup = pendingCatchup.filter((m) => m.city !== settings.city && mp.room);
    ready.forEach(applyCatchup);
  }
  input.skipPads = split.padIndexes;
  input.pollButtons(!!navRoot());
  if (!SPLIT_CHILD) split.update(!building);
  if (world.airport) world.airport.focus = flight.pos;
  world.update(timer.getElapsed());
  if (beerRun && !beerRun.active) beerRun.update(dt, {}); // finish the kegs' flight animations
  if (google) google.update(renderer);
  traffic.update(dt, camera.position, mp.room && mp.status === 'on' ? mp.serverNow() : Date.now());
  if (plane && mp.room) {
    mp.update(dt, {
      group: plane.group, city: settings.city, vehicle: settings.vehicle, speed: flight.speed,
      turbo: flight.turbo || 1, floats: !!flight.floats, crashed: flight.crashed, bot: isBot,
      size: isBot ? bot.walk.size : 1, sit: potty.sitting > 0, paint: ownPaint(),
      form: !isBot && plane.batmobile && !flight.isCar ? 'fly' : undefined,
      ride: isBot && rampage.driving ? { kind: rampage.driving.item.kind, tint: rampage.driving.item.tint, scale: rampage.driving.item.scale || 1, em: emState() }
        : !isBot && plane?.parked ? { kind: plane.parked.kind, tint: plane.parked.tint, scale: plane.parked.scale, lift: +plane.gearHeight.toFixed(2) } : null,
      cash: beerRun?.active ? beerRun.cash : game?.active ? Math.round(game.total ?? game.next * 100) : undefined,
    });
  }
  updateBat(dt);
  {
    const t = timer.getElapsed(); // rainbow paint jobs drift (yours, your robot, a parked one, friends')
    for (const m of [plane, bot?.model, vehicle?.model, leftBehind?.model]) driftRainbow(m, t);
    for (const p of mp.players.values()) driftRainbow(p.model, t);
  }
  if (running) {
    const ctl = input.read();
    if (morph) updateMorph(dt);
    if (unfold < 1) {
      unfold = Math.min(1, unfold + dt / 0.5);
      bot.model.setUnfold(Math.max(0, unfold));
    }
    updatePotty(dt);
    updateCoach();
    if (autoLand) {
      updateAutoLand(dt);
    } else if (hitStop > 0) {
      hitStop -= dt; // the beat after a punch lands
    } else if (potty.sitting > 0) {
      // Busy. Nobody moves until the flush.
    } else if (rgFrozen() || updateCarried()) {
      // Held on the room game's start line until GO, or carried by a friend's giant robot.
    } else if (squid?.holding) {
      if (!isBot && !isHeli) checkBarrelRoll(ctl.roll);
      squidHold(dt, ctl); // in the giant squid's tentacle
    } else if (trainOn) {
      updateTrainRide(dt); // riding DIA's concourse train
    } else if (airOps?.stage === 'push' && !isBot && !flight.crashed) {
      updatePushback(dt); // the tug pushes the jet back from the gate (scripted, like auto-land)
    } else if (!flight.crashed) {
      if (!isBot && !isHeli && !plane.noBarrel) checkBarrelRoll(ctl.roll);
      if (airOps?.stage === 'gate' && !isBot) Object.assign(ctl, { throttle: 0, throttleSet: 0 }); // the nose is 13 m from the terminal
      world.taxiRoute = !isBot && airOps?.route && (airOps.stage === 'taxi' || airOps.stage === 'hold') ? airOps.route : null;
      // Taxiing at an airport: only the fuselage counts for bumping into things (real taxiways run close by).
      flight.collideR = !isBot && plane.airliner && airOps && flight.onGround ? 3 : undefined;
      flight.update(dt, ctl);
      if (flight.crashed) showCrash();
      if (airOps && !isBot) updateAirOps(dt);
    } else {
      crashTimer += dt;
    }
    squid?.update(dt, ctl);
    updateMelon(dt);
    huntTick(dt);
    carCollisions();
    if (game?.active) {
      game.update(dt, { pos: flight.pos });
      updateBeerHud();
    }
    if (beerRun?.active) {
      const p = flight.pos;
      beerRun.update(dt, { pos: p, agl: p.y - plane.gearHeight - world.heightAt(p.x, p.z), onGround: flight.onGround, crashed: flight.crashed });
      updateBeerHud();
    }
    recordTrail(dt);
    snapToGoogleGround();
    updateDebris(dt);
    updateFloats(dt);
    updateBoosters(dt);
    poseAirplane(dt);
    rampage.update(dt, isBot ? flight : null);
    if (!isBot && flight.isCar) rampage.bump(flight); // the Batmobile shoves traffic and loose things aside
    updateBlockers(dt);
    if (google) props.settle(flight.pos.x, flight.pos.z, 500);
    if (!isHeli && !isBot && !plane.noProp) {
      const rpm = 8 + flight.throttle * 60;
      plane.propeller.rotation.z += rpm * dt;
      // The blur disc: from the cockpit only a faint haze, so the view ahead stays clear.
      plane.propDisc.material.opacity = flight.throttle * (CAMS[camMode] === 'cockpit' ? 0.1 : 0.25);
    }
    sound.update(flight.crashed ? 0 : flight.throttle, flight.speed);
    updateCamera(dt);
    updateDashboard();
    updateHud(dt);
    updateLabels();
    // The map moves well under a pixel in 1/15 s, and redrawing every street and
    // name each frame cost the PSG1 about a third of its time.
    mapClock += dt;
    if (mapClock >= 1 / 15 && !split.active && !SPLIT_CHILD) { // (no map in split screen)
      mapClock = 0;
      drawMinimap();
    }
  } else {
    sound.jet?.(0);
    // Live preview behind the menu: the vehicle parked where it is, with the
    // camera slowly circling it. The view is shifted right, clear of the menu.
    if (!building && plane) {
      snapToGoogleGround();
      poseAirplane(dt);
      if (!isHeli && !isBot && !plane.noProp) plane.propeller.rotation.z += 10 * dt;
      const t = timer.getElapsed() * 0.18;
      const p = plane.group.position;
      const r = isBot ? 40 : isHeli ? 22 : 26;
      camera.position.set(p.x + Math.cos(t) * r, p.y + (isBot ? 16 : 7), p.z + Math.sin(t) * r);
      const ground = world.heightAt(camera.position.x, camera.position.z) + 2;
      camera.position.y = Math.max(camera.position.y, ground);
      camera.up.set(0, 1, 0);
      camera.lookAt(p.x, p.y + (isBot ? 7 : 1), p.z);
      const side = $('menuPanel').getBoundingClientRect().width;
      const wide = !split.active && !SPLIT_CHILD && innerWidth > side * 1.6;
      if (wide) camera.setViewOffset(innerWidth, innerHeight, -side / 2, 0, innerWidth, innerHeight);
      else camera.clearViewOffset();
    }
  }
  sun.target.position.copy(running ? plane.group.position : camera.position);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 800);
  if (split.active && plane) {
    split.render(renderer, scene, { p1Pos: plane.group.position, sun, sunDir: SUN_DIR, dt, cull: (pos) => world && !google && world.cullFar(pos, scene.fog.far + 200) });
    return;
  }
  split.endLayout();
  if (world && !google) world.cullFar(camera.position, scene.fog.far + 200); // past the fog everything is sky-colored
  renderer.render(scene, camera);
}

// ------------------------------------------------------------------ start up
$('loadText').textContent = `Loading ${CITIES[settings.city]}…`;
building = true;
applyPrefs();
applySky();
applyQuality();
checkUnlocks();
await buildWorld();
buildVehicle();
building = false;
$('loading').hidden = true;
$('startButtons').hidden = false;
updateMenu();
frame();

// Test hook: ?debug exposes the simulation for automated checks.
if (new URLSearchParams(location.search).has('debug')) {
  window.__game = {
    get world() { return world; }, get flight() { return flight; }, get plane() { return plane; }, get google() { return google; },
    get running() { return running; }, get perf() { return perf; }, renderer, applySky, get nightLights() { return nightLights; }, get traffic() { return traffic; }, get isBot() { return isBot; }, get coach() { return coach; },
    mp, camera, input, prefs, padNav, sound, settings, emState, logbook, potty, start, goPotty, skipPotty, updatePotty, transform, finishMorph, botSmash, botGrab, applyPrefs,
    autoLandApi: { start: (l) => { autoLandTarget = l; startAutoLand(); }, step: (dt) => autoLand && updateAutoLand(dt), active: () => !!autoLand },
    step: (dt, ctl) => flight.update(dt, ctl), beer: () => beerRun, gameObj: () => game,
    bot: () => ({ isBot, walk: bot.walk, rampage, props }),
    cam: (m) => (m != null && (camMode = CAMS.indexOf(m)), CAMS[camMode]), dashboard, get grownLights() { return grownLights; }, get emergencyProps() { return emergencyProps; }, get leftBehind() { return leftBehind; },
    roomGame: () => ({ g: rgGame, run: rgRun, game, scores: rgScores, keg: rgKeg, landed: rgLanded }),
    friendState: () => ({ formationWith: formation.with, trails: formation.partnerTrail.size, carriedBy: carry.by, carrying: carry.who }),
    get squid() { return squid; },
    // One frame of what moves you, for the squid tests: held, or flying/walking; then the squids.
    simStep: (dt, ctl) => {
      if (squid?.holding) squidHold(dt, ctl);
      else if (!flight.crashed) {
        flight.update(dt, ctl);
        if (flight.crashed) showCrash();
      }
      rampage.update(dt, isBot ? flight : null);
      squid?.update(dt, ctl);
      updateMelon(dt);
      huntTick(dt);
      if (game?.active) game.update(dt, { pos: flight.pos });
    },
    get game() { return game; }, huntPlace, carCollisions,
    throwMelon, get melons() { return melons; }, melonPrompt,
    respawnHere, rollTap, split,
    get airOps() { return airOps; }, boardAirliner, startPushback,
    // One frame of the airliner's stages, as the game loop runs them (the scripted pushback, or flying plus the stage checks).
    opsStep: (dt, ctl) => {
      if (airOps?.stage === 'push') return updatePushback(dt);
      if (airOps?.stage === 'gate') Object.assign(ctl, { throttle: 0, throttleSet: 0 });
      flight.collideR = plane.airliner && airOps && flight.onGround ? 3 : undefined;
      world.taxiRoute = airOps?.route && (airOps.stage === 'taxi' || airOps.stage === 'hold') ? airOps.route : null;
      flight.update(dt, ctl);
      if (flight.crashed) showCrash();
      if (airOps) updateAirOps(dt);
      plane.animate?.(flight, dt);
    },
    get trip() { return trip; }, get train() { return train; }, startAtTrain, get trainOn() { return trainOn; }, updateTrainRide, boardTrain, leaveTrain, get airportPrompt() { return airportPrompt; }, action: () => enterVehicle(), growBot, updateAirportPrompt, updateCamera, goToFriend,
  };
  window.__tilt = input.tilt;
  window.__traffic = traffic;
}
