import * as THREE from 'three';
import { rr, clamp } from '../core/utils.js';
import { factionMaterials } from '../core/assets.js';
import { FACTIONS } from '../config/factions.js';
import { buildShipModel } from '../ship/shipFactory.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const BOUNTY_NAMES = ['VEX KORRIN', 'THE ASH WIDOW', 'MARROK SAIL', 'RED JANSA', 'OLD IRONJAW', 'KESTREL NINE', 'SABLE DRAGO'];
const FREIGHTER_NAMES = ['MV HESPERUS', 'MV DAWN TIDE', 'MV OKAPI', 'MV LANTERN', 'MV PATIENT HAND', 'MV SIX SISTERS'];
const pick = (a) => a[(Math.random() * a.length) | 0];

/**
 * Encounter types. activate(e, D) spawns ships when the player comes near;
 * check(e, D) returns 'success' | 'fail' | undefined.
 */
const TYPES = {
  distress: {
    name: 'Distress Beacon', icon: 'SOS', activateRange: 5000,
    activate(e, D) {
      const dz = D.danger;
      e.freighter = D.spawn('freighter', 'civil', 0, e.pos, rr(0, 6), { name: pick(FREIGHTER_NAMES), warp: false });
      e.hostiles = [];
      for (let i = 0; i < 1 + dz; i++) e.hostiles.push(D.spawnAround(Math.random() < 0.5 ? 'raider' : 'corvette', D.sides.pirate, 1, e.pos, rr(700, 1100)));
      if (dz >= 2) e.hostiles.push(D.spawnAround('destroyer', D.sides.pirate, 1, e.pos, rr(900, 1300)));
      e.friends = [e.freighter];
      D.say(`DISTRESS · ${e.freighter.name} UNDER ATTACK`);
    },
    check(e) {
      if (!e.freighter.alive) return 'fail';
      if (e.hostiles.every((s) => !s.alive)) return 'success';
    },
    reward: (D) => 500 * D.danger, successMsg: (e) => `${e.freighter.name} SAVED`, failMsg: () => 'FREIGHTER LOST',
  },
  ambush: {
    name: 'Pirate Ambush', icon: '!', activateRange: Infinity,
    activate(e, D) {
      const n = 2 + D.danger + (Math.random() < 0.4 ? 1 : 0);
      e.hostiles = [];
      for (let i = 0; i < n; i++) e.hostiles.push(D.spawnAround(i === 0 && D.danger >= 2 ? 'destroyer' : 'corvette', D.sides.ambusher, 1, e.pos, rr(1400, 2200)));
      D.say('INTERDICTED · RED TALON AMBUSH');
    },
    check(e) { if (e.hostiles.every((s) => !s.alive)) return 'success'; },
    reward: (D) => 200 * D.danger, successMsg: () => 'AMBUSH REPELLED',
  },
  skirmish: {
    name: 'Faction Skirmish', icon: 'X', activateRange: 5500,
    activate(e, D) {
      const dz = D.danger;
      e.friends = [];
      const allies = dz >= 3 ? ['heavyCruiser', 'aegisFrigate', 'aegisCorvette'] : ['aegisFrigate', 'aegisDestroyer'];
      allies.forEach((id, i) => e.friends.push(D.spawnAround(id, D.sides.friend, 0, e.pos, rr(300, 600), { name: `${D.sides.friendShort}-${10 + D.serial()}`, warp: false })));
      e.hostiles = [];
      const pir = D.sides.foe === D.sides.pirate;
      const foes = (pir ? ['raider', 'corvette', 'raider'] : ['frigate', 'destroyer', 'corvette']).concat(dz >= 2 ? [pir ? 'raider' : 'frigate'] : [], dz >= 3 ? [pir ? 'destroyer' : 'npcHeavyCruiser'] : []);
      for (const id of foes) e.hostiles.push(D.spawnAround(id, D.sides.foe, 1, e.pos, rr(900, 1400), { warp: false }));
      D.say(`${D.sides.friendShort} PATROL ENGAGED · ${D.sides.foeShort} ATTACKING`);
    },
    check(e) { if (e.hostiles.every((s) => !s.alive)) return 'success'; },
    reward: (D) => 450 * D.danger, successMsg: (e) => `SKIRMISH WON · ${e.friends.filter((s) => s.alive).length} ALLIES SURVIVED`,
  },
  derelict: {
    name: 'Derelict Hulk', icon: 'D', activateRange: 6000,
    activate(e, D) {
      const m = buildShipModel('dreadnought', factionMaterials('derelict'), FACTIONS.derelict);
      m.root.traverse((o) => { if (o.isSprite) o.visible = false; });
      m.root.position.copy(e.pos); m.root.rotation.set(rr(-0.4, 0.4), rr(0, 6), rr(-0.8, 0.8));
      D.scene.add(m.root); e.prop = m.root; e.salvage = 0; e.hostiles = [];
      e.collider = D.world.collision.addBody(m.root, [[-85, 0, 14], [-55, 0, 20], [-20, 4, 24], [15, 6, 26], [50, 2, 24]].map(([z, y, r]) => [0, y, z, r]), 'derelict');
      e.trap = Math.random() < 0.4;
    },
    check(e) { if (e.salvaged) return 'success'; },
    tick(e, D, dt) {
      if (!e.prop) return;
      e.prop.rotation.y += dt * 0.01;
      if (Math.random() < dt * 3) {
        _v.set(rr(-20, 20), rr(-10, 15), rr(-80, 70)).applyEuler(e.prop.rotation).add(e.pos);
        D.fx.burst(_v, 6, 40, 0.5, 4, 3, 1, 0.8, 0.4, null, 1);
      }
    },
    reward: (D) => Math.round(rr(400, 900) * D.danger), successMsg: () => 'SALVAGE RECOVERED · HULL PATCHED',
  },
  bounty: {
    name: 'Bounty Target', icon: '$', activateRange: 6000,
    activate(e, D) {
      const id = D.danger >= 2 ? (Math.random() < 0.5 ? 'talonDreadnought' : 'npcBattlecruiser') : 'raider';
      e.target = D.spawn(id, D.sides.pirate, 1, e.pos, rr(0, 6), { name: e.bountyName, elite: true, warp: false });
      e.hostiles = [e.target];
      for (let i = 0; i < 1 + D.danger; i++) e.hostiles.push(D.spawnAround('corvette', D.sides.pirate, 1, e.pos, rr(400, 700), { warp: false }));
      D.say(`BOUNTY TARGET SIGHTED · ${e.bountyName}`);
    },
    check(e) { if (!e.target.alive) return 'success'; },
    reward: (D) => 1800 * D.danger, successMsg: (e) => `BOUNTY CLAIMED · ${e.bountyName}`,
  },
};

