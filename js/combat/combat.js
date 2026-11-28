import * as THREE from 'three';
import { segSphere, AXIS_Y } from '../core/utils.js';
import { BoltPool } from '../core/pools.js';
import { MissileSystem } from './missiles.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _end = new THREE.Vector3(), _hit = new THREE.Vector3(), _q = new THREE.Quaternion();

/** Muzzle / impact particle colors per team + projectile style. */
export const STYLE_FX = {
  0: { light: [1, 0.6, 0.25], heavy: [0.75, 0.45, 1], rail: [0.4, 0.9, 1] },
  1: { light: [0.4, 1, 0.45], heavy: [1, 0.3, 0.3], rail: [1, 0.6, 0.3] },
};

/**
 * Owns every ship and projectile, resolves hits, ship-ship collisions and death sequences.
 * Events: 'hit' {ship, owner, res, point, kind}, 'kill' {ship, owner}, 'removed' {ship}.
 */
export class CombatManager {
  constructor(scene, fx) {
    this.scene = scene; this.fx = fx; this.ships = []; this.listeners = [];
    this.pools = {
      0: { light: new BoltPool(320, 0xfff2d8, 0xff6a20, 6), heavy: new BoltPool(160, 0xf4e6ff, 0x9a5cff, 8, 1.2) },
      1: { light: new BoltPool(320, 0xeaffe0, 0x3dff62, 6), heavy: new BoltPool(160, 0xffe6e6, 0xff2a3a, 8, 1.2) },
    };
    for (const t of [0, 1]) { this.pools[t].light.addTo(scene); this.pools[t].heavy.addTo(scene); }
    this.missiles = new MissileSystem(scene, fx);
    this.beams = [];
    for (let i = 0; i < 6; i++) {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); geo.translate(0, 0.5, 0);
      const mk = () => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const core = mk(), halo = mk();
      core.visible = halo.visible = false; core.frustumCulled = halo.frustumCulled = false;
      scene.add(core, halo); this.beams.push({ core, halo, t: 0, len: 0 });
    }
    this._boltTest = (b, prev) => this.boltTest(b, prev);
    // module link beams (repair beam, shield tether) — drawn on demand each frame
    this.links = []; this.linksUsed = 0;
  }
  drawLink(a, b, kind) {
    let L = this.links[this.linksUsed];
    if (!L) {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true); geo.translate(0, 0.5, 0);
      L = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      L.frustumCulled = false; this.scene.add(L); this.links.push(L);
    }
    this.linksUsed++;
    const c = kind === 'heal' ? [0.3, 1, 0.5] : [0.4, 0.75, 1];
    L.material.color.setRGB(c[0], c[1], c[2]);
    L.material.opacity = 0.55 + Math.sin(performance.now() * 0.02) * 0.25;
    _v.subVectors(b.pos, a.pos); const len = _v.length();
    L.position.copy(a.pos); L.quaternion.setFromUnitVectors(AXIS_Y, _v.divideScalar(len || 1));
    L.scale.set(2.5, len, 2.5); L.visible = true;
    if (Math.random() < 0.5) {
      const t = Math.random();
      _v2.copy(a.pos).lerp(b.pos, kind === 'drain' ? 1 - t * t : t * t);
      this.fx.spawn(_v2, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, 0.5, 10, 4, c[0], c[1], c[2], 1);
    }
  }
  on(fn) { this.listeners.push(fn); }
  emit(type, e) { for (const f of this.listeners) f(type, e); }

  addShip(s) { this.ships.push(s); return s; }
  /** Nearest visible hostile. Cloaked ships are only detected inside 300 units. */
  nearestHostile(ship, maxDist = Infinity) {
    let best = null, bd = maxDist * maxDist;
    for (const s of this.ships) {
      if (!s.alive || s.team === ship.team) continue;
      const d = s.pos.distanceToSquared(ship.pos);
      if (s.mods.cloaked && d > 300 * 300) continue;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  hostileCount(team) { let n = 0; for (const s of this.ships) if (s.alive && s.team !== team) n++; return n; }
  nearestHostileMissile(ship, range) {
    let best = null, bd = range * range;
    for (const m of this.missiles.items) {
      if (!m.alive || m.team === ship.team) continue;
      const d = m.pos.distanceToSquared(ship.pos); if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  incomingMissiles(ship, range) {
    let n = 0;
    for (const m of this.missiles.items) if (m.alive && m.target === ship && m.pos.distanceToSquared(ship.pos) < range * range) n++;
    return n;
  }

  // ---------------- spawning
  fireBolt(owner, style, pos, dir, speed, life, damage) {
    this.pools[owner.team][style].fire(owner, pos, dir, speed, owner.vel, life, damage);
    const c = STYLE_FX[owner.team][style];
    this.fx.burst(pos, style === 'heavy' ? 8 : 4, style === 'heavy' ? 40 : 30, style === 'heavy' ? 0.25 : 0.18,
      style === 'heavy' ? 8 : 6, style === 'heavy' ? 20 : 14, c[0], c[1], c[2], owner.vel, 4);
  }
  launchMissile(owner, pos, dir, def, target, dmgMul = 1) { this.missiles.launch(owner, pos, dir, def, target, dmgMul); }
  fireRail(owner, start, dir, range, damage) {
    _end.copy(start).addScaledVector(dir, range);
    for (const s of this.ships) {
      if (!s.alive || s.team === owner.team || !segSphere(start, _end, s.pos, s.boundR)) continue;
      for (const h of s.hitWorld) {
        if (segSphere(start, _end, h.c, h.r * 1.1)) {
          _hit.copy(start).sub(h.c).normalize().multiplyScalar(h.r).add(h.c);
          this.applyHit(s, damage, _hit, owner, 'rail'); break;
        }
      }
    }
    for (const m of this.missiles.items) if (m.alive && m.team !== owner.team && segSphere(start, _end, m.pos, m.def.radius + 4)) this.missiles.kill(m);
    const c = STYLE_FX[owner.team].rail;
    const b = this.beams.find((x) => x.t <= 0) || this.beams[0];
    b.t = 0.45; b.len = range; b.core.visible = b.halo.visible = true;
    b.core.material.color.setRGB(1, 1, 1); b.halo.material.color.setRGB(c[0], c[1], c[2]);
    _q.setFromUnitVectors(AXIS_Y, dir);
    for (const m of [b.core, b.halo]) { m.position.copy(start); m.quaternion.copy(_q); }
    for (let i = 0; i < 40; i++) {
      _v.copy(start).addScaledVector(dir, Math.random() * 1500);
      this.fx.spawn(_v, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.6, 10, 2, c[0], c[1], c[2], 1);
    }
    this.fx.burst(start, 30, 80, 0.4, 14, 30, c[0], c[1], c[2], owner.vel, 3);
  }

  // ---------------- hit resolution
  /** Segment test against hostile ships' hit spheres. Writes the impact point to outPoint. */
  hitTestShips(team, p0, p1, pad, outPoint) {
    for (const s of this.ships) {
      if (!s.alive || s.team === team) continue;
      if (!segSphere(p0, p1, s.pos, s.boundR + pad)) continue;
      for (const h of s.hitWorld) {
        if (segSphere(p0, p1, h.c, h.r + pad)) {
          outPoint.copy(p0).sub(h.c).normalize().multiplyScalar(h.r).add(h.c);
          return s;
        }
      }
    }
    return null;
  }
  boltTest(b, prev) {
    const s = this.hitTestShips(b.team, prev, b.pos, 0, _hit);
    if (s) { this.applyHit(s, b.damage, _hit, b.owner, 'bolt', b); return true; }
    for (const m of this.missiles.items) {
      if (m.alive && m.team !== b.team && segSphere(prev, b.pos, m.pos, m.def.radius + 3)) { this.missiles.kill(m); return true; }
    }
    return false;
  }
  applyHit(ship, damage, point, owner, kind, bolt = null) {
    if (!ship.alive) return;
    const res = ship.takeDamage(damage, point);
    const sc = ship.faction.shield;
    if (res.barrier) this.fx.burst(point, 12, 70, 0.4, 10, 22, 0.6, 0.95, 1, ship.vel, 2);
    else if (res.hullDmg <= 0) this.fx.burst(point, 8, 50, 0.35, 8, 18, sc[0], sc[1], sc[2], ship.vel, 2);
    if (res.hullDmg > 0) {
      this.fx.burst(point, 10, 70, 0.5, 8, 20, 1, 0.55, 0.2, ship.vel, 1.5);
      this.fx.burst(point, 6, 140, 0.5, 4, 3, 1, 0.85, 0.5, ship.vel, 0.6);
    }
    this.emit('hit', { ship, owner, res, point, kind, damage });
    if (ship.hull <= 0) this.kill(ship, owner);
  }
  kill(ship, owner) {
    if (!ship.alive) return;
    ship.alive = false; ship.dying = ship.bp.length > 150 ? 2.4 : 1.4; ship.dyingT = 0;
    ship.bubble.visible = false;
    this.emit('kill', { ship, owner });
  }

  // ---------------- per-frame
  update(dt) {
    for (const t of [0, 1]) { this.pools[t].light.update(dt, this._boltTest); this.pools[t].heavy.update(dt, this._boltTest); }
    this.missiles.update(dt, this);
    for (const b of this.beams) {
      if (b.t <= 0) continue;
      b.t -= dt; const k = Math.max(0, b.t / 0.45);
      b.core.material.opacity = k; b.halo.material.opacity = k * 0.5;
      b.core.scale.set(1.3 * k + 0.2, b.len, 1.3 * k + 0.2);
      const hw = 6 * (1.4 - k * 0.4); b.halo.scale.set(hw, b.len, hw);
      if (b.t <= 0) b.core.visible = b.halo.visible = false;
    }
    this.collisions(dt);
    this.deathSequences(dt);
    for (let i = this.linksUsed; i < this.links.length; i++) this.links[i].visible = false;
    this.linksUsed = 0;
  }
  collisions(dt) {
    const S = this.ships;
    for (let i = 0; i < S.length; i++) {
      const a = S[i]; if (!a.alive) continue;
      for (let j = i + 1; j < S.length; j++) {
        const b = S[j]; if (!b.alive) continue;
        const minD = (a.boundR + b.boundR) * 0.55;
        _v.subVectors(b.pos, a.pos); const d = _v.length();
        if (d >= minD || d < 1e-3) continue;
        _v.divideScalar(d);
        const ma = a.bp.massTons, mb = b.bp.massTons, wa = mb / (ma + mb), wb = ma / (ma + mb);
        const push = minD - d;
        a.pos.addScaledVector(_v, -push * wa); b.pos.addScaledVector(_v, push * wb);
        const rel = _v2.subVectors(b.vel, a.vel).dot(_v);
        if (rel < 0) {
          a.vel.addScaledVector(_v, rel * wa * 1.2); b.vel.addScaledVector(_v, -rel * wb * 1.2);
          const dmg = Math.min(400, -rel * 6);
          if (dmg > 10) {
            _hit.copy(a.pos).addScaledVector(_v, d * wa);
            this.applyHit(a, dmg * wa * 2, _hit, b, 'ram');
            this.applyHit(b, dmg * wb * 2, _hit, a, 'ram');
          }
        }
      }
    }
  }
  deathSequences(dt) {
    for (const s of this.ships) {
      if (s.alive || s.removed) continue;
      s.dyingT += dt;
      s.physics.pos.addScaledVector(s.vel, dt); s.vel.multiplyScalar(1 - 0.3 * dt);
      s.model.root.rotation.z += dt * 0.15; s.model.root.updateMatrixWorld(true); s.updateHitSpheres();
      const scale = s.bp.length / 60;
      if (Math.random() < dt * 9) {
        const h = s.hitWorld[(Math.random() * s.hitWorld.length) | 0];
        _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(h.r).add(h.c);
        this.fx.burst(_v, 16, 60 * Math.sqrt(scale), 0.7, 10 * Math.sqrt(scale), 30 * Math.sqrt(scale), 1, 0.55, 0.2, s.vel, 1.5);
      }
      if (s.dyingT >= s.dying) {
        this.fx.explosion(s.pos, Math.max(1, scale * 0.9), s.vel);
        s.model.root.visible = false; s.removed = true;
        this.emit('removed', { ship: s });
      }
    }
  }
  /** Remove dead non-player ships from the registry and free their GPU resources. */
  sweep() {
    for (let i = this.ships.length - 1; i >= 0; i--) {
      const s = this.ships[i];
      if (s.removed && !s.isPlayer) { s.dispose(); this.ships.splice(i, 1); }
    }
  }
  clearProjectiles() {
    for (const t of [0, 1]) { this.pools[t].light.clear(); this.pools[t].heavy.clear(); }
    this.missiles.clear();
  }
}
