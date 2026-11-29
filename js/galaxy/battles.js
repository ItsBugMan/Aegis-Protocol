import * as THREE from 'three';
import { POWERS } from '../config/powers.js';
import { SYS } from './galaxy.js';

const _p = new THREE.Vector3(), _d = new THREE.Vector3();

/**
 * Live fleet battles. When a war front exists in the player's current system, both fleets are spawned
 * and fight it out (NPC factions at war target each other through the normal AI). The surviving side
 * decides the front: captures and contract outcomes follow from what actually happened here.
 */
export class BattleManager {
  constructor({ politics, combat, spawnShip, hud, world, getPlayer }) {
    Object.assign(this, { P: politics, combat, spawnShip, hud, world, getPlayer });
    this.active = null;
  }
  /** Call after a sector loads and after each politics tick. */
  check(sysId) {
    if (this.active) return;
    const f = this.P.frontAt(sysId);
    if (f) this.spawn(f);
  }
  /** Fleet composition scales with the power's strength; pirates field raiders. */
  fleet(power) {
    const str = this.P.s.str[power] || 30, pirate = POWERS[power].pirate;
    const n = Math.max(2, Math.min(7, Math.round(str / 40) + 1));
    const heavy = str > 260 ? ['npcBattlecruiser', 'npcCarrier', 'talonDreadnought'] : str > 170 ? ['npcHeavyCruiser', 'npcCarrier'] : str > 110 ? ['npcHeavyCruiser'] : [];
    const line = pirate ? ['raider', 'corvette', 'raider', 'destroyer'] : ['frigate', 'destroyer', 'corvette', 'frigate', 'destroyer'];
    const list = [];
    if (!pirate && heavy.length) list.push(heavy[(Math.random() * heavy.length) | 0]);
    while (list.length < n) list.push(line[list.length % line.length]);
    return list;
  }
  spawn(f) {
    f.live = true;
    const st = this.world.pois.find((q) => q.kind === 'station');
    const pl = this.getPlayer();
    if (st) _p.copy(st.pos).addScaledVector(_d.subVectors(pl.pos, st.pos).normalize(), st.radius + 1800);
    else _p.copy(pl.pos).addScaledVector(pl.physics.fwd, 3500);
    _p.y = pl.pos.y;
    const axis = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    const ships = { a: [], d: [] };
    for (const [side, power, sign] of [['a', f.a, 1], ['d', f.d, -1]]) {
      const ids = this.fleet(power), base = _p.clone().addScaledVector(axis, 1300 * sign);
      ids.forEach((id, i) => {
        const pos = base.clone().add(new THREE.Vector3((i - ids.length / 2) * 260, (Math.random() - 0.5) * 120, (Math.random() - 0.5) * 300));
        const yaw = Math.atan2(sign * axis.x, sign * axis.z);
        const s = this.spawnShip(id, power, null, pos, yaw, { warp: side === 'a', name: `${POWERS[power].short}-${String(10 + i * 7 + (side === 'a' ? 1 : 3)).padStart(2, '0')}` });
        s.battle = f; ships[side].push(s);
      });
    }
    this.active = { front: f, ships, t: 0, center: _p.clone() };
    this.hud.banner(`BATTLE FOR ${SYS[f.sys].name.toUpperCase()}`, `${POWERS[f.a].name.toUpperCase()} ⚔ ${POWERS[f.d].name.toUpperCase()}`, 3.5);
  }
  update(dt) {
    const A = this.active; if (!A) return;
    A.t += dt;
    const aliveA = A.ships.a.filter((s) => s.alive).length, aliveD = A.ships.d.filter((s) => s.alive).length;
    let winner = null;
    if (!aliveA) winner = A.front.d; else if (!aliveD) winner = A.front.a;
    else if (A.t > 360) {           // stalemate: decide by remaining hull
      const hp = (l) => l.reduce((n, s) => n + (s.alive ? s.hull : 0), 0);
      winner = hp(A.ships.a) > hp(A.ships.d) ? A.front.a : A.front.d;
    }
    if (!winner) return;
    this.active = null;
    this.P.resolveFront(A.front, winner, true);
    this.hud.banner(`${POWERS[winner].name.toUpperCase()} WINS`, `THE BATTLE FOR ${SYS[A.front.sys].name.toUpperCase()}`, 3.5);
  }
  /** Leaving the system: the front goes back to the background simulation. */
  leave() {
    if (this.active) { this.active.front.live = false; this.active = null; }
  }
  marker() {
    const A = this.active; if (!A) return null;
    return { pos: A.center, name: `⚔ BATTLE · ${POWERS[A.front.a].short} vs ${POWERS[A.front.d].short}`, cls: 'enc', offscreen: true };
  }
  /** Space floating origin shift. */
  shift(delta) { if (this.active && this.active.center) this.active.center.sub(delta); }
}
