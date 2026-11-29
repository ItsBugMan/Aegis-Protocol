import * as THREE from 'three';
import { damp } from '../core/utils.js';
import { factionMaterials, cloakMaterial } from '../core/assets.js';
import { BLUEPRINTS } from '../config/blueprints.js';
import { FACTIONS } from '../config/factions.js';
import { GAME } from '../config/game.js';
import { buildShipModel } from './shipFactory.js';
import { ShipController } from './shipPhysics.js';
import { PowerSystem } from './powerSystem.js';
import { ShieldSystem, makeShieldBubble } from './shields.js';
import { WeaponSystem } from './weapons.js';
import { ModuleSystem } from './modules.js';
import { CruiseDrive } from './cruiseDrive.js';
import { EFFECTS, baseMods } from '../config/modules.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
let NEXT_ID = 1;

/** A ship entity: model + physics + power + shields + weapons + hull. Player and AI share this. */
export class Ship {
  constructor({ blueprint, faction, team, name, scene, combat, isPlayer = false, loadout = null, side = null }) {
    this.loadout = loadout;
    this.id = NEXT_ID++;
    this.bp = BLUEPRINTS[blueprint]; this.factionId = faction; this.faction = FACTIONS[faction];
    this.team = team; this.side = side || (isPlayer ? 'player' : faction); this.name = name || this.bp.short; this.isPlayer = isPlayer;
    this.scene = scene; this.combat = combat; this.fx = combat.fx;
    this.model = buildShipModel(this.bp.model, factionMaterials(faction), this.faction);
    scene.add(this.model.root);
    this.power = new PowerSystem(GAME.power);
    this.physics = new ShipController(this.bp.flight, this.model.root);
    this.shields = new ShieldSystem(this.bp.shields);
    this.bubble = makeShieldBubble(this.bp.bubble, this.faction.shield);
    this.model.root.add(this.bubble);
    this.weapons = new WeaponSystem(this, combat);
    this.hullMax = this.bp.hullHP; this.hull = this.hullMax;
    this.alive = true; this.dying = 0; this.removed = false; this.invulnerable = false;
    this.boundR = this.bp.length * 0.55;
    this.hitLocal = this.bp.hitSpheres.map(([z, y, r]) => ({ c: new THREE.Vector3(0, y, z), r }));
    this.hitWorld = this.hitLocal.map((h) => ({ c: new THREE.Vector3(), r: h.r }));
    this.exhaustAcc = 0; this.fireAcc = 0; this.t = Math.random() * 10; this.lastHit = 99;
    this.mods = baseMods(); this.effects = new Map(); this.cloakVisual = false;
    this.cruise = new CruiseDrive(this);
    this.lockTarget = null; // set each frame by the player's lock or the AI's target
    this.modules = new ModuleSystem(this, (loadout && loadout.modules) || this.bp.modules || [], { combat, fx: combat.fx, lock: () => (this.lockTarget && this.lockTarget.alive ? this.lockTarget : null) });
    this.updateHitSpheres();
  }
  // ---------------- status effects
  addEffect(id, t, data = {}) {
    const had = this.effects.has(id);
    this.effects.set(id, { t, data });
    if (!had && EFFECTS[id].start) EFFECTS[id].start(this, data);
  }
  removeEffect(id) {
    if (!this.effects.has(id)) return;
    this.effects.delete(id);
    if (EFFECTS[id].end) EFFECTS[id].end(this);
  }
  hasEffect(id) { return this.effects.has(id); }
  clearEffects() { for (const id of [...this.effects.keys()]) this.removeEffect(id); }
  updateEffects(dt) {
    const m = this.mods;
    m.speed = m.turn = m.dmgOut = m.dmgIn = m.boltSpeed = m.pdRate = m.pdRange = m.accuracy = m.brdReloadMul = 1;
    m.cloaked = m.anchored = m.marked = m.disrupted = false;
    for (const [id, e] of this.effects) {
      e.t -= dt;
      if (e.t <= 0) { this.removeEffect(id); continue; }
      const def = EFFECTS[id];
      if (def.apply) def.apply(m, e);
      if (def.tick) def.tick(this, e, dt);
    }
  }
  setCloak(on) {
    if (on === this.cloakVisual) return;
    this.cloakVisual = on;
    const mat = cloakMaterial();
    this.model.root.traverse((o) => {
      if (o === this.bubble) return;
      if (o.isMesh) {
        if (on) { o.userData.origMat = o.material; o.material = mat; }
        else if (o.userData.origMat) { o.material = o.userData.origMat; o.userData.origMat = null; }
      } else if (o.isSprite) o.visible = !on;
    });
    this.fx.burst(this.pos, 30, 50, 0.8, 14, 40, 0.5, 0.8, 1, this.vel, 1);
  }
  get pos() { return this.physics.pos; }
  get vel() { return this.physics.vel; }
  get right() { return this.physics.right; }
  get fwd() { return this.physics.fwd; }
  get burning() { return this.physics.burning; }
  get hullFrac() { return this.hull / this.hullMax; }

