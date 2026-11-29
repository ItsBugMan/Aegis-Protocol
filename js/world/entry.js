import * as THREE from 'three';
import { clamp, wrapAngle } from '../core/utils.js';
import { ATMO } from './atmosphere.js';

/*
 * Atmospheric entry and ascent, flown in real time.
 *
 * Entry follows a capsule/lifting-body style corridor from the entry interface (~120 km) down to
 * ~11 km, the way real vehicles do it: a long high-altitude glide while velocity bleeds off, peak heating
 * and comms blackout in the 70–45 km band, then a rapid slowdown through the transonic regime.
 * Duration depends on the atmosphere (thin dusty worlds take longest, like Mars "seven minutes of terror");
 * airless worlds get a powered descent with the engines firing retrograde instead of a plasma sheath.
 * The pilot steers crossrange to pick the landing zone; time warp is available.
 *
 * Units: 1 world unit = 8 m. Orbital speed ~7.8 km/s ≈ 975 u/s.
 */
const KM = 125;   // world units per km
const PROFILES = {
  // [s (0..1), altitude km, speed m/s] keyframes; duration seconds; speed of sound m/s
  terran: { T: 400, keys: [[0, 120, 7800], [0.18, 85, 7500], [0.34, 62, 5600], [0.5, 45, 3200], [0.66, 32, 1300], [0.8, 22, 480], [0.92, 15, 260], [1, 11, 210]], sound: 340 },
  ice: { T: 380, keys: [[0, 120, 7600], [0.2, 82, 7200], [0.36, 60, 5000], [0.52, 42, 2800], [0.68, 30, 1100], [0.82, 20, 420], [0.93, 14, 240], [1, 11, 200]], sound: 320 },
  dust: { T: 430, keys: [[0, 125, 5800], [0.2, 80, 5600], [0.4, 50, 3900], [0.58, 32, 1700], [0.74, 20, 650], [0.88, 14, 300], [1, 11, 180]], sound: 240 },
  rock: { T: 400, keys: [[0, 120, 7000], [0.2, 82, 6700], [0.38, 58, 4600], [0.55, 40, 2400], [0.7, 28, 900], [0.84, 18, 380], [1, 11, 200]], sound: 300 },
  lava: { T: 380, keys: [[0, 130, 8200], [0.16, 95, 7900], [0.3, 72, 6000], [0.46, 52, 3400], [0.62, 36, 1300], [0.78, 24, 460], [0.9, 16, 260], [1, 11, 210]], sound: 360 },
  airless: { T: 260, keys: [[0, 110, 1700], [0.25, 70, 1500], [0.5, 40, 1050], [0.75, 20, 520], [0.9, 13, 260], [1, 11, 160]], sound: 0 },
};
const ASCENT = { T: 300, keys: [[0, 11, 150], [0.15, 18, 450], [0.35, 32, 1400], [0.55, 52, 3200], [0.75, 80, 5400], [0.9, 105, 7000], [1, 125, 7800]] };

function sample(keys, s, i) {
  for (let k = 1; k < keys.length; k++) if (s <= keys[k][0]) {
    const a = keys[k - 1], b = keys[k], t = (s - a[0]) / (b[0] - a[0]), e = t * t * (3 - 2 * t);
    return a[i] + (b[i] - a[i]) * e;
  }
  return keys[keys.length - 1][i];
}

