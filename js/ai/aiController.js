import * as THREE from 'three';
import { clamp, wrapAngle, rr } from '../core/utils.js';

const _to = new THREE.Vector3(), _away = new THREE.Vector3();

/**
 * Ship AI. Produces the same command object the player's input produces, so AI ships use
 * the exact same flight model, power routing and weapons.
 *
 * States: approach → engage ⇄ retreat.
 * Styles: 'raider' (hit-and-run passes), 'skirmisher' (nose-in at medium range), 'brawler' (broadside orbit).
 */
export class AIController {
  constructor(ship, combat) {
    this.ship = ship; this.combat = combat; this.p = ship.bp.ai;
    this.state = 'approach'; this.stateT = 0; this.orbit = Math.random() < 0.5 ? 1 : -1;
    this.alt = rr(-140, 140); this.jitter = new THREE.Vector3(); this.jitterT = 0;
    this.routeT = rr(0, 1); this.retreatCd = 6; this.runOut = false; this.extending = false; this.flipT = rr(16, 26);
    this.cmd = {
      thrust: 0, yaw: 0, lift: 0, fire: false, broadside: false, launch: false,
      aimPoint: new THREE.Vector3(), aimDir: new THREE.Vector3(0, 0, -1), target: null,
    };
    const P = ship.weapons.primary;
    this.boltSpeed = P ? P.speed : 900;
    this.range = P ? P.speed * P.life * 0.85 : 1500;
  }
  setState(s) { this.state = s; this.stateT = 0; }

