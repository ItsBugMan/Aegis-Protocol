import * as THREE from 'three';
import { WEAPONS } from './weapons.js';

const _v = new THREE.Vector3();

/** Default stat modifiers; effects multiply/flag these every frame. */
export function baseMods() {
  return {
    speed: 1, turn: 1, dmgOut: 1, dmgIn: 1, boltSpeed: 1, pdRate: 1, pdRange: 1, accuracy: 1, brdReloadMul: 1,
    cloaked: false, anchored: false, marked: false, disrupted: false,
  };
}

/**
 * Timed status effects on a ship. apply(mods, effect) runs every frame while active,
 * tick(ship, effect, dt) for over-time behaviour, start/end(ship) on add/remove.
 */
export const EFFECTS = {
  repair: {
    label: 'REPAIRING',
    tick(ship, e, dt) {
      ship.hull = Math.min(ship.hullMax, ship.hull + e.data.hull * dt);
      if (e.data.shield) ship.shields.add(e.data.shield * dt);
      if (Math.random() < dt * 14) {
        const h = ship.hitWorld[(Math.random() * ship.hitWorld.length) | 0];
        _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(h.r).add(h.c);
        ship.fx.spawn(_v, ship.vel.x, ship.vel.y + 10, ship.vel.z, 0.8, 6, 12, 0.3, 1, 0.5, 0.5);
      }
    },
  },
  bulwark: { label: 'BULWARK', apply(m) { m.dmgIn *= 0.5; } },
  overdrive: { label: 'OVERDRIVE', apply(m) { m.dmgOut *= 1.3; m.brdReloadMul *= 3; } },
  flak: { label: 'FLAK', apply(m) { m.pdRate *= 4; m.pdRange *= 1.6; } },
  afterburner: { label: 'AFTERBURNER', apply(m) { m.speed *= 1.8; m.turn *= 1.15; } },
  siege: { label: 'SIEGE', apply(m) { m.anchored = true; m.dmgOut *= 1.5; m.boltSpeed *= 1.3; m.turn *= 0.35; } },
  marked: { label: 'MARKED', apply(m) { m.dmgIn *= 1.25; m.marked = true; } },
  disrupted: { label: 'JAMMED', apply(m) { m.accuracy *= 4; m.disrupted = true; } },
  cloak: {
    label: 'CLOAKED',
    apply(m) { m.cloaked = true; },
    start(ship) { ship.setCloak(true); },
    end(ship) { ship.setCloak(false); },
  },
};

const hostilesInRange = (ship, combat, range) =>
  combat.ships.filter((s) => s.alive && combat.hostile(s, ship) && s.pos.distanceTo(ship.pos) < range);

function warpFx(fx, p, scale = 1) {
  fx.burst(p, 40, 160 * scale, 0.7, 18 * scale, 60 * scale, 0.5, 0.8, 1, null, 1.5);
  fx.burst(p, 20, 30, 1.0, 40 * scale, 110 * scale, 0.6, 0.5, 1, null, 1);
}
function ringFx(fx, p, radius, r, g, b) {
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    fx.spawn(p, Math.cos(a) * radius, (Math.random() - 0.5) * 20, Math.sin(a) * radius, 1, 20, 60, r, g, b, 0.4);
  }
}

/**
 * Active modules. activate(ship, ctx, slot) returns a string reason to refuse, or nothing on success.
 * ctx = { combat, fx, lock() }.  `effect` ties a module's "active" glow to that effect.
 * `toggle` modules stay on until activated again.
 */
