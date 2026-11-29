import * as THREE from 'three';
import { POWERS, POWER_IDS, isPirate } from '../config/powers.js';
import { SURF } from './terrain.js';

const rr = (a, b) => a + (b - a) * Math.random();

/*
 * What happens on the ground. Chosen when you descend:
 *   strike   the colony belongs to someone hostile to you: its batteries and garrison open fire;
 *            knock out every emplacement to cripple the colony.
 *   defend   a friendly/neutral colony; sometimes raiders (hostile to both of you) hit it while you're there.
 *   outpost  an uncolonized world with a pirate den dug in.
 *   quiet    nothing but terrain.
 */
export class SurfaceDirector {
  constructor(api) {
    this.api = api;   // { combat, spawnShip, politics, hud, reward, contracts, battles, getPlayer, sysId, pirateFor }
    this.kind = 'quiet'; this.done = false; this.batteries = []; this.garrison = []; this.raiders = []; this.t = 0;
  }
  setup(planet, colony, outpost, info) {
    const A = this.api, P = A.politics;
    this.planet = planet; this.colony = colony; this.info = info;
    const site = info.site, c = new THREE.Vector3(site.x, site.h ?? 0, site.z);
    this.center = c;
    const fac = colony ? colony.faction : outpost ? outpost.faction : null;
    this.faction = fac;
    if (fac) this.batteries = info.batterySpots.map((p, i) => this.emplace(i % 3 === 2 ? 'missileBattery' : 'groundBattery', fac, p));
    if (!fac) { this.kind = 'quiet'; this.done = true; A.hud.banner(planet.name.toUpperCase(), 'UNINHABITED WORLD · CLIMB HIGH TO RETURN TO ORBIT', 4); return; }
    const hostile = P.hostile('player', fac);
    if (outpost) {
      this.kind = 'outpost';
      this.garrison = this.patrol(['raider', 'raider'], fac, 1600);
      A.hud.banner('PIRATE OUTPOST', `${POWERS[fac].short} GUNS DUG IN ON ${planet.name.toUpperCase()}`, 4);
    } else if (hostile) {
      this.kind = 'strike';
      const fleet = colony.pirate ? ['raider', 'raider', 'corvette'] : A.battles.fleet(fac);
      this.garrison = this.patrol(fleet.slice(0, 1 + colony.size), fac, site.r + 1200);
      A.hud.banner(`${colony.name.toUpperCase()} · HOSTILE`, `${POWERS[fac]?.name.toUpperCase() || ''} DEFENSES ENGAGING`, 4);
    } else {
      this.kind = 'defend';
      if (POWERS[fac] && !colony.pirate) this.garrison = this.patrol(A.battles.fleet(fac).slice(0, colony.size > 2 ? 2 : 1), fac, site.r + 1500);
      const foes = POWER_IDS.filter((f) => f !== fac && P.hostile(f, fac) && P.hostile('player', f) && (isPirate(f) || P.atWar(f, fac)));
      const pir = A.pirateFor();
      const raider = foes.find((f) => !isPirate(f)) || (P.hostile('player', pir) && P.hostile(pir, fac) ? pir : null);
      this.raidT = raider && Math.random() < (foes.some((f) => !isPirate(f)) ? 0.7 : 0.5) ? rr(20, 40) : null;
      this.raidBy = raider;
      if (this.raidT === null) this.done = true;
      A.hud.banner(colony.name.toUpperCase(), `${POWERS[fac]?.name.toUpperCase() || 'INDEPENDENT SETTLERS'} · POP. ${['', 'OUTPOST', 'TOWNSHIP', 'CITY'][colony.size]}`, 4);
    }
  }
  emplace(id, fac, p) {
    // the entity's origin sits at the bunker's centre so leads and locks aim at the guns, not the dirt
    const s = this.api.spawnShip(id, fac, null, p.clone().setY(p.y + 14), Math.random() * 6, { warp: false, side: fac });
    for (const c of s.model.root.children) c.position.y -= 14;
    for (const h of s.hitLocal) h.c.y -= 14;
    s.model.root.updateMatrixWorld(true); s.updateHitSpheres();
    s.emplacement = true;
    return s;
  }
  /** Garrison flying a loop around the settlement. */
  patrol(ids, fac, radius) {
    const c = this.center, wps = [];
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; wps.push(new THREE.Vector3(c.x + Math.cos(a) * radius, c.y + 650, c.z + Math.sin(a) * radius)); }
    return ids.map((id, i) => {
      const a = rr(0, 6.28), p = new THREE.Vector3(c.x + Math.cos(a) * radius, c.y + 600 + i * 60, c.z + Math.sin(a) * radius);
      const s = this.api.spawnShip(id, fac, null, p, a + Math.PI / 2, { warp: false, side: fac });
      s.ai.waypoints = wps; s.ai.wpIndex = i % 4; s.ai.arriveRadius = 500; s.ai.leash = 4200;
      s.ai.onArrive = (ai) => { if (ai.wpIndex >= ai.waypoints.length) ai.wpIndex = 0; };
      return s;
    });
  }
  raid() {
    const A = this.api, fac = this.raidBy, n = 3 + this.colony.size + (Math.random() < 0.5 ? 1 : 0);
    const ids = isPirate(fac) ? ['raider', 'corvette', 'raider', 'raider', 'destroyer', 'corvette'] : A.battles.fleet(fac);
    const a = rr(0, 6.28), c = this.center;
    for (let i = 0; i < n; i++) {
      const d = 7000 + i * 200, x = c.x + Math.cos(a + i * 0.12) * d, z = c.z + Math.sin(a + i * 0.12) * d;
      const s = A.spawnShip(ids[i % ids.length], fac, null, new THREE.Vector3(x, c.y + 1200, z), Math.atan2(-(c.x - x), -(c.z - z)), { side: fac });
      this.raiders.push(s);
    }
    A.hud.banner(`${this.colony.name.toUpperCase()} UNDER ATTACK`, `${POWERS[fac].short} RAIDERS INBOUND · DEFEND THE COLONY`, 4);
  }
  update(dt) {
    if (this.done) return;
    const A = this.api, P = A.politics;
    this.t += dt;
    const guns = this.batteries.filter((s) => s.alive).length;
    if (this.kind === 'strike' || this.kind === 'outpost') {
      if (guns === 0) {
        this.done = true;
        const n = this.batteries.length, base = this.kind === 'outpost' ? 1400 : 500 * n + 600 * (this.colony?.size || 1);
        A.reward(base, this.kind === 'outpost' ? 'PIRATE OUTPOST DESTROYED' : `${this.colony.name.toUpperCase()} DEFENSES DESTROYED`);
        if (this.kind === 'strike' && POWERS[this.faction]) {
          P.s.str[this.faction] = Math.max(5, (P.s.str[this.faction] || 30) - 6 * this.colony.size);
          P.news(`Orbital raid cripples ${this.colony.name} on ${this.planet.name}; the ${POWERS[this.faction].name} lose a colony's defenses.`, 'war', [this.faction]);
          A.contracts.onStrike(A.sysId(), this.planet.name);
        }
      }
    } else if (this.kind === 'defend') {
      if (this.raidT !== null && this.raidT !== undefined) {
        this.raidT -= dt;
        if (this.raidT <= 0) { this.raidT = null; this.raid(); }
        return;
      }
      const left = this.raiders.filter((s) => s.alive).length;
      if (!left) {
        this.done = true;
        A.reward(700 + 260 * this.raiders.length, `${this.colony.name.toUpperCase()} DEFENDED`);
        if (POWERS[this.faction]) P.addRep(this.faction, 6);
      } else if (guns === 0 && this.batteries.length) {
        this.done = true; this.failed = true;
        A.hud.banner('COLONY DEFENSES FELL', `${this.colony.name.toUpperCase()} IS DEFENSELESS`, 4);
        if (POWERS[this.faction]) P.addRep(this.faction, -2);
      }
    }
  }
  get text() {
    const guns = this.batteries.filter((s) => s.alive).length, n = this.batteries.length;
    if (this.kind === 'strike') return this.done ? `☄ ${this.colony.name}: DEFENSES DOWN · CLIMB TO ORBIT` : `☄ STRIKE ${this.colony.name}: ${n - guns}/${n} EMPLACEMENTS DESTROYED`;
    if (this.kind === 'outpost') return this.done ? '☠ OUTPOST DESTROYED · CLIMB TO ORBIT' : `☠ PIRATE OUTPOST: ${n - guns}/${n} EMPLACEMENTS DESTROYED`;
    if (this.kind === 'defend') {
      if (this.raidT) return `◉ ${this.colony.name} · ${POWERS[this.faction]?.short || 'INDEPENDENT'} COLONY`;
      const left = this.raiders.filter((s) => s.alive).length;
      if (this.done) return this.failed ? `◉ ${this.colony.name}: DEFENSES FELL` : `◉ ${this.colony.name}: SECURE`;
      return `🛡 DEFEND ${this.colony.name}: ${left} RAIDER${left === 1 ? '' : 'S'} · ${guns}/${n} GUNS UP`;
    }
    return `${this.planet.name.toUpperCase()} · SURFACE`;
  }
  /** Map edge: steer the player back inside. Returns true when outside. */
  static edge(p) { return Math.hypot(p.pos.x, p.pos.z) > SURF.play; }
}
