import * as THREE from 'three';
import { segSphere, AXIS_Y } from '../core/utils.js';
import { BoltPool } from '../core/pools.js';
import { MissileSystem } from './missiles.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _end = new THREE.Vector3(), _hit = new THREE.Vector3(), _q = new THREE.Quaternion();
const _ray = new THREE.Ray();

/**
 * Projectile looks per style: geometry stretch, HDR core/halo colours per team (bloom picks up values > 1),
 * muzzle/impact particle colour and whether the projectile leaves a trail.
 */
export const STYLES = {
  light:  { len: 6,   thick: 1,    max: 320, core: [[3, 2.4, 1.6], [2.2, 3, 2]],     halo: [[3, 1.1, 0.3], [0.4, 2.2, 0.6]], fx: [[1, 0.6, 0.25], [0.4, 1, 0.45]], flash: 12 },
  heavy:  { len: 8,   thick: 1.3,  max: 160, core: [[2.4, 2, 3.2], [3.2, 2.2, 2.2]], halo: [[1.6, 0.8, 3], [3, 0.4, 0.5]], fx: [[0.75, 0.45, 1], [1, 0.3, 0.3]], flash: 20 },
  pulse:  { len: 22,  thick: 0.45, max: 320, core: [[2.6, 4, 4.4], [4.4, 2.4, 4.2]], halo: [[0.4, 1.8, 3], [2.6, 0.3, 2]], fx: [[0.4, 0.9, 1], [1, 0.35, 0.9]], flash: 9 },
  plasma: { len: 1.6, thick: 3.2,  max: 120, core: [[3, 3.6, 4.4], [2.6, 4.4, 2.6]], halo: [[0.6, 1.4, 3.6], [0.5, 3, 0.8]], fx: [[0.5, 0.75, 1], [0.5, 1, 0.5]], flash: 24, trail: 'plasma' },
  tracer: { len: 12,  thick: 0.35, max: 420, core: [[4.4, 3.8, 2.4], [4.4, 3, 1.8]], halo: [[2, 1.2, 0.3], [2, 0.8, 0.2]], fx: [[1, 0.8, 0.45], [1, 0.7, 0.35]], flash: 8 },
  slug:   { len: 34,  thick: 0.4,  max: 120, core: [[4, 4.4, 4.8], [4.8, 4, 3.4]], halo: [[0.8, 1.4, 3], [2.6, 1.2, 0.4]], fx: [[0.6, 0.85, 1], [1, 0.7, 0.4]], flash: 16, trail: 'slug' },
};
/** Beam weapon colours per team: [core, halo] (HDR). */
const BEAM_COLORS = { laser: [[[3, 5, 6], [0.3, 1.2, 2.6]], [[6, 3, 4], [2.6, 0.2, 0.6]]] };
export const STYLE_FX = { 0: { rail: [0.4, 0.9, 1] }, 1: { rail: [1, 0.6, 0.3] } };
for (const k in STYLES) { STYLE_FX[0][k] = STYLES[k].fx[0]; STYLE_FX[1][k] = STYLES[k].fx[1]; }

function beamMesh(scene) {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); geo.translate(0, 0.5, 0);
  const mk = () => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const core = mk(), halo = mk();
  core.visible = halo.visible = false; core.frustumCulled = halo.frustumCulled = false;
  scene.add(core, halo);
  return { core, halo, t: 0, len: 0 };
}

/**
 * Owns every ship and projectile, resolves hits (ships, missiles, asteroids, structures),
 * ship-ship collisions and death sequences.
 * Events: 'hit' {ship, owner, res, point, kind}, 'kill' {ship, owner}, 'removed' {ship}.
 */
