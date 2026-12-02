import * as THREE from 'three';

// Plan 10 part C: a trip through the terminal as a Mini robot. A list of steps
// done at stations with the action button (the DRIVE button, V, the pad's drive
// button): take a suitcase, get a ticket, check the bag, scan the boarding pass,
// walk through security, board at the gate, walk down to the plane. Nothing can
// be failed and nothing needs reading: every step has an icon, and green arrows
// on the floor lead to the next one. One trip per player, on that player's game.

const STRIP = [['🎫', 'Ticket'], ['🧳', 'Bag'], ['🛂', 'Security'], ['🚪', 'Gate'], ['🛫', 'Fly']];
const REACH = 2.4; // metres from a station
const CASE_COLOURS = [0xe8382a, 0x2f7fe0, 0xffd21f, 0x2fc44a, 0xff8c1a, 0xd04fd0];
const CITY_NAMES = {
  spartanburg: 'Spartanburg', fortcollins: 'Fort Collins', denver: 'Denver', carbondale: 'Aspen', stlouis: 'St. Louis',
  sanfrancisco: 'San Francisco', tokyo: 'Tokyo', singapore: 'Singapore', hongkong: 'Hong Kong',
};

export class AirportTrip {
  /**
   * hooks: message(html, secs), sound(kind), holdCase(colour | null), freeGate(gates) -> gate,
   * onBoard(gate, trip), onStart(), city (this city's key)
   */
  constructor(scene, airport, hooks) {
    this.scene = scene;
    this.ap = airport;
    this.hooks = hooks;
    this.strip = document.getElementById('tripStrip');
    // Floor arrows: flat green chevrons, one instanced mesh.
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.45);
    shape.lineTo(0.42, -0.1);
    shape.lineTo(0.24, -0.1);
    shape.lineTo(0, 0.2);
    shape.lineTo(-0.24, -0.1);
    shape.lineTo(-0.42, -0.1);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    this.arrowMat = new THREE.MeshBasicMaterial({ color: 0x3ee06a, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.arrows = new THREE.InstancedMesh(geo, this.arrowMat, 40);
    this.arrows.count = 0;
    this.arrows.frustumCulled = false;
    this.arrows.renderOrder = 1;
    scene.add(this.arrows);
    this.reset();
  }

  /** Back to the start: no ticket, no bag, barriers and gate doors closed. */
  reset() {
    this.active = false;
    this.caseColour = null;
    this.ticket = null;
    this.checked = false;
    this.scanned = false;
    this.cleared = false;
    this.wand = 0;
    this.boarding = false;
    this.done = false;
    this.prompt = null;
    this.ap.closeAll();
    this.hooks.holdCase?.(null);
    this.ap.drawBoard?.();
    if (this.arrows) this.arrows.count = 0;
    this._paintStrip();
  }

  /** The step the strip lights up: 0 ticket .. 4 fly. */
  get step() {
    if (this.done) return 5;
    if (!this.ticket) return 0;
    if (this.caseColour && !this.checked) return 1;
    if (!this.cleared) return 2;
    if (!this.boarding) return 3;
    return 4;
  }

  _paintStrip() {
    if (!this.strip) return;
    this.strip.hidden = !this.active || this.done;
    const st = this.step;
    this.strip.innerHTML = STRIP.map(([icon, name], i) => `<span class="${i < st ? 'done' : i === st ? 'now' : ''}" title="${name}">${icon}</span>`).join('<i>→</i>');
  }

  _near(list, pos) {
    let best = null;
    let bd = REACH;
    for (const st of list || []) {
      const p = this.ap.stationPos(st);
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < bd) {
        bd = d;
        best = st;
      }
    }
    return best;
  }

