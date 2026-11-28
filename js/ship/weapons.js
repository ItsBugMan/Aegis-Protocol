import * as THREE from 'three';
import { clamp, approach } from '../core/utils.js';
import { WEAPONS } from '../config/weapons.js';

const _v = new THREE.Vector3(), _mz = new THREE.Vector3(), _dir = new THREE.Vector3(), _start = new THREE.Vector3();

/**
 * Per-ship weapon controller: turret tracking, primary volleys + heat, broadside salvos,
 * guided launchers, WEP-overcharge railgun and automatic point defense.
 * Same code drives the player and AI ships; projectiles are spawned through CombatManager.
 */
export class WeaponSystem {
  constructor(ship, combat) {
    this.ship = ship; this.combat = combat;
    const w = ship.bp.weapons;
    const primaryId = (ship.loadout && ship.loadout.primary) || w.primary;
    this.primary = primaryId ? WEAPONS[primaryId] : null;
    this.broadside = w.broadside ? WEAPONS[w.broadside] : null;
    this.launcher = w.launcher ? WEAPONS[w.launcher] : null;
    this.pd = w.pointDefense ? WEAPONS[w.pointDefense] : null;
    this.railScale = w.railScale ?? 1;
    this.on = {}; // optional callbacks: overheat, broadside, noArc, launch, noTarget, outOfRange, recoil
    this.reset();
  }
  reset() {
    this.cd = 0; this.heat = 0; this.overheated = false; this.brdReload = 0; this.railCd = 0;
    this.launchReload = 0; this.queue = []; this.bearingCount = 0; this.pdCd = 0;
  }
  emit(name, arg) { if (this.on[name]) this.on[name](arg); }

  aimTurret(t, aim, rate, dt) {
    _v.copy(aim); t.group.worldToLocal(_v);
    const yawT = Math.atan2(-_v.x, -_v.z);
    const pitchT = Math.atan2(_v.y - t.pivotY, Math.hypot(_v.x, _v.z));
    t.inArc = Math.abs(yawT) <= t.arc;
    t.yaw = approach(t.yaw, clamp(yawT, -t.arc, t.arc), rate * dt);
    t.pitch = approach(t.pitch, clamp(pitchT, t.minPitch, t.maxPitch), rate * 0.7 * dt);
    t.yawNode.rotation.y = t.yaw; t.pitchNode.rotation.x = t.pitch;
    t.bearing = t.inArc && Math.abs(yawT - t.yaw) < 0.05 && Math.abs(pitchT - t.pitch) < 0.09;
  }
  /** Next barrel's world muzzle position into `out`; returns barrel world direction. */
  muzzle(t, out) {
    t.group.updateMatrixWorld(true);
    const m = t.muzzles[t.barrel]; t.barrel = (t.barrel + 1) % t.muzzles.length;
    m.getWorldPosition(out);
    return t.pitchNode.getWorldDirection(_dir).negate();
  }
  spread(d, s) { d.x += (Math.random() - 0.5) * s * 2; d.y += (Math.random() - 0.5) * s * 2; d.z += (Math.random() - 0.5) * s * 2; return d.normalize(); }

