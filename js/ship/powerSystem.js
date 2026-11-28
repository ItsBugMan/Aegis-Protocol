import { approach } from '../core/utils.js';

export const SYS = ['wep', 'shd', 'eng'];
export const SYS_NAME = { wep: 'WEAPONS', shd: 'SHIELDS', eng: 'ENGINES' };

/**
 * Fixed reactor budget (150). Focus = 75/37.5/37.5.
 * Routing the focused system again pushes it to 100 → OVERCHARGE (others drain to 25), then cooldown.
 * Used identically by the player and by AI ships.
 */
export class PowerSystem {
  constructor(c) {
    this.c = c; this.listeners = [];
    this.m = { wep: 1, shd: 1, eng: 1, mitigation: 0.375 };
    this.reset();
  }
  reset() {
    this.level = { wep: 50, shd: 50, eng: 50 }; this.target = { wep: 50, shd: 50, eng: 50 };
    this.focus = null; this.pendingOC = null; this.oc = null; this.ocT = 0; this.cd = 0;
  }
  on(fn) { this.listeners.push(fn); }
  emit(type, sys) { for (const f of this.listeners) f(type, sys); }
  setTargets(sys, hi, lo) { for (const k of SYS) this.target[k] = sys ? (k === sys ? hi : lo) : this.c.base; }
  route(s) {
    const c = this.c;
    if (s === 'bal') {
      this.focus = null; this.pendingOC = null; if (this.oc) this.endOC();
      this.setTargets(null); this.emit('route', 'bal'); return;
    }
    if (this.oc === s) return;
    if (this.oc) this.endOC();
    if (this.focus === s && this.cd <= 0) { this.pendingOC = s; this.setTargets(s, c.ocHigh, c.ocLow); this.emit('charging', s); return; }
    if (this.focus === s && this.cd > 0) { this.emit('cooldown', s); return; }
    this.focus = s; this.pendingOC = null; this.setTargets(s, c.focusHigh, c.focusLow); this.emit('route', s);
  }
  endOC() {
    const s = this.oc; this.oc = null; this.cd = this.c.ocCooldown;
    if (this.focus) this.setTargets(this.focus, this.c.focusHigh, this.c.focusLow); else this.setTargets(null);
    this.emit('oc-end', s);
  }
  get ocReady() { return this.cd <= 0 && !this.oc; }
  update(dt) {
    const step = this.c.shiftRate * dt * (this.pendingOC ? 1.8 : 1);
    for (const k of SYS) this.level[k] = approach(this.level[k], this.target[k], step);
    if (this.pendingOC && this.level[this.pendingOC] >= 99.9) {
      this.oc = this.pendingOC; this.pendingOC = null; this.ocT = this.c.ocDuration; this.emit('oc-start', this.oc);
    }
    if (this.oc) { this.ocT -= dt; if (this.ocT <= 0) this.endOC(); }
    else if (this.cd > 0) this.cd = Math.max(0, this.cd - dt);
    const L = this.level;
    this.m.wep = 0.4 + 1.2 * L.wep / 100;
    this.m.shd = 0.4 + 1.2 * L.shd / 100;
    this.m.eng = 0.55 + 0.9 * L.eng / 100;
    this.m.mitigation = 0.15 + 0.45 * L.shd / 100;
  }
}