  /**
   * Each frame while the robot is walking. mini: it's Mini-sized. Returns the action
   * prompt to show ({ verb }), or null.
   */
  update(dt, pos, mini) {
    const ap = this.ap;
    const inside = mini && ap.inside(pos);
    if (inside && !this.active && !this.done) {
      this.active = true;
      this.hooks.sound?.('ring');
      this.hooks.message(`🛫 Welcome to ${ap.world.data.airport}!<small>Follow the green arrows</small>`, 3.5);
      this.hooks.onStart?.();
      this._paintStrip();
    }
    this.prompt = null;
    if (!this.active || this.done || !mini) {
      this.arrows.count = 0;
      return null;
    }
    const { u, v } = ap.toTerm(pos.x, pos.z);
    const S = ap.stations;
    // Walking through the arch: a beep one time in three, a wave of the wand, all clear.
    if (this.wand > 0) {
      this.wand -= dt;
      if (this.wand <= 0) {
        this.cleared = true;
        this.hooks.sound?.('ring');
        this.hooks.message('✅ All clear!<small>On to your gate</small>', 2);
        this._paintStrip();
      }
    } else if (this.scanned && !this.cleared && v > 19.8 && v < 21.6 && ap.lanes.some((ln) => u > ln.u0 && u < ln.u1)) {
      this._xray();
      if (Math.random() < 1 / 3) {
        this.wand = 1.5;
        this.hooks.sound?.('blip');
        this.hooks.message('🚨 Beep! The officer waves a wand over you…', 1.5);
      } else this.wand = 0.01;
    }
    // Walking down the jet bridge: on board.
    const g = this.ticket?.gate;
    if (this.boarding && g && v > 43.4 && Math.abs(u - g.u) < 1.7) {
      this.done = true;
      this.arrows.count = 0;
      this._paintStrip();
      this.hooks.onBoard?.(g, this);
      return null;
    }
    // Stations with something to do.
    if (!this.caseColour && !this.checked && this._near(S.rack, pos)) this.prompt = { verb: '🧳 TAKE A SUITCASE', act: () => this._takeCase() };
    else if (!this.ticket && this._near(S.kiosks, pos)) this.prompt = { verb: '🎫 GET TICKET', act: () => this._getTicket() };
    else if (this.caseColour && !this.checked && this._near(S.desks, pos)) this.prompt = { verb: '🧳 CHECK BAG', act: () => this._checkBag() };
    else if (this.ticket && !this.scanned && this._near(S.scan, pos)) this.prompt = { verb: '🎫 SCAN PASS', act: () => this._scan() };
    else if (this.cleared && !this.boarding && g && this._near([g.desk], pos)) this.prompt = { verb: '🚪 BOARD', act: () => this._board() };
    this._arrowsTo(pos, u, v);
    return this.prompt;
  }

  /** Press the action button: do this station's step. */
  action() {
    const p = this.prompt;
    if (!p) return false;
    p.act();
    this.prompt = null;
    this._paintStrip();
    return true;
  }

  _takeCase() {
    this.caseColour = CASE_COLOURS[Math.floor(Math.random() * CASE_COLOURS.length)];
    this.hooks.holdCase?.(this.caseColour);
    this.hooks.sound?.('grab');
    this.hooks.message('🧳 Got a suitcase!<small>Check it in at a desk</small>', 2);
  }

  _getTicket() {
    const ap = this.ap;
    const gate = this.hooks.freeGate?.(ap.gates) || ap.gates[0];
    const others = Object.keys(CITY_NAMES).filter((c) => c !== this.hooks.city);
    const city = CITY_NAMES[others[Math.floor(Math.random() * others.length)]];
    this.ticket = { no: 'LS 21', city, gate, seat: '1A' };
    ap.flights?.splice(0, 1, { no: 'LS 21', city: city.toUpperCase(), gate: gate.name, status: 'ON TIME' });
    ap.drawBoard({ no: 'LS 21', status: 'ON TIME' });
    this.hooks.sound?.('cash');
    this.hooks.message(`🎫 <b>Flight LS 21 · ${city}</b><br>Gate ${gate.name} · Seat 1A (the captain's seat!)`, 4);
  }