  updateHitSpheres() {
    const m = this.model.root.matrixWorld;
    for (let i = 0; i < this.hitLocal.length; i++) this.hitWorld[i].c.copy(this.hitLocal[i].c).applyMatrix4(m);
  }
  update(dt, cmd) {
    this.t += dt; this.lastHit += dt;
    if (!this.alive) return;
    this.updateEffects(dt);
    this.power.update(dt);
    this.cruise.update(dt, this.combat);
    if (this.cruise.engaged) cmd = this.cruiseCmd(cmd);
    if (this.bp.static) { this.physics.vel.set(0, 0, 0); this.physics.speed = 0; this.model.root.updateMatrixWorld(true); }   // ground emplacement
    else this.physics.update(dt, cmd, this.power, this.mods, this.cruise);
    this.updateHitSpheres();
    this.shields.update(dt, this.power.m.shd);
    this.modules.update(dt);
    this.weapons.update(dt, cmd);
    this.updateFx(dt);
  }
  /** Weapons are offline while the cruise drive is spooling or engaged. */
  cruiseCmd(cmd) {
    const c = this._cc || (this._cc = {});
    Object.assign(c, cmd); c.fire = c.broadside = c.launch = false; return c;
  }
  /** Apply incoming damage at a world point. Returns the shield/hull breakdown. */
  takeDamage(dmg, point) {
    dmg *= this.mods.dmgIn;
    if (this.cruise.engaged) this.cruise.drop('hit');
    const local = this.model.root.worldToLocal(_v.copy(point));
    const facing = ShieldSystem.facingFor(local);
    const res = this.shields.absorb(facing, dmg, this.power.m.mitigation, this.power.oc === 'shd');
    if (!this.invulnerable) this.hull = Math.max(0, this.hull - res.hullDmg);
    if (res.shieldDmg > 0) this.flashBubble(local);
    this.lastHit = 0;
    return res;
  }
  flashBubble(local) {
    const b = this.bubble, u = b.material.uniforms.uHits.value;
    const p = _v2.copy(local).sub(b.position).divide(b.scale).normalize();
    u[b.userData.hitIdx].set(p.x, p.y, p.z, 0);
    b.userData.hitIdx = (b.userData.hitIdx + 1) % 4;
  }
  repair(frac) { this.hull = Math.min(this.hullMax, this.hull + this.hullMax * frac); this.shields.reset(); }
  reset(pos, yaw = 0) {
    this.alive = true; this.dying = 0; this.removed = false;
    this.clearEffects(); this.modules.reset(); this.cruise.reset();
    this.hull = this.hullMax; this.shields.reset(); this.power.reset(); this.weapons.reset();
    this.physics.reset(pos, yaw); this.model.root.visible = true;
    if (!this.model.root.parent) this.scene.add(this.model.root);
    this.updateHitSpheres();
  }
  updateFx(dt) {
    const ph = this.physics, fx = this.fx, f = this.faction;
    const thr = Math.max(0, ph.throttle), burn = ph.burning;
    const glowK = this.physics.cruising ? 2.6 : this.mods.anchored ? 0.25 : 0.55 + thr * 0.9 + (burn || this.mods.speed > 1 ? 1.1 : 0) + Math.abs(ph.lift) * 0.15;
    const ec = burn ? f.engineBurn : f.engine;
    for (const s of this.model.engineSprites) {
      s.scale.setScalar(s.userData.base * glowK * (0.95 + Math.random() * 0.1));
      s.material.color.setRGB(ec[0] * 1.6, ec[1] * 1.6, ec[2] * 1.6);
    }
    // exhaust
    this.exhaustAcc += this.cloakVisual || this.mods.anchored || this.physics.cruising ? 0 : dt * (this.isPlayer ? 1 : 0.5) * (8 + thr * 26 + (burn ? 40 : 0));
    const back = _v2.copy(ph.fwd).multiplyScalar(-(25 + thr * 50 + (burn ? 90 : 0)));
    while (this.exhaustAcc >= 1) {
      this.exhaustAcc -= 1;
      for (const n of this.model.nozzleLocal) {
        _v.copy(n); this.model.root.localToWorld(_v);
        fx.spawn(_v, ph.vel.x + back.x + (Math.random() - 0.5) * 6, ph.vel.y + back.y + (Math.random() - 0.5) * 6, ph.vel.z + back.z + (Math.random() - 0.5) * 6,
          0.35 + thr * 0.45, burn ? 14 : 8, 2, ec[0] * 0.6, ec[1] * 0.8, ec[2], 0.5);
      }
    }
    // running lights
    const L = this.model.lights, ph2 = this.t % 1.6;
    if (L[0]) L[0].material.opacity = ph2 < 0.12 ? 1 : 0.35;
    if (L[1]) L[1].material.opacity = ph2 < 0.12 ? 1 : 0.35;
    if (L[2]) L[2].material.opacity = ((this.t + 0.8) % 1.6) < 0.1 ? 1 : 0.2;
    // shield bubble
    const u = this.bubble.material.uniforms;
    const shTarget = this.power.oc === 'shd' ? 1 : this.power.focus === 'shd' ? 0.15 : 0;
    u.uStrength.value = damp(u.uStrength.value, shTarget + (this.power.oc === 'shd' ? Math.sin(this.t * 10) * 0.08 : 0), 4, dt);
    u.uTime.value = this.t;
    let anyHit = false;
    for (const h of u.uHits.value) if (h.w < 1) { h.w += dt * 1.6; anyHit = true; }
    this.bubble.visible = anyHit || u.uStrength.value > 0.005;
    // hull fires when damaged
    const hf = this.hullFrac;
    if (hf < 0.6) {
      this.fireAcc += dt * (1 - hf) * 14;
      while (this.fireAcc >= 1) {
        this.fireAcc -= 1;
        const h = this.hitWorld[(Math.random() * this.hitWorld.length) | 0];
        _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(h.r * 0.75).add(h.c);
        fx.spawn(_v, ph.vel.x + (Math.random() - 0.5) * 8, ph.vel.y + 6 + Math.random() * 8, ph.vel.z + (Math.random() - 0.5) * 8,
          0.9, 6, 16, 1, 0.42, 0.12, 0.6);
      }
    }
  }
  dispose() {
    this.clearEffects();
    this.scene.remove(this.model.root);
    this.model.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.isSprite) o.material.dispose();
    });
    this.bubble.material.dispose();
  }
}
