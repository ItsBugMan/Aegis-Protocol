import { MODULES } from '../config/modules.js';

export const MODULE_KEYS = ['Q', 'E', 'R', 'F'];

/** Four active-module slots per ship: cooldowns, durations, toggles and per-tick behaviour. */
export class ModuleSystem {
  constructor(ship, ids, ctx) {
    this.ship = ship; this.ctx = ctx;
    this.slots = ids.map((id) => ({ id, def: MODULES[id], cd: 0, active: 0, on: false, state: {} }));
  }
  reset() { for (const s of this.slots) { s.cd = 0; s.active = 0; s.on = false; s.state = {}; } }
  /** Returns { ok, reason?, slot } */
  activate(i) {
    const s = this.slots[i], ship = this.ship;
    if (!s || !ship.alive) return { ok: false, reason: 'NO MODULE' };
    if (s.def.toggle && s.on) {
      s.def.deactivate(ship, this.ctx, s); s.on = false; s.cd = s.def.cd;
      return { ok: true, slot: s, off: true };
    }
    if (s.cd > 0) return { ok: false, reason: `${s.def.short} RECHARGING ${s.cd.toFixed(0)}s`, slot: s };
    const refusal = s.def.activate(ship, this.ctx, s);
    if (refusal) return { ok: false, reason: refusal, slot: s };
    if (s.def.toggle) s.on = true; else s.cd = s.def.cd;
    s.active = s.def.dur || 0;
    return { ok: true, slot: s };
  }
  isActive(s) {
    if (s.def.toggle) return s.on;
    if (s.def.effect) return s.active > 0 && this.ship.hasEffect(s.def.effect);
    return s.active > 0;
  }
  update(dt) {
    for (const s of this.slots) {
      if (!s.on && s.cd > 0) s.cd = Math.max(0, s.cd - dt);
      if (s.active > 0) {
        s.active -= dt;
        if (s.def.tick) s.def.tick(this.ship, s, dt, this.ctx);
      }
    }
  }
}