  _checkBag() {
    this.checked = true;
    this.hooks.holdCase?.(null);
    this.hooks.sound?.('ring');
    this.hooks.message(`🧳 ${10 + Math.floor(Math.random() * 6)} bricks. Tagged and off it goes!<small>The agent waves 👋</small>`, 2.5);
  }

  _scan() {
    this.scanned = true;
    this.ap.openBarriers();
    this.hooks.sound?.('ring');
    this.hooks.message('🟢 Beep! The gate opens<small>Walk through the arch</small>', 2);
  }

  _board() {
    this.boarding = true;
    this.ap.openGate(this.ticket.gate);
    this.ap.drawBoard({ no: 'LS 21', status: 'BOARDING' });
    this.hooks.sound?.('ring');
    this.hooks.message(`🚪 Now boarding, gate ${this.ticket.gate.name}!<small>Walk down the jet bridge to the plane</small>`, 3);
  }

  /** A new silly picture on the x-ray screen. */
  _xray() {
    const faces = this.ap.xrayFaces;
    const img = this.ap.xray.map.image;
    const g = img.getContext('2d');
    g.fillStyle = '#0d2236';
    g.fillRect(0, 0, img.width, img.height);
    g.font = '80px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(faces[Math.floor(Math.random() * faces.length)], img.width / 2, img.height / 2 + 4);
    this.ap.xray.map.needsUpdate = true;
  }

  /** Where the arrows lead next ({ u, v } in the terminal), or null. */
  target(u, v) {
    const ap = this.ap;
    const S = ap.stations;
    const nearest = (list) => list.reduce((b, s) => (!b || Math.hypot(s.u - u, s.v - v) < Math.hypot(b.u - u, b.v - v) ? s : b), null);
    if (!this.ticket) return nearest(S.kiosks);
    if (this.caseColour && !this.checked) return nearest(S.desks);
    if (!this.scanned) return nearest(S.scan);
    if (!this.cleared) return nearest(S.arch);
    if (!this.boarding) return this.ticket.gate.desk;
    return this.ticket.gate.end;
  }

  _arrowsTo(pos, u, v) {
    const t = this.target(u, v);
    if (!t) {
      this.arrows.count = 0;
      return;
    }
    // Route: through the security opening when the target is on the other side of the wall.
    const pts = [{ u, v }];
    const lane = this.ap.lanes[0];
    const mid = (lane.u0 + lane.u1) / 2;
    if (v < 16 && t.v > 16) pts.push({ u: mid, v: 14.5 }, { u: mid, v: 22.5 });
    else if (v > 16 && t.v < 16) pts.push({ u: mid, v: 22.5 }, { u: mid, v: 14.5 });
    pts.push(t);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    let n = 0;
    let carry = 1.2;
    const pulse = (performance.now() / 1000) % 1;
    for (let i = 1; i < pts.length && n < 40; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const len = Math.hypot(b.u - a.u, b.v - a.v);
      for (let d = carry; d < len - 0.6 && n < 40; d += 1.6) {
        const k = d / len;
        const p = this.ap.toWorld(this.ap.tu(a.u + (b.u - a.u) * k), this.ap.tv(a.v + (b.v - a.v) * k));
        const ahead = this.ap.toWorld(this.ap.tu(b.u), this.ap.tv(b.v));
        q.setFromAxisAngle(Y, Math.atan2(-(ahead.x - p.x), -(ahead.z - p.z)));
        const s = 1 + 0.25 * Math.max(0, 1 - Math.abs(((n * 0.12 - pulse) % 1 + 1) % 1 - 0.5) * 4);
        m.compose(new THREE.Vector3(p.x, this.ap.y + 0.18, p.z), q, new THREE.Vector3(s, 1, s));
        this.arrows.setMatrixAt(n++, m);
      }
      carry = 0.8;
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.arrows);
    if (this.strip) this.strip.hidden = true;
  }
}
