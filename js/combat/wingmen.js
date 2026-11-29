import * as THREE from 'three';
import { BLUEPRINTS } from '../config/blueprints.js';

const _v = new THREE.Vector3();
export const ORDERS = ['engage', 'focus', 'form'];
export const ORDER_NAME = { engage: 'ENGAGE', focus: 'FOCUS MY TARGET', form: 'FORM UP' };
const CALLSIGNS = ['VALKYRIE', 'BASTION', 'HALBERD', 'LANCER', 'WARDEN', 'CORSAIR'];

/**
 * Hired AI escorts. They spawn alongside the player, fly in formation, follow through cruise
 * (pinned to formation) and jump gates (respawned on arrival), and fight under the current orders.
 * Roster persists in save.wingmen.
 */
export class WingmanManager {
  constructor({ save, combat, spawnShip, warpOut, getPlayer, getLock, hud }) {
    Object.assign(this, { save, combat, spawnShip, warpOut, getPlayer, getLock, hud });
    this.ships = []; this.orders = 'engage';
  }
  get roster() { return this.save.wingmen; }
  slotOffset(i, ship) {
    const p = this.getPlayer(), side = i % 2 === 0 ? -1 : 1, spacing = (p.boundR + ship.boundR) * 1.3;
    return _v.copy(p.physics.right).multiplyScalar(side * spacing).addScaledVector(p.physics.fwd, -spacing * 0.7).add(p.pos);
  }
  /** (Re)spawn the roster in formation around the player. */
  spawnAll() {
    this.despawnAll(true);
    const p = this.getPlayer();
    this.roster.forEach((w, i) => {
      if (!BLUEPRINTS[w.bp]) return;
      const name = w.name || CALLSIGNS[i % CALLSIGNS.length];
      const s = this.spawnShip(w.bp, 'aegis', 0, p.pos.clone(), p.physics.yaw, { name, warp: false });
      const pos = this.slotOffset(i, s).clone(); s.reset(pos, p.physics.yaw);
      s.hull = Math.max(1, s.hullMax * (w.hull ?? 1));
      s.isWingman = true; s.wingIndex = i; w.name = name;
      s.ai.leader = p; s.ai.escort = this;
      this.ships.push(s);
    });
  }
  despawnAll(silent = false) {
    for (const s of this.ships) if (s.alive) { this.snapshot(s); if (silent) { s.alive = false; s.removed = true; s.model.root.visible = false; } else this.warpOut(s); }
    this.ships = [];
  }
  snapshot(s) { const w = this.roster[s.wingIndex]; if (w) w.hull = s.hullFrac; }
  hire(bp) {
    const name = CALLSIGNS.find((c) => !this.roster.some((w) => w.name === c)) || 'ESCORT';
    this.roster.push({ bp, hull: 1, name });
  }
  dismiss(i) {
    const w = this.roster[i]; if (!w) return;
    const s = this.ships.find((x) => x.wingIndex === i); if (s && s.alive) this.warpOut(s);
    this.roster.splice(i, 1);
  }
  repairAll() { for (const w of this.roster) w.hull = 1; for (const s of this.ships) if (s.alive) s.repair(1); }
  /** A wingman died: it leaves the roster for good. */
  onLost(s) {
    const i = this.roster.findIndex((w) => w.name === s.name);
    if (i >= 0) this.roster.splice(i, 1);
    this.ships = this.ships.filter((x) => x !== s);
    this.ships.forEach((x) => { x.wingIndex = this.roster.findIndex((w) => w.name === x.name); });
  }
  cycleOrders() {
    this.orders = ORDERS[(ORDERS.indexOf(this.orders) + 1) % ORDERS.length];
    return this.orders;
  }
  /** Target selection used by escort AI. */
  pickTarget(ai) {
    const p = this.getPlayer();
    if (this.orders === 'form' || p.cruise.engaged) return null;
    if (this.orders === 'focus') { const l = this.getLock(); if (l && l.alive) return l; }
    let best = null, bd = 3500 * 3500;
    for (const s of this.combat.ships) {
      if (!s.alive || !this.combat.hostile(s, ai.ship) || s.mods.cloaked) continue;
      const d = s.pos.distanceToSquared(p.pos); if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  /** Keep wingmen pinned in formation while the player cruises. */
  update() {
    const p = this.getPlayer();
    for (const s of this.ships) {
      if (!s.alive) continue;
      if (p.physics.cruising || p.cruise.state === 'spool') {
        const pos = this.slotOffset(s.wingIndex, s);
        s.pos.copy(pos); s.physics.yaw = p.physics.yaw; s.physics.vel.copy(p.vel);
        s.physics.cruising = p.physics.cruising;
      }
    }
    for (const s of this.ships) if (s.alive) this.snapshot(s);
  }
  statusText() {
    if (!this.ships.length) return '';
    const parts = this.ships.filter((s) => s.alive).map((s) => `${s.name} ${Math.round(s.hullFrac * 100)}%`);
    return `WING [${ORDER_NAME[this.orders]}] ${parts.join(' · ')}`;
  }
}