/** Spawns, tracks and resolves open-world events in the current sector. */
export class EncounterDirector {
  constructor(ctx) {
    this.ctx = ctx; this.list = []; this.serialN = 0;
    this.D = {
      spawn: ctx.spawnShip, scene: ctx.scene, fx: ctx.fx, world: ctx.world,
      spawnAround: (id, faction, team, center, dist, opts = {}) => {
        const a = Math.random() * Math.PI * 2;
        _v.set(Math.cos(a) * dist, rr(-150, 150), Math.sin(a) * dist).add(center);
        const yaw = Math.atan2(_v.x - center.x, _v.z - center.z); // facing the center
        return ctx.spawnShip(id, faction, team, _v, yaw, opts);
      },
      say: (m) => ctx.hud.banner(m.split(' · ')[0], m.split(' · ')[1] || '', 2.6),
      serial: () => ++this.serialN,
      danger: 1,
    };
  }
  reset(sectorDef) {
    for (const e of this.list) this.cleanup(e, true);
    this.D.sides = this.ctx.sides ? this.ctx.sides(sectorDef) : { pirate: 'talon', ambusher: 'talon', friend: 'aegis', foe: 'talon', friendShort: 'AEGIS', foeShort: 'TALON' };
    this.list = []; this.def = sectorDef; this.D.danger = sectorDef.danger;
    this.timer = rr(6, 12); this.ambushGrace = 25;
  }
  weightedType() {
    const w = this.def.encounters.weights; let total = 0;
    for (const k in w) total += w[k];
    let r = Math.random() * total;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'distress';
  }
  spawnEncounter(kind = this.weightedType(), at = null) {
    const p = this.ctx.getPlayer(), T = TYPES[kind];
    const pos = new THREE.Vector3();
    if (at) pos.copy(at);
    else {
      for (let tries = 0; tries < 12; tries++) {
        const a = Math.random() * Math.PI * 2, d = rr(5000, 15000);
        pos.set(p.pos.x + Math.cos(a) * d, rr(-700, 700), p.pos.z + Math.sin(a) * d);
        if (!this.ctx.world.pois.some((q) => q.kind !== 'field' && q.pos.distanceTo(pos) < q.radius * 1.3 + 1500)) break;
      }
    }
    const e = { id: Math.random().toString(36).slice(2, 8), kind, T, name: T.name, icon: T.icon, pos, state: 'pending', ttl: 420, hostiles: [], friends: [], farT: 0 };
    if (kind === 'bounty') { e.bountyName = pick(BOUNTY_NAMES); e.name = `Bounty: ${e.bountyName}`; }
    this.list.push(e);
    if (kind !== 'ambush') this.ctx.hud.toast(`NEW SIGNAL · ${e.name.toUpperCase()}`, 2);
    return e;
  }
  /** Called while the player cruises: random interdiction. */
  maybeInterdict(dt) {
    this.ambushGrace -= dt;
    if (this.ambushGrace > 0) return false;
    if (Math.random() < dt * this.def.encounters.ambushChance / 10) {
      this.ambushGrace = 60;
      const p = this.ctx.getPlayer();
      _d.copy(p.physics.fwd).setY(0).normalize().multiplyScalar(900);
      this.spawnEncounter('ambush', _v.copy(p.pos).add(_d));
      return true;
    }
    return false;
  }
  update(dt) {
    const p = this.ctx.getPlayer();
    this.timer -= dt;
    const live = this.list.filter((e) => e.state !== 'done' && e.kind !== 'ambush').length;
    if (this.timer <= 0) {
      const iv = this.def.encounters.interval; this.timer = rr(iv[0], iv[1]);
      if (live < this.def.encounters.max) this.spawnEncounter();
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i], T = e.T, dist = p.pos.distanceTo(e.pos);
      if (e.state === 'pending') {
        e.ttl -= dt;
        if (dist < T.activateRange) { e.state = 'active'; T.activate(e, this.D); }
        else if (e.ttl <= 0) { this.list.splice(i, 1); continue; }
      } else if (e.state === 'active') {
        if (T.tick) T.tick(e, this.D, dt);
        const r = T.check(e, this.D);
        if (r === 'success') this.resolve(e, true);
        else if (r === 'fail') this.resolve(e, false);
        else {
          e.farT = dist > 16000 ? e.farT + dt : 0;
          if (e.farT > 45) { this.cleanup(e, true); this.list.splice(i, 1); this.ctx.hud.toast(`SIGNAL LOST · ${e.name.toUpperCase()}`, 1.5); }
        }
      } else if (e.state === 'done') {
        if (T.tick) T.tick(e, this.D, dt);
        e.doneT -= dt;
        if (e.doneT <= 0 || dist > 16000) { this.cleanup(e, dist > 16000); this.list.splice(i, 1); }
      }
    }
  }
  resolve(e, ok) {
    e.state = 'done'; e.doneT = 18;
    if (ok) this.ctx.reward(e.T.reward(this.D), e.T.successMsg(e));
    else this.ctx.hud.banner('ENCOUNTER FAILED', e.T.failMsg ? e.T.failMsg(e) : '', 2.5);
    if (this.ctx.onResolved) this.ctx.onResolved(e.kind, ok);
  }
  /** Survivors warp out; props are removed. */
  cleanup(e, all) {
    for (const s of e.friends || []) if (s.alive) this.ctx.warpOut(s);
    if (all) for (const s of e.hostiles || []) if (s.alive) this.ctx.warpOut(s, true);
    if (e.collider) { this.ctx.world.collision.removeBody(e.collider); e.collider = null; }
    if (e.prop) {
      this.ctx.scene.remove(e.prop);
      e.prop.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.isSprite) o.material.dispose(); });
      e.prop = null;
    }
  }
  /** Derelict the player can currently salvage (close and slow). */
  salvageable(ship) {
    return this.list.find((e) => e.kind === 'derelict' && e.state === 'active' && !e.salvaged && e.pos.distanceTo(ship.pos) < 700 + ship.boundR) || null;
  }
  /** Advance salvage on e; returns progress 0..1. Completes after 5 s. */
  salvage(e, dt) {
    e.salvage = clamp(e.salvage + dt / 5, 0, 1);
    if (e.salvage >= 1 && !e.salvaged) {
      e.salvaged = true;
      this.ctx.getPlayer().repair(0.2);
      if (e.trap) {
        const amb = this.spawnEncounter('ambush', e.pos);
        amb.state = 'active'; amb.T.activate(amb, this.D);
        this.ctx.hud.banner('IT WAS A TRAP', 'RED TALON INBOUND', 2.5);
      }
    }
    return e.salvage;
  }
  markers() {
    const out = [];
    for (const e of this.list) {
      if (e.state === 'done' || e.kind === 'ambush') continue;
      out.push({ pos: e.pos, name: `${e.icon} ${e.name.toUpperCase()}`, cls: 'enc', offscreen: true, enc: e });
    }
    return out;
  }
  /** Space floating origin shift. */
  shift(delta) { for (const e of this.list) { e.pos.sub(delta); if (e.prop) e.prop.position.sub(delta); } }
}