  /** Effective reach of the primary weapon in world units. */
  primaryRange() {
    const P = this.primary; if (!P) return 0;
    return P.kind === 'beam' ? P.range * this.ship.mods.boltSpeed : P.speed * P.life * this.ship.mods.boltSpeed * 0.95;
  }
  /** Firing anything drops a cloak. */
  reveal() { if (this.ship.mods.cloaked) { this.ship.removeEffect('cloak'); this.emit('decloak'); } }
  /** Queue a guided salvo from the launchers (used by modules). Returns false if the hull has none. */
  salvo(def, target, count) {
    const L = this.ship.model.launchers; if (!L.length) return false;
    for (let i = 0; i < count; i++) this.queue.push({ launcher: L[i % L.length], at: i * def.gap, def, target });
    return true;
  }
  update(dt, cmd) {
    const ship = this.ship, model = ship.model, mods = ship.mods, mul = ship.power.m.wep * mods.dmgOut, aim = cmd.aimPoint;
    const P = this.primary, BR = this.broadside;
    this.bearingCount = 0;
    if (P) for (const t of model.primary) { this.aimTurret(t, aim, P.slew * (0.7 + 0.3 * mul), dt); if (t.bearing) this.bearingCount++; }
    if (BR) for (const t of model.broadside) this.aimTurret(t, aim, BR.slew, dt);

    this.cd -= dt; this.railCd -= dt;
    this.brdReload = Math.max(0, this.brdReload - dt * ship.power.m.wep * mods.brdReloadMul);
    this.launchReload = Math.max(0, this.launchReload - dt);
    if (P) {
      this.heat = Math.max(0, this.heat - P.heatRecover * mul * dt);
      if (this.overheated && this.heat <= P.overheatResume) this.overheated = false;
    }

    // ---- primary / railgun
    this.beaming = false;
    if (cmd.fire && P && P.kind === 'beam' && ship.power.oc !== 'wep') {
      if (!this.overheated && this.bearingCount > 0) {
        this.reveal(); this.beaming = true;
        for (const t of model.primary) {
          if (!t.bearing) continue;
          const d = this.muzzle(t, _mz);
          this.combat.fireBeam(ship, _mz, d, P.range * mods.boltSpeed, P.dps * mul * dt / Math.max(1, this.bearingCount * 0.5), P.width);
        }
        this.heat += P.heatPerSec * dt;
        if (this.heat >= 100) { this.heat = 100; this.overheated = true; this.emit('overheat'); }
      }
    } else if (cmd.fire && P) {
      if (ship.power.oc === 'wep') {
        if (this.railCd <= 0) { this.fireRail(aim); this.railCd = WEAPONS.railgun.interval; }
      } else if (!this.overheated && this.cd <= 0 && this.bearingCount > 0) {
        for (const t of model.primary) {
          if (!t.bearing) continue;
          for (let b = 0; b < P.burst; b++) this.queue.push({ t, at: b * P.burstGap, def: P });
        }
        this.cd = P.interval / mul;
        this.heat += P.heatPerVolley;
        if (this.heat >= 100) { this.heat = 100; this.overheated = true; this.emit('overheat'); }
      }
    }
    // ---- broadside salvo toward the side being aimed at
    if (cmd.broadside && BR && this.brdReload <= 0) {
      const side = cmd.aimDir.dot(ship.right) >= 0 ? 1 : -1;
      const guns = model.broadside.filter((t) => t.side === side && t.inArc);
      if (guns.length) {
        let delay = 0;
        for (const t of guns) for (let b = 0; b < t.muzzles.length; b++) { this.queue.push({ t, at: delay, def: BR }); delay += BR.stagger; }
        this.brdReload = BR.reload; this.emit('broadside', side);
      } else this.emit('noArc');
    }
    // ---- guided launcher
    if (cmd.launch && this.launcher && this.launchReload <= 0 && model.launchers.length) {
      const L = this.launcher, tgt = cmd.target;
      if (!tgt || !tgt.alive) this.emit('noTarget');
      else {
        const d = tgt.pos.distanceTo(ship.pos);
        if (d > L.maxRange || d < L.minRange) this.emit('outOfRange', d);
        else {
          for (let i = 0; i < L.count; i++) this.queue.push({ launcher: model.launchers[i % model.launchers.length], at: i * L.gap, def: L, target: tgt });
          this.launchReload = L.reload; this.emit('launch', tgt);
        }
      }
    }
    // ---- process queued shots (bursts, staggered salvos, missile ripples)
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i]; q.at -= dt;
      if (q.at > 0) continue;
      this.queue.splice(i, 1);
      if (q.launcher) {
        q.launcher.getWorldPosition(_mz);
        q.launcher.getWorldDirection(_dir).negate();
        this.reveal();
        this.combat.launchMissile(ship, _mz, _dir, q.def, q.target, mods.dmgOut);
        continue;
      }
      const d = this.spread(this.muzzle(q.t, _mz), q.def.spread);
      this.reveal();
      this.combat.fireBolt(ship, q.def.style, _mz, d, q.def.speed * mods.boltSpeed, q.def.life, q.def.damage * mul, q.def.splash || 0);
      this.emit('recoil', q.def === BR ? 1.4 : 0.6);
    }
    // ---- point defense vs incoming missiles
    if (this.pd) {
      this.pdCd -= dt;
      if (this.pdCd <= 0 && !mods.cloaked) {
        const m = this.combat.nearestHostileMissile(ship, this.pd.range * mods.pdRange);
        if (m) {
          this.pdCd = this.pd.interval / mods.pdRate;
          const turrets = model.broadside.length ? model.broadside : model.primary;
          let best = null, bd = Infinity;
          for (const t of turrets) { t.group.getWorldPosition(_v); const dd = _v.distanceToSquared(m.pos); if (dd < bd) { bd = dd; best = t; } }
          best.group.getWorldPosition(_start); _start.addScaledVector(ship.physics.up, 3);
          const tt = _start.distanceTo(m.pos) / this.pd.speed;
          _dir.copy(m.vel).sub(ship.vel).multiplyScalar(tt).add(m.pos).sub(_start).normalize();
          this.combat.fireBolt(ship, 'tracer', _start, this.spread(_dir, this.pd.spread), this.pd.speed, this.pd.life, this.pd.damage);
        } else this.pdCd = 0.1;
      }
    }
  }
  fireRail(aim) {
    const ship = this.ship, R = WEAPONS.railgun;
    _start.copy(ship.model.prowLocal); ship.model.root.localToWorld(_start);
    _dir.copy(aim).sub(_start).normalize();
    this.reveal();
    this.combat.fireRail(ship, _start, _dir, R.range * ship.mods.boltSpeed, R.damage * this.railScale * ship.power.m.wep * ship.mods.dmgOut);
    this.emit('recoil', 4);
  }
}
