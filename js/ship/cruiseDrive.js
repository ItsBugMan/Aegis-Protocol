import { approach } from '../core/utils.js';

export const CRUISE = { spool: 3, cooldown: 4, massLock: 3000, rampTime: 4 };

/**
 * Cruise / quantum drive. States: off → spool (3 s) → on → cooldown → off.
 * Cannot spool or stay engaged while a visible hostile is within the mass-lock radius.
 * Weapons are offline while spooling or cruising.
 */
export class CruiseDrive {
  constructor(ship) { this.ship = ship; this.reset(); }
  reset() { this.state = 'off'; this.t = 0; this.speed = 0; this.climb = 0; this.lastDrop = ''; }
  get engaged() { return this.state === 'spool' || this.state === 'on'; }
  get maxSpeed() { return this.ship.bp.cruiseSpeed || 1400; }
  massLocked(combat) {
    const s = combat.nearestHostile(this.ship, CRUISE.massLock);
    return !!s;
  }
  /** Returns a refusal string or nothing. */
  toggle(combat) {
    if (this.engaged) { this.drop('manual'); return; }
    if (this.state === 'cooldown') return `CRUISE DRIVE COOLING ${this.t.toFixed(0)}s`;
    if (this.ship.mods.anchored) return 'CANNOT CRUISE WHILE ANCHORED';
    if (this.massLocked(combat)) return 'MASS LOCKED: HOSTILES NEARBY';
    this.state = 'spool'; this.t = CRUISE.spool;
  }
  drop(reason) {
    if (!this.engaged) return;
    const ph = this.ship.physics;
    if (this.state === 'on') {
      ph.vel.copy(ph.fwd).multiplyScalar(this.ship.bp.flight.maxSpeed * 1.2);
      this.ship.fx.burst(this.ship.pos, 30, 120, 0.8, 16, 50, 0.5, 0.8, 1, ph.vel, 1.5);
    }
    this.state = 'cooldown'; this.t = CRUISE.cooldown; this.speed = 0; this.lastDrop = reason;
    if (this.onDrop) this.onDrop(reason);
  }
  update(dt, combat) {
    if (this.state === 'spool') {
      this.t -= dt;
      if (this.massLocked(combat)) { this.drop('masslock'); return; }
      if (this.t <= 0) { this.state = 'on'; this.speed = this.ship.physics.speed; }
    } else if (this.state === 'on') {
      // supercruise: speed builds exponentially, capped by distance to the nearest body and to the destination
      const W = combat && combat.world, cap = W && W.cruiseCap ? W.cruiseCap(this.ship.pos, this.target) : this.maxSpeed;
      this.speed = Math.min(Math.max(cap, 300), this.speed + (this.speed * 1.6 + 2500) * dt);
      if (this.massLocked(combat)) this.drop('masslock');
    } else if (this.state === 'cooldown') {
      this.t -= dt; if (this.t <= 0) this.state = 'off';
    }
  }
}