export const MODULES = {
  emergencyRepair: {
    name: 'Emergency Repair', short: 'REPAIR', cd: 45, dur: 6, effect: 'repair',
    desc: 'Restore 18% hull over 6s.',
    activate(ship) {
      if (ship.hull >= ship.hullMax) return 'HULL ALREADY INTACT';
      ship.addEffect('repair', 6, { hull: ship.hullMax * 0.03 });
    },
  },
  shieldBulwark: {
    name: 'Shield Bulwark', short: 'BULWARK', cd: 30, dur: 6, effect: 'bulwark',
    desc: 'Restore 35% shields and halve all damage taken for 6s.',
    activate(ship) { ship.shields.restore(0.35); ship.addEffect('bulwark', 6); },
  },
  broadsideOverdrive: {
    name: 'Broadside Overdrive', short: 'OVRDRV', cd: 35, dur: 8, effect: 'overdrive',
    desc: 'Instantly reload broadsides; +30% damage and 3× broadside reload for 8s.',
    activate(ship) { ship.weapons.brdReload = 0; ship.addEffect('overdrive', 8); },
  },
  flakScreen: {
    name: 'Flak Screen', short: 'FLAK', cd: 25, dur: 8, effect: 'flak',
    desc: 'Point defense fires 4× faster at 1.6× range for 8s.',
    activate(ship) { ship.addEffect('flak', 8); },
  },
  afterburner: {
    name: 'Afterburner', short: 'BURN', cd: 20, dur: 6, effect: 'afterburner',
    desc: '+80% speed and acceleration for 6s.',
    activate(ship) { ship.addEffect('afterburner', 6); },
  },
  missileSwarm: {
    name: 'Missile Swarm', short: 'SWARM', cd: 30,
    desc: 'Ripple-fire 8 guided missiles at your target lock.',
    activate(ship, ctx) {
      const t = ctx.lock(); if (!t) return 'NEEDS A TARGET LOCK';
      if (!ship.weapons.salvo(WEAPONS.missileSalvo, t, 8)) return 'NO LAUNCHERS';
    },
  },
  torpedoRun: {
    name: 'Torpedo Run', short: 'TORPS', cd: 28,
    desc: 'Fire 4 heavy torpedoes at your target lock.',
    activate(ship, ctx) {
      const t = ctx.lock(); if (!t) return 'NEEDS A TARGET LOCK';
      if (!ship.weapons.salvo(WEAPONS.heavyTorpedo, t, 4)) return 'NO LAUNCHERS';
    },
  },
  siegeMode: {
    name: 'Siege Mode', short: 'SIEGE', cd: 3, toggle: true, effect: 'siege',
    desc: 'Toggle. Anchor in place: +50% damage, +30% projectile speed and range, slow traverse.',
    activate(ship) { ship.addEffect('siege', Infinity); },
    deactivate(ship) { ship.removeEffect('siege'); },
  },
  scanPulse: {
    name: 'Scan Pulse', short: 'SCAN', cd: 28, dur: 10,
    desc: 'Mark every hostile within 24 km: they take +25% damage for 10s.',
    activate(ship, ctx) {
      const list = hostilesInRange(ship, ctx.combat, 3000);
      ringFx(ctx.fx, ship.pos, 900, 0.4, 1, 0.6);
      if (!list.length) return 'NO HOSTILES IN RANGE';
      for (const s of list) s.addEffect('marked', 10);
    },
  },
  emergencyWarp: {
    name: 'Emergency Warp', short: 'WARP', cd: 30,
    desc: 'Short-range jump 5.6 km along your heading.',
    activate(ship, ctx) {
      const ph = ship.physics;
      warpFx(ctx.fx, ship.pos, ship.bp.length / 120);
      _v.set(ph.fwd.x, 0, ph.fwd.z).normalize().multiplyScalar(700);
      ship.pos.add(_v); ph.vel.multiplyScalar(0.5);
      ship.model.root.updateMatrixWorld(true); ship.updateHitSpheres();
      warpFx(ctx.fx, ship.pos, ship.bp.length / 120);
    },
  },
  repairBeam: {
    name: 'Repair Beam', short: 'MEND', cd: 30, dur: 8,
    desc: 'Repair the most damaged ally within 12 km (or yourself): hull and shields over 8s.',
    activate(ship, ctx, slot) {
      let best = ship, worst = ship.hullFrac + ship.shields.minFrac() * 0.5;
      for (const s of ctx.combat.ships) {
        if (!s.alive || s.side !== ship.side || s === ship || s.pos.distanceTo(ship.pos) > 1500) continue;
        const v = s.hullFrac + s.shields.minFrac() * 0.5; if (v < worst) { worst = v; best = s; }
      }
      if (best === ship && ship.hull >= ship.hullMax && ship.shields.minFrac() >= 1) return 'NOTHING TO REPAIR';
      slot.state.target = best;
      best.addEffect('repair', 8, { hull: best.hullMax * 0.025, shield: 60 });
    },
    tick(ship, slot, dt, ctx) {
      const t = slot.state.target;
      if (t && t !== ship && t.alive) ctx.combat.drawLink(ship, t, 'heal');
    },
  },
  shieldTether: {
    name: 'Shield Drain Tether', short: 'TETHER', cd: 25, dur: 6,
    desc: 'Drain your target\'s shields into your own for 6s (range 14 km).',
    activate(ship, ctx, slot) {
      const t = ctx.lock(); if (!t) return 'NEEDS A TARGET LOCK';
      if (t.pos.distanceTo(ship.pos) > 1800) return 'TARGET OUT OF TETHER RANGE';
      slot.state.target = t;
    },
    tick(ship, slot, dt, ctx) {
      const t = slot.state.target;
      if (!t || !t.alive || t.pos.distanceTo(ship.pos) > 2200) { slot.active = 0; return; }
      ship.shields.add(t.shields.drain(130 * dt * ship.mods.dmgOut));
      ctx.combat.drawLink(ship, t, 'drain');
    },
  },
  sensorDisruption: {
    name: 'Sensor Disruption', short: 'JAM', cd: 35, dur: 8,
    desc: 'Jam hostiles within 24 km for 8s: 4× worse aim, no missile launches, incoming missiles lose lock.',
    activate(ship, ctx) {
      ringFx(ctx.fx, ship.pos, 1100, 0.7, 0.4, 1);
      for (const m of ctx.combat.missiles.items) if (m.alive && m.target === ship) m.target = null;
      for (const s of hostilesInRange(ship, ctx.combat, 3000)) s.addEffect('disrupted', 8);
    },
  },
  shieldRecharge: {
    name: 'Shield Recharge', short: 'RECHRG', cd: 35,
    desc: 'Instantly restore 50% shields on every facing.',
    activate(ship) {
      if (ship.shields.minFrac() >= 1) return 'SHIELDS ALREADY FULL';
      ship.shields.restore(0.5);
    },
  },
  launchFighters: {
    name: 'Launch Fighters', short: 'FIGHTERS', cd: 35,
    desc: 'Launch a squadron of 4 fighters that attack your target or nearby enemies (up to 8 airborne).',
    activate(ship, ctx) {
      const alive = (ship.fighters || []).filter((f) => f.alive);
      if (alive.length >= 8) return 'SQUADRONS FULL';
      const bays = ship.model.bays || ship.model.launchers;
      if (!bays || !bays.length || !ctx.combat.spawner) return 'NO HANGAR BAYS';
      ship.fighters = alive;
      const tag = ship.name.split('-')[0];
      for (let i = 0; i < 4; i++) {
        bays[i % bays.length].getWorldPosition(_v);
        const f = ctx.combat.spawner('fighter', ship.factionId, null, _v.clone(), ship.physics.yaw,
          { warp: false, side: ship.side, name: `${tag}-SQN-${(ship.sqn = (ship.sqn || 0) + 1)}` });
        f.ai.home = ship; f.physics.vel.copy(ship.vel).addScaledVector(ship.fwd, 80);
        ship.fighters.push(f);
        ctx.fx.burst(_v, 6, 40, 0.4, 6, 14, 0.6, 0.85, 1, ship.vel, 2);
      }
    },
  },
  cloak: {
    name: 'Cloaking Field', short: 'CLOAK', cd: 30, dur: 8, effect: 'cloak',
    desc: 'Invisible to enemies for 8s; their missiles lose lock. Firing breaks the cloak.',
    activate(ship, ctx) {
      ship.addEffect('cloak', 8);
      for (const m of ctx.combat.missiles.items) if (m.alive && m.target === ship) m.target = null;
    },
  },
};