  /** Steer toward a point at a given throttle; returns the distance. */
  steerTo(point, thrust) {
    const s = this.ship, c = this.cmd;
    _to.subVectors(point, s.pos); const d = _to.length();
    c.yaw = clamp(-wrapAngle(Math.atan2(-_to.x, -_to.z) - s.physics.yaw) * 2.2, -1, 1);
    c.thrust = thrust; c.lift = clamp(_to.y / 150, -1, 1);
    c.fire = c.broadside = c.launch = false; c.target = null;
    c.aimPoint.copy(s.pos).addScaledVector(s.fwd, 1000); c.aimDir.copy(s.fwd);
    return d;
  }
  /** Ambient traffic: fly a waypoint list; onArrive decides what happens at each stop. */
  travel(dt) {
    const wp = this.waypoints[this.wpIndex || 0];
    if (!wp) return this.cmd;
    const d = this.steerTo(wp, 1);
    const cr = this.ship.cruise, off = Math.abs(this.cmd.yaw) / 2.2;   // heading error (rad)
    cr.target = wp;
    if (d > 5000 && cr.state === 'off' && off < 0.25 && !(this.combat.world && this.combat.world.terrain) && this.ship.physics.speed > 20) cr.toggle(this.combat);   // long legs on the cruise drive
    else if (cr.engaged && (d < 2200 + cr.speed * 1.5 || off > 0.6)) cr.drop('arrive');
    if (d < (this.arriveRadius || 600)) { this.wpIndex = (this.wpIndex || 0) + 1; if (this.onArrive) this.onArrive(this); }
    return this.cmd;
  }
  /** Fighters with nothing to shoot circle their carrier. */
  orbitHome(dt) {
    const h = this.home; this.orbitA = (this.orbitA ?? Math.random() * 6) + dt * 0.5;
    const r = h.boundR + 180;
    _away.set(Math.cos(this.orbitA) * r, 40 + Math.sin(this.orbitA * 2) * 30, Math.sin(this.orbitA) * r).add(h.pos);
    this.steerTo(_away, 0.8);
    return this.cmd;
  }
  /** Escort formation flight on the leader's quarter. */
  formation(dt) {
    const s = this.ship, c = this.cmd, L = this.leader;
    c.fire = c.broadside = c.launch = false; c.target = null;
    if (!L.alive) { c.thrust = 0; c.yaw = 0; c.lift = 0; return c; }
    _to.subVectors(this.escort.slotOffset(s.wingIndex, s), s.pos);
    const d = _to.length();
    const desiredYaw = d > 220 ? Math.atan2(-_to.x, -_to.z) : L.physics.yaw;
    c.yaw = clamp(-wrapAngle(desiredYaw - s.physics.yaw) * 2.2, -1, 1);
    c.thrust = d > 220 ? clamp(d / 600, 0.35, 1) : clamp(L.physics.throttle + _to.dot(s.fwd) / 300, -0.4, 1);
    c.lift = clamp(_to.y / 100, -1, 1);
    c.aimPoint.copy(s.pos).addScaledVector(s.fwd, 1000); c.aimDir.copy(s.fwd);
    this.routeT -= dt;
    if (this.routeT <= 0) { this.routeT = 2; const want = d > 1500 ? 'eng' : null; if (want && s.power.focus !== want) s.power.route(want); else if (!want && s.power.focus) s.power.route('bal'); }
    return c;
  }
  /** Non-combatants run from the nearest threat at full throttle and route power to engines/shields. */
  flee(dt, tgt, dist) {
    const s = this.ship, c = this.cmd;
    const desiredYaw = Math.atan2(_to.x, _to.z) + 0.4 * this.orbit;
    c.yaw = clamp(-wrapAngle(desiredYaw - s.physics.yaw) * 2, -1, 1);
    c.thrust = 1; c.lift = clamp((s.pos.y - tgt.pos.y) / 300, -0.5, 0.5);
    c.aimPoint.copy(tgt.pos); c.aimDir.copy(_to).normalize();
    this.routeT -= dt;
    if (this.routeT <= 0) { this.routeT = 3; const want = dist < 1200 ? 'shd' : 'eng'; if (s.power.focus !== want) s.power.route(want); }
    return c;
  }
  update(dt) {
    const c = this.think(dt);
    if (this.combat.world && this.combat.world.terrain && !this.ship.bp.static) this.avoidGround(c);
    return c;
  }
  /** Planet surfaces: look ahead along the flight path and climb before terrain or buildings get close. */
  avoidGround(c) {
    const s = this.ship, W = this.combat.world, clear = s.boundR * 0.7 + 140;
    let g = W.groundAt(s.pos.x, s.pos.z);
    for (const t of [1.5, 3, 5]) g = Math.max(g, W.groundAt(s.pos.x + s.vel.x * t, s.pos.z + s.vel.z * t) - 30 * t);
    const agl = s.pos.y - g;
    if (agl < clear) { c.lift = 1; if (agl < clear * 0.5) c.thrust = Math.min(c.thrust, 0.35); }
    else if (agl > 3200 && c.lift > 0) c.lift = -0.4;    // don't wander off into the stratosphere
  }
  /** Ground emplacement: never moves, slews its guns onto the nearest threat in reach. */
  turret(dt, tgt, dist) {
    const s = this.ship, c = this.cmd;
    c.thrust = 0; c.yaw = 0; c.lift = 0;
    this.aim(dt, tgt, dist);
    const inRange = dist < Math.min(this.range, this.p.engageRange);
    c.fire = inRange; c.launch = inRange && dist > 300 && Math.random() < dt * 0.5;
    s.lockTarget = inRange ? tgt : null;
    if (s.power.focus !== 'wep') s.power.route('wep');
    return c;
  }
  aim(dt, tgt, dist) {
    const s = this.ship, p = this.p, c = this.cmd;
    this.jitterT -= dt;
    if (this.jitterT <= 0) { this.jitterT = 0.6; this.jitter.set(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(dist * p.inaccuracy * s.mods.accuracy); }
    let t = dist / this.boltSpeed;
    c.aimPoint.copy(tgt.vel).sub(s.vel).multiplyScalar(t).add(tgt.pos);
    t = c.aimPoint.distanceTo(s.pos) / this.boltSpeed;
    c.aimPoint.copy(tgt.vel).sub(s.vel).multiplyScalar(t).add(tgt.pos).add(this.jitter);
    c.aimDir.subVectors(c.aimPoint, s.pos).normalize();
  }
  think(dt) {
    const s = this.ship, p = this.p, c = this.cmd;
    this.stateT += dt; this.retreatCd -= dt;
    let tgt;
    if (this.leader) {              // hired wingman: fight under orders, otherwise hold formation
      tgt = this.leader.alive ? this.escort.pickTarget(this) : null;
      if (!tgt || s.pos.distanceTo(this.leader.pos) > 4500) return this.formation(dt);
    } else if (this.home && this.home.alive) {   // carrier fighters: carrier's target, else nearby threats, else circle home
      const L = this.home.lockTarget;
      tgt = L && L.alive && this.combat.hostile(L, s) && L.pos.distanceTo(this.home.pos) < 5000 ? L : this.combat.nearestHostile(this.home, 3500);
      if (!tgt) return this.orbitHome(dt);
    } else {
      tgt = this.combat.nearestHostile(s);
      if (tgt && this.leash && tgt.pos.distanceTo(s.pos) > this.leash) tgt = null;
    }
    c.target = tgt; c.fire = c.broadside = c.launch = false;
    if (!tgt && this.waypoints) return this.travel(dt);
    if (!tgt && p.style === 'turret') { c.fire = c.launch = false; c.thrust = 0; s.lockTarget = null; return c; }
    if (!tgt) { c.thrust = 0.2; c.yaw = 0; c.lift = 0; c.aimPoint.copy(s.pos).addScaledVector(s.fwd, 1000); c.aimDir.copy(s.fwd); return c; }

    _to.subVectors(tgt.pos, s.pos);
    const dist = _to.length() || 1;
    if (p.style === 'turret') return this.turret(dt, tgt, dist);
    if (p.style === 'civilian') return dist > 3000 && this.waypoints ? this.travel(dt) : this.flee(dt, tgt, dist);
    if (p.launches && s.modules.slots.length) {   // carriers keep their squadrons in the air
      this.launchT = (this.launchT ?? 3) - dt;
      if (this.launchT <= 0 && dist < 3200) { this.launchT = 14; const i = s.modules.slots.findIndex((x) => x.id === 'launchFighters'); if (i >= 0) s.modules.activate(i); }
    }
    const minShield = s.shields.minFrac();

    // ---- state transitions
    if (this.state !== 'retreat' && this.retreatCd <= 0 &&
        ((minShield < p.retreatShield && s.hullFrac < 0.85) || (s.hullFrac < 0.25 && Math.random() < dt * 0.4))) {
      this.setState('retreat'); this.retreatCd = 22;
    }
    if (this.state === 'approach' && dist < p.engageRange) this.setState('engage');
    else if (this.state === 'engage' && dist > p.engageRange * 1.6) this.setState('approach');
    else if (this.state === 'retreat' && this.stateT > p.retreatTime) this.setState('engage');

    // ---- desired heading relative to the bearing to the target
    let angle = 0, thrust = 1;
    if (this.state === 'retreat') { angle = (Math.PI - 0.5) * this.orbit; }
    else if (this.state === 'engage') {
      if (p.style === 'raider') {
        if (!this.runOut && dist < p.prefRange * 0.35) this.runOut = true;
        if (this.runOut && dist > p.prefRange * 1.3) this.runOut = false;
        angle = this.runOut ? (Math.PI - 0.6) * this.orbit : 0.12 * this.orbit;
      } else {
        // too close: break off and extend back out to preferred range before re-engaging
        if (!this.extending && dist < p.prefRange * 0.5) this.extending = true;
        if (this.extending && dist > p.prefRange * 0.95) this.extending = false;
        if (this.extending) { angle = (Math.PI - 0.35) * this.orbit; thrust = 1; }
        else {
          const rangeErr = (dist - p.prefRange) / p.prefRange; // + = too far
          angle = this.orbit * clamp(p.attackAngle - rangeErr * 1.2, 0.05, 2.4);
          thrust = clamp(0.55 + Math.abs(rangeErr), 0.4, 1);
        }
      }
      this.flipT -= dt;
      if (this.flipT <= 0) { this.orbit *= -1; this.flipT = rr(16, 26); }
    }
    let desiredYaw = Math.atan2(-_to.x, -_to.z) + angle;

    // ---- simple avoidance of other ships
    for (const o of this.combat.ships) {
      if (o === s || !o.alive) continue;
      _away.subVectors(s.pos, o.pos); const d = _away.length(); const r = (s.boundR + o.boundR) * 1.4;
      if (d < r && d > 1) {
        const awayYaw = Math.atan2(-_away.x, -_away.z);
        desiredYaw += wrapAngle(awayYaw - desiredYaw) * (1 - d / r) * 0.9;
      }
    }
    const err = wrapAngle(desiredYaw - s.physics.yaw);
    c.yaw = clamp(-err * 2.2, -1, 1);
    c.thrust = thrust * (Math.abs(err) > 1.6 ? 0.5 : 1);
    c.lift = clamp(((tgt.pos.y + this.alt) - s.pos.y) / 120, -1, 1);

    // ---- aim with target lead + per-ship inaccuracy
    this.aim(dt, tgt, dist);

    const inRange = dist < this.range;
    c.fire = inRange && (this.state !== 'retreat' || dist < this.range * 0.5);
    c.broadside = inRange && this.state === 'engage';
    c.launch = this.state !== 'retreat' && !s.mods.disrupted && Math.random() < dt * 0.6;
    s.lockTarget = tgt;

    // ---- power routing (with occasional overcharge)
    this.routeT -= dt;
    if (this.routeT <= 0) {
      this.routeT = 1.5 + Math.random();
      const want = this.state === 'approach' ? 'eng' : this.state === 'retreat' ? 'shd' : (minShield < 0.3 ? 'shd' : 'wep');
      const pw = s.power;
      if (pw.focus !== want && !pw.oc) pw.route(want);
      else if (pw.focus === want && pw.ocReady && !pw.pendingOC && Math.random() < p.ocChance) pw.route(want);
    }
    return c;
  }
}