/** Plasma sheath: a glowing shock layer wrapped round the hull, brightest where the flow hits. */
function sheath(bubble) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHeat: { value: 0 }, uFlow: { value: new THREE.Vector3(0, 0, -1) }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vV; void main(){ vN = normal; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uHeat, uTime; uniform vec3 uFlow; varying vec3 vN; varying vec3 vP; varying vec3 vV;
      void main(){
        float face = max(dot(normalize(vN), -normalize(uFlow)), 0.0);
        float flick = 0.75 + 0.25 * sin(uTime * 37.0 + vP.x * 3.1 + vP.z * 2.3) * sin(uTime * 23.0 - vP.y * 4.7);
        float a = (pow(face, 2.2) * 1.3 + 0.12) * flick * uHeat;
        vec3 hot = mix(vec3(1.0, 0.35, 0.55), vec3(1.0, 0.62, 0.22), smoothstep(0.1, 0.6, face));
        hot = mix(hot, vec3(1.0, 0.95, 0.85), smoothstep(0.75, 1.0, face));
        gl_FragColor = vec4(hot * a * 3.5, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat);
  m.scale.set(bubble.scale[0] * 0.62, bubble.scale[1] * 0.75, bubble.scale[2] * 0.62);
  m.position.fromArray(bubble.offset);
  m.renderOrder = 7;
  return m;
}
/** Long luminous wake trailing behind the ship. */
function wake(len, width) {
  const geo = new THREE.ConeGeometry(width, len, 24, 8, true); geo.translate(0, -len / 2, 0); geo.rotateX(-Math.PI / 2);   // apex at the ship, opening backward (+z)
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHeat: { value: 0 }, uTime: { value: 0 }, uLen: { value: len } },
    vertexShader: `varying float vT; varying vec3 vP; uniform float uLen; void main(){ vP = position; vT = clamp(position.z / uLen, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uHeat, uTime; varying float vT; varying vec3 vP;
      void main(){ float n = 0.6 + 0.4 * sin(vT * 40.0 - uTime * 30.0 + vP.x * 0.4) * sin(vT * 17.0 + uTime * 11.0);
        float a = (1.0 - vT) * (1.0 - vT) * uHeat * n * 0.55;
        vec3 c = mix(vec3(1.0, 0.7, 0.35), vec3(0.85, 0.3, 0.75), vT);
        gl_FragColor = vec4(c * a * 2.5, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 7; m.frustumCulled = false;
  return m;
}

export class EntrySequence {
  /**
   * @param o { mode 'entry'|'ascent', kind, player, target Vector3 (landing zone, entry only), groundAt(x,z), fx, rig, onDone }
   */
  constructor(o) {
    Object.assign(this, o);
    this.P = o.mode === 'ascent' ? ASCENT : (PROFILES[o.kind] || PROFILES.rock);
    this.airless = o.kind === 'airless';
    this.t = 0; this.warp = 1; this.crossrange = 0; this.done = false; this.events = new Set();
    const ship = o.player, ph = ship.physics;
    // downrange distance flown over the whole profile (integrated speed)
    let D = 0; const n = 400;
    for (let i = 0; i < n; i++) D += sample(this.P.keys, (i + 0.5) / n, 2) / 8 * (this.P.T / n);
    this.D = D;
    if (o.mode === 'entry') {
      this.heading = Math.random() * Math.PI * 2;                                   // approach bearing
      const dir = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
      // the full real downrange (over 1000 km on Earth) is flown; the planet is mapped at true scale
      this.start = o.target.clone().addScaledVector(dir, -D * 0.985);
      ph.pos.set(this.start.x, this.sphereY(this.start.x, this.start.z, this.P.keys[0][1] * KM), this.start.z);
    } else {
      this.heading = ph.yaw; this.start = ph.pos.clone();
    }
    ph.yaw = this.heading;
    this.ground0 = 0;
    // visuals
    if (!this.airless) {
      this.sheath = sheath(ship.bp.bubble); ship.model.root.add(this.sheath);
      this.wake = wake(ship.bp.length * 7, ship.bp.length * 0.32); ship.model.root.add(this.wake);
    }
    this.pos = ph.pos.clone();
  }
  get s() { return clamp(this.t / this.P.T, 0, 1); }
  /** Heat pulse 0..1: a bell around peak heating (entry), mild on ascent, none on airless worlds. */
  heat(s) {
    if (this.airless) return 0;
    if (this.mode === 'ascent') return Math.exp(-(((s - 0.6) / 0.12) ** 2)) * 0.22;
    return Math.exp(-(((s - 0.36) / 0.16) ** 2));
  }
  phase(s) {
    if (this.mode === 'ascent') return s < 0.15 ? 'LIFTOFF · CLIMB' : s < 0.4 ? 'GRAVITY TURN' : s < 0.85 ? 'ASCENT BURN' : 'ORBITAL INSERTION';
    if (this.airless) return s < 0.25 ? 'DEORBIT COAST' : s < 0.85 ? 'POWERED DESCENT' : 'TERMINAL DESCENT';
    const h = this.heat(s);
    if (s < 0.14) return 'ENTRY INTERFACE';
    if (h > 0.62) return 'PEAK HEATING · COMMS BLACKOUT';
    if (s < 0.36) return 'PLASMA ENTRY';
    if (s < 0.66) return 'HYPERSONIC GLIDE';
    if (s < 0.82) return 'TRANSONIC';
    return 'SUBSONIC APPROACH';
  }
  /** Advance; cmd carries pilot input (yaw for crossrange, lift for bank). Returns true when finished. */
  update(dt, cmd) {
    if (this.done) return true;
    const ship = this.player, ph = ship.physics, P = this.P;
    const sdt = dt * this.warp;
    this.t += sdt;
    const s = this.s;
    const speed = sample(P.keys, s, 2) / 8;                                          // u/s
    // crossrange steering: yaw input banks the ship and drifts the heading a little
    const bank = clamp(-cmd.yaw, -1, 1);
    this.crossrange = clamp(this.crossrange + bank * 0.02 * sdt, -0.5, 0.5);
    this.heading += bank * 0.012 * sdt;
    const dir = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    this.pos.addScaledVector(dir, speed * sdt);
    let alt = this.sphereY(this.pos.x, this.pos.z, sample(P.keys, s, 1) * KM);   // altitude above the true sphere, in the local frame
    const g = this.groundAt(this.pos.x, this.pos.z);
    // blend the last stretch onto the local terrain (arrive ~1400 u above the ground, or start from it on ascent)
    if (this.mode === 'entry') alt = Math.max(alt, g + 1400 * (s > 0.85 ? 1 : 0.6));
    else alt = Math.max(alt, g + 300 + s * 4000);
    const vy = (alt - ph.pos.y) / Math.max(sdt, 1e-4);
    ph.pos.set(this.pos.x, alt, this.pos.z);
    ph.vel.copy(dir).multiplyScalar(speed); ph.vel.y = clamp(vy, -2000, 2000);
    ph.speed = ph.vel.length();
    // attitude: nose high through the plasma (belly to the flow), level for the approach; pointed up on ascent
    const aoa = this.mode === 'ascent' ? 0.18 + Math.exp(-(((s - 0.3) / 0.25) ** 2)) * 0.2 : this.airless ? 0.08 : 0.42 * Math.min(1, this.heat(s) * 1.6 + (s < 0.6 ? 0.5 : 0)) * (1 - Math.max(0, s - 0.75) * 4);
    ph.yaw = this.heading; ph.pitch = Math.max(0, aoa); ph.roll = bank * 0.45;
    ph.fwd.set(-Math.sin(ph.yaw) * Math.cos(ph.pitch), Math.sin(ph.pitch), -Math.cos(ph.yaw) * Math.cos(ph.pitch));
    ph.euler.set(ph.pitch, ph.yaw, ph.roll); ph.obj.quaternion.setFromEuler(ph.euler); ph.obj.updateMatrixWorld(true);
    ph.throttle = this.mode === 'ascent' ? 1 : this.airless ? (s > 0.25 ? 1 : 0.1) : s > 0.8 ? 0.6 : 0.05;
    ship.updateHitSpheres();
    // effects
    const h = this.heat(s);
    this.h = h;
    const flowLocal = ph.vel.clone().normalize().applyQuaternion(ph.obj.quaternion.clone().invert());
    if (this.sheath) {
      this.sheath.material.uniforms.uHeat.value = h; this.sheath.material.uniforms.uTime.value += dt; this.sheath.material.uniforms.uFlow.value.copy(flowLocal).negate();   // air streams opposite the motion
      this.sheath.visible = h > 0.02;
      this.wake.material.uniforms.uHeat.value = h; this.wake.material.uniforms.uTime.value += dt;
      this.wake.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), flowLocal.clone().negate());   // trail behind
      this.wake.visible = h > 0.02;
    }
    if (h > 0.05) {       // incandescent shedding off the hull
      const n = Math.ceil(h * 14);
      for (let i = 0; i < n; i++) {
        const hs = ship.hitWorld[(Math.random() * ship.hitWorld.length) | 0];
        const p = hs.c.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(hs.r * 1.6));
        const v = ph.vel.clone().multiplyScalar(0.55 + Math.random() * 0.2);
        const pink = Math.random() < 0.4;
        this.fx.spawn(p, v.x, v.y, v.z, 0.5 + Math.random() * 0.6, 10 + h * 18, 2, 1, pink ? 0.4 : 0.6 + Math.random() * 0.3, pink ? 0.6 : 0.2, 0.4);
      }
    }
    if ((this.airless && s > 0.25) || this.mode === 'ascent') {      // engine plume (retrograde on powered descent)
      for (const nz of ship.model.nozzleLocal) {
        const p = nz.clone(); ship.model.root.localToWorld(p);
        const back = this.mode === 'ascent' ? ph.fwd.clone().multiplyScalar(-260) : ph.fwd.clone().multiplyScalar(-180);
        this.fx.spawn(p, ph.vel.x + back.x, ph.vel.y + back.y, ph.vel.z + back.z, 0.35, 16, 4, 1, 0.75, 0.45, 0.5);
      }
    }
    // camera: buffeting through peak heating and the transonic shake
    const trans = this.mode === 'entry' && !this.airless ? Math.exp(-(((s - 0.72) / 0.05) ** 2)) : 0;
    this.rig.shake = Math.max(this.rig.shake, h * 2.6 + trans * 3 + (this.mode === 'ascent' ? 0.8 + h * 4 : 0));
    // one-off moments
    const once = (id, cond, fn) => { if (cond && !this.events.has(id)) { this.events.add(id); fn(); } };
    once('blackout', this.mode === 'entry' && h > 0.62, () => this.hud.toast('COMMS BLACKOUT · PLASMA SHEATH', 3));
    once('aos', this.mode === 'entry' && this.events.has('blackout') && h < 0.5 && s > 0.4, () => this.hud.toast('SIGNAL REACQUIRED', 2));
    once('boom', trans > 0.9, () => { this.hud.toast('SUBSONIC · SONIC BOOM', 2); this.rig.shake = 7; });
    once('clouds', this.mode === 'entry' && s > 0.93, () => this.hud.toast('BREAKING THROUGH THE CLOUD DECK', 2));
    if (s >= 1) { this.finish(); return true; }
    return false;
  }
  /** Floating-origin shift (see SectorWorld.rebase). */
  rebase(T) {
    T.point(this.pos); if (this.target) T.point(this.target); T.point(this.start);
    const f = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading)); T.dir(f); this.heading = Math.atan2(-f.x, -f.z);
  }
  /** Telemetry for the HUD. */
  telemetry() {
    const s = this.s, ph = this.player.physics, sp = ph.speed * 8;
    const left = Math.max(0, this.P.T - this.t);
    return {
      phase: this.phase(s), alt: ph.pos.y * 8 / 1000, speed: sp, mach: this.P.sound ? sp / this.P.sound : 0,
      temp: Math.round(20 + (this.h || 0) * 1630), g: this.mode === 'ascent' ? 1.2 + s * 2.2 : this.airless ? (s > 0.25 ? 1.4 + s * 0.8 : 0.05) : 0.4 + (this.h || 0) * 4.6, left, warp: this.warp, s,
    };
  }
  finish() {
    this.done = true;
    if (this.sheath) { this.player.model.root.remove(this.sheath, this.wake); this.sheath.geometry.dispose(); this.sheath.material.dispose(); this.wake.geometry.dispose(); this.wake.material.dispose(); }
    const ph = this.player.physics;
    ph.pitch = 0; ph.roll = 0; ph.vel.y = 0;
    if (this.onDone) this.onDone();
  }
}