export class CombatManager {
  constructor(scene, fx, vfx) {
    this.scene = scene; this.fx = fx; this.vfx = vfx; this.ships = []; this.listeners = [];
    this.world = null; // SectorWorld (for environment collisions), set by main
    /** (sideA, sideB) → bool. Default: different sides are hostile; main plugs in galactic politics. */
    this.hostility = (a, b) => a !== b;
    this.pools = { 0: {}, 1: {} };
    this.missiles = new MissileSystem(scene, fx, vfx);
    this.rails = []; for (let i = 0; i < 6; i++) this.rails.push(beamMesh(scene));
    this.beamPool = []; this.beamsUsed = 0;
    this._boltTest = (b, prev) => this.boltTest(b, prev);
    this.links = []; this.linksUsed = 0;
  }
  pool(team, style) {
    let p = this.pools[team][style];
    if (!p) {
      const S = STYLES[style], c = S.core[team], h = S.halo[team];
      p = this.pools[team][style] = new BoltPool(S.max, new THREE.Color(c[0], c[1], c[2]), new THREE.Color(h[0], h[1], h[2]), S.len, S.thick);
      p.style = style; p.addTo(this.scene);
    }
    return p;
  }
  /** Module link beams (repair beam, shield tether), drawn on demand each frame. */
  drawLink(a, b, kind) {
    let L = this.links[this.linksUsed];
    if (!L) {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true); geo.translate(0, 0.5, 0);
      L = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      L.frustumCulled = false; this.scene.add(L); this.links.push(L);
    }
    this.linksUsed++;
    const c = kind === 'heal' ? [0.6, 3, 1.2] : [0.8, 1.8, 3];
    L.material.color.setRGB(c[0], c[1], c[2]);
    L.material.opacity = 0.55 + Math.sin(performance.now() * 0.02) * 0.25;
    _v.subVectors(b.pos, a.pos); const len = _v.length();
    L.position.copy(a.pos); L.quaternion.setFromUnitVectors(AXIS_Y, _v.divideScalar(len || 1));
    L.scale.set(2.5, len, 2.5); L.visible = true;
    if (Math.random() < 0.5) {
      const t = Math.random();
      _v2.copy(a.pos).lerp(b.pos, kind === 'drain' ? 1 - t * t : t * t);
      this.fx.spawn(_v2, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, 0.5, 10, 4, c[0] / 3, c[1] / 3, c[2] / 3, 1);
    }
  }
  on(fn) { this.listeners.push(fn); }
  emit(type, e) { for (const f of this.listeners) f(type, e); }

  addShip(s) { this.ships.push(s); return s; }
  /** Are these two ships (or owners) enemies? */
  hostile(a, b) { return a !== b && a.side !== b.side && this.hostility(a.side, b.side); }
  /** Nearest visible hostile. Cloaked ships are only detected inside 300 units. */
  nearestHostile(ship, maxDist = Infinity) {
    let best = null, bd = maxDist * maxDist;
    for (const s of this.ships) {
      if (!s.alive || s.inTransit || !this.hostile(s, ship)) continue;
      const d = s.pos.distanceToSquared(ship.pos);
      if (s.mods.cloaked && d > 300 * 300) continue;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  hostileCount(ship) { let n = 0; for (const s of this.ships) if (s.alive && this.hostile(s, ship)) n++; return n; }
  nearestHostileMissile(ship, range) {
    let best = null, bd = range * range;
    for (const m of this.missiles.items) {
      if (!m.alive || !this.hostile(m.owner, ship)) continue;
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
  fireBolt(owner, style, pos, dir, speed, life, damage, splash = 0) {
    const b = this.pool(owner.team, style).fire(owner, pos, dir, speed, owner.vel, life, damage);
    if (b) b.splash = splash;
    const S = STYLES[style], c = S.fx[owner.team];
    this.vfx.muzzle(pos, dir, c[0], c[1], c[2], S.flash);
  }
  launchMissile(owner, pos, dir, def, target, dmgMul = 1) { this.missiles.launch(owner, pos, dir, def, target, dmgMul); }
  /** Closest thing a ray hits: hostile ship, hostile missile, asteroid or structure. */
  trace(owner, origin, dir, range) {
    let best = range, ship = null, missile = null;
    _ray.origin.copy(origin); _ray.direction.copy(dir);
    for (const s of this.ships) {
      if (!s.alive || !this.hostile(s, owner)) continue;
      if (_ray.distanceSqToPoint(s.pos) > s.boundR * s.boundR) continue;
      for (const h of s.hitWorld) {
        _v.subVectors(h.c, origin); const along = _v.dot(dir);
        if (along < 0) continue;
        const d2 = _v.lengthSq() - along * along;
        if (d2 < h.r * h.r) { const t = along - Math.sqrt(h.r * h.r - d2); if (t < best) { best = Math.max(0, t); ship = s; missile = null; } }
      }
    }
    for (const m of this.missiles.items) {
      if (!m.alive || !this.hostile(m.owner, owner)) continue;
      _v.subVectors(m.pos, origin); const along = _v.dot(dir);
      if (along > 0 && along < best && _v.lengthSq() - along * along < (m.def.radius + 3) ** 2) { best = along; missile = m; ship = null; }
    }
    let env = false;
    if (this.world) { const t = this.world.collision.ray(origin, dir, best); if (t < best) { best = t; ship = null; missile = null; env = true; } }
    return { dist: best, ship, missile, env };
  }
  /** Continuous beam weapon tick: trace, damage, draw. */
  fireBeam(owner, origin, dir, range, damage, width = 1.2) {
    const r = this.trace(owner, origin, dir, range);
    _end.copy(origin).addScaledVector(dir, r.dist);
    if (r.ship) this.applyHit(r.ship, damage, _end, owner, 'beam');
    else if (r.missile) this.missiles.kill(r.missile);
    this.drawBeam(origin, _end, owner.team, width);
    const c = STYLE_FX[owner.team].pulse;
    if (Math.random() < 0.5) this.vfx.flash(origin, c[0] * 4, c[1] * 4, c[2] * 4, 8 * width, 0.06, 1.2);
    if (r.dist < range && Math.random() < 0.6) {
      if (r.ship) this.vfx.sparks(_end, 3, 120, c[0] * 4, c[1] * 4, c[2] * 4, r.ship.vel);
      else this.vfx.impact(_end, 'rock', 1, 1, 1, null, 0.6);
      this.vfx.flash(_end, c[0] * 4, c[1] * 4, c[2] * 4, 14 * width, 0.08, 1.4);
    }
    return r;
  }
  drawBeam(a, b, team, width) {
    let B = this.beamPool[this.beamsUsed];
    if (!B) { B = beamMesh(this.scene); this.beamPool.push(B); }
    this.beamsUsed++;
    const [core, halo] = BEAM_COLORS.laser[team];
    const flick = 0.85 + Math.random() * 0.3;
    B.core.material.color.setRGB(core[0], core[1], core[2]); B.halo.material.color.setRGB(halo[0], halo[1], halo[2]);
    B.core.material.opacity = 1; B.halo.material.opacity = 0.55 * flick;
    _v.subVectors(b, a); const len = _v.length();
    _q.setFromUnitVectors(AXIS_Y, _v.divideScalar(len || 1));
    for (const m of [B.core, B.halo]) { m.position.copy(a); m.quaternion.copy(_q); m.visible = true; }
    B.core.scale.set(width * 0.35 * flick, len, width * 0.35 * flick); B.halo.scale.set(width * 2.2 * flick, len, width * 2.2 * flick);
  }
  fireRail(owner, start, dir, range, damage) {
    const env = this.world ? this.world.collision.ray(start, dir, range) : Infinity;
    const reach = Math.min(range, env);
    _end.copy(start).addScaledVector(dir, reach);
    for (const s of this.ships) {
      if (!s.alive || !this.hostile(s, owner) || !segSphere(start, _end, s.pos, s.boundR)) continue;
      for (const h of s.hitWorld) {
        if (segSphere(start, _end, h.c, h.r * 1.1)) {
          _hit.copy(start).sub(h.c).normalize().multiplyScalar(h.r).add(h.c);
          this.applyHit(s, damage, _hit, owner, 'rail'); break;
        }
      }
    }
    for (const m of this.missiles.items) if (m.alive && this.hostile(m.owner, owner) && segSphere(start, _end, m.pos, m.def.radius + 4)) this.missiles.kill(m);
    const c = STYLE_FX[owner.team].rail;
    const b = this.rails.find((x) => x.t <= 0) || this.rails[0];
    b.t = 0.45; b.len = reach; b.core.visible = b.halo.visible = true;
    b.core.material.color.setRGB(5, 5, 5); b.halo.material.color.setRGB(c[0] * 3, c[1] * 3, c[2] * 3);
    _q.setFromUnitVectors(AXIS_Y, dir);
    for (const m of [b.core, b.halo]) { m.position.copy(start); m.quaternion.copy(_q); }
    for (let i = 0; i < 40; i++) {
      _v.copy(start).addScaledVector(dir, Math.random() * Math.min(1500, reach));
      this.fx.spawn(_v, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.6, 10, 2, c[0], c[1], c[2], 1);
    }
    this.vfx.flash(start, c[0] * 8, c[1] * 8, c[2] * 8, 60, 0.2, 2);
    this.vfx.sparks(start, 20, 200, c[0] * 4, c[1] * 4, c[2] * 4, owner.vel, dir, 0.3);
    this.vfx.light(start, c[0], c[1], c[2], 3e5, 0.3, 1200);
    if (env < range) this.vfx.impact(_end, 'rock', 1, 1, 1, null, 2);
  }

  // ---------------- hit resolution
  /** Segment test against hostile ships' hit spheres. Writes the impact point to outPoint. */
  hitTestShips(owner, p0, p1, pad, outPoint) {
    for (const s of this.ships) {
      if (!s.alive || !this.hostile(s, owner)) continue;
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
    const s = this.hitTestShips(b.owner, prev, b.pos, 0, _hit);
    if (s) {
      this.applyHit(s, b.damage, _hit, b.owner, 'bolt', b);
      if (b.splash) this.splash(_hit, b.splash, b.damage * 0.5, b.owner, s);
      return true;
    }
    for (const m of this.missiles.items) {
      if (m.alive && this.hostile(m.owner, b.owner) && segSphere(prev, b.pos, m.pos, m.def.radius + 3)) { this.missiles.kill(m); return true; }
    }
    if (this.world && this.world.collision.segment(prev, b.pos, 0, _hit)) {
      const c = STYLE_FX[b.team][b.style] || [1, 0.7, 0.4];
      this.vfx.impact(_hit, 'rock', c[0], c[1], c[2], null, b.splash ? 1.8 : 0.8);
      if (b.splash) this.splash(_hit, b.splash, b.damage * 0.5, b.owner, null);
      return true;
    }
    return false;
  }
  splash(point, radius, damage, owner, except) {
    const c = [0.6, 0.85, 1];
    this.vfx.flash(point, c[0] * 6, c[1] * 6, c[2] * 6, radius * 1.4, 0.3, 1.8);
    this.vfx.shockwave(point, radius * 1.6, c[0] * 2, c[1] * 2, c[2] * 2, 0.35);
    for (const s of this.ships) {
      if (!s.alive || s === except || !this.hostile(s, owner)) continue;
      if (s.pos.distanceTo(point) < radius + s.boundR * 0.6) { _v.copy(point); this.applyHit(s, damage, _v, owner, 'splash'); }
    }
  }
  applyHit(ship, damage, point, owner, kind, bolt = null) {
    if (!ship.alive) return;
    const res = ship.takeDamage(damage, point);
    const sc = ship.faction.shield, big = damage > 40 ? Math.min(3, damage / 40) : 1;
    if (kind !== 'beam' || Math.random() < 0.15) {
      if (res.barrier) this.vfx.impact(point, 'barrier', 0.6, 0.95, 1, ship.vel, big);
      else if (res.hullDmg <= 0) this.vfx.impact(point, 'shield', sc[0], sc[1], sc[2], ship.vel, big);
      if (res.hullDmg > 0) this.vfx.impact(point, 'hull', 1, 0.6, 0.3, ship.vel, big);
    }
    this.emit('hit', { ship, owner, res, point, kind, damage });
    if (ship.hull <= 0) this.kill(ship, owner);
  }
  kill(ship, owner) {
    if (!ship.alive) return;
    ship.alive = false; ship.dying = ship.bp.length > 150 ? 2.6 : 1.5; ship.dyingT = 0;
    ship.bubble.visible = false;
    ship.deathSpin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.5);
    this.vfx.explosion(ship.hitWorld[0].c, 0.6 + ship.bp.length / 250, ship.vel);
    this.emit('kill', { ship, owner });
  }

  // ---------------- per-frame
  update(dt) {
    for (const t of [0, 1]) for (const k in this.pools[t]) {
      const p = this.pools[t][k]; p.update(dt, this._boltTest);
      const trail = STYLES[k].trail;
      if (trail) for (const b of p.items) {
        if (!b.active) continue;
        const c = STYLES[k].fx[t];
        if (trail === 'plasma') this.fx.spawn(b.pos, 0, 0, 0, 0.35, 9, 2, c[0], c[1], c[2], 1);
        else if (Math.random() < 0.6) this.fx.spawn(b.pos, 0, 0, 0, 0.5, 4, 1, c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, 1);
      }
    }
    this.missiles.update(dt, this);
    for (const b of this.rails) {
      if (b.t <= 0) continue;
      b.t -= dt; const k = Math.max(0, b.t / 0.45);
      b.core.material.opacity = k; b.halo.material.opacity = k * 0.6;
      b.core.scale.set(1.3 * k + 0.2, b.len, 1.3 * k + 0.2);
      const hw = 6 * (1.4 - k * 0.4); b.halo.scale.set(hw, b.len, hw);
      if (b.t <= 0) b.core.visible = b.halo.visible = false;
    }
    this.collisions(dt);
    this.deathSequences(dt);
    for (let i = this.linksUsed; i < this.links.length; i++) this.links[i].visible = false;
    this.linksUsed = 0;
  }
  /** Beams are redrawn every frame they fire; hide the ones that didn't fire this frame. Call after ship updates. */
  endFrame() {
    for (let i = this.beamsUsed; i < this.beamPool.length; i++) { const B = this.beamPool[i]; B.core.visible = B.halo.visible = false; }
    this.beamsUsed = 0;
  }
  collisions(dt) {
    const S = this.ships;
    for (let i = 0; i < S.length; i++) {
      const a = S[i]; if (!a.alive) continue;
      for (let j = i + 1; j < S.length; j++) {
        const b = S[j]; if (!b.alive) continue;
        if ((a.ai && a.ai.home === b) || (b.ai && b.ai.home === a) || (a.ai && b.ai && a.ai.home && a.ai.home === b.ai.home)) continue; // squadrons launch through their own deck
        const minD = (a.boundR + b.boundR) * 0.55;
        _v.subVectors(b.pos, a.pos); const d = _v.length();
        if (d >= minD || d < 1e-3) continue;
        _v.divideScalar(d);
        const ma = a.bp.massTons, mb = b.bp.massTons, wa = a.bp.static ? 0 : b.bp.static ? 1 : mb / (ma + mb), wb = b.bp.static ? 0 : a.bp.static ? 1 : ma / (ma + mb);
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
  /** Burning, tumbling wreck with secondary explosions, then the main blast. */
  deathSequences(dt) {
    for (const s of this.ships) {
      if (s.alive || s.removed) continue;
      s.dyingT += dt;
      s.physics.pos.addScaledVector(s.vel, dt); s.vel.multiplyScalar(1 - 0.3 * dt);
      const r = s.model.root.rotation; r.x += s.deathSpin.x * dt; r.y += s.deathSpin.y * dt; r.z += s.deathSpin.z * dt;
      s.model.root.updateMatrixWorld(true); s.updateHitSpheres();
      const scale = s.bp.length / 60;
      if (Math.random() < dt * 7) {
        const h = s.hitWorld[(Math.random() * s.hitWorld.length) | 0];
        _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(h.r).add(h.c);
        this.vfx.explosion(_v, 0.35 + Math.random() * 0.35 * Math.sqrt(scale), s.vel);
      }
      if (Math.random() < dt * 25) {
        const h = s.hitWorld[(Math.random() * s.hitWorld.length) | 0];
        this.vfx.smoke(h.c, 1, 15, 30 * Math.sqrt(scale), 3, 0.1, 0.6, s.vel);
        this.fx.spawn(h.c, s.vel.x, s.vel.y + 8, s.vel.z, 0.6, 10, 24, 1, 0.45, 0.12, 0.8);
      }
      if (s.dyingT >= s.dying) {
        this.vfx.explosion(s.pos, Math.max(1, scale * 0.9), s.vel);
        for (const h of s.hitWorld) this.vfx.debrisBurst(h.c, 4, 90, 2 + h.r * 0.12, s.vel);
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
    for (const t of [0, 1]) for (const k in this.pools[t]) this.pools[t][k].clear();
    this.missiles.clear();
  }
}
