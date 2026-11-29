import * as THREE from 'three';
import { rr } from '../core/utils.js';

const pick = (a) => a[(Math.random() * a.length) | 0];

/**
 * Ambient traffic: civilian haulers run between gates and stations, mining barges work the
 * asteroid fields, and the system owner's patrols sweep between landmarks. Kept to a small
 * live count so it stays cheap on phones.
 */
export class TrafficDirector {
  constructor({ combat, world, spawnShip, warpOut, fx, owner }) {
    Object.assign(this, { combat, world, spawnShip, warpOut, fx, owner });
    this.ships = []; this.t = 0; this.patrolT = 0;
  }
  reset() { this.ships = []; this.t = rr(2, 5); this.patrolT = rr(8, 20); }
  pois(kind) { const P = this.player && this.player(); return this.world.pois.filter((p) => p.kind === kind && (!P || p.pos.distanceTo(P.pos) < 2.5e6)); }
  standoff(p, out = new THREE.Vector3()) {
    if (p.kind === 'gate') return out.copy(p.pos).addScaledVector(p.normal, 700);
    const a = Math.random() * Math.PI * 2;
    return out.set(Math.cos(a), rr(-0.1, 0.1), Math.sin(a)).multiplyScalar(p.radius + 500).add(p.pos);
  }
  /** Insert detour points so no leg of the route cuts through a planet. */
  route(start, pts) {
    const planets = this.world.pois.filter((p) => p.kind === 'planet');
    const out = []; let a = start;
    const ab = new THREE.Vector3(), ap = new THREE.Vector3(), c = new THREE.Vector3();
    for (const b of pts) {
      for (let guard = 0; guard < 3; guard++) {
        let hit = null;
        for (const pl of planets) {
          ab.subVectors(b, a); const L2 = ab.lengthSq() || 1;
          const t = Math.max(0, Math.min(1, ap.subVectors(pl.pos, a).dot(ab) / L2));
          c.copy(a).addScaledVector(ab, t);
          if (c.distanceTo(pl.pos) < pl.radius * 1.15 + 400) { hit = pl; break; }
        }
        if (!hit) break;
        const off = c.clone().sub(hit.pos); off.y = 0;
        if (off.lengthSq() < 1) off.set(-ab.z, 0, ab.x);
        const det = hit.pos.clone().add(off.normalize().multiplyScalar(hit.radius * 1.35 + 900));
        out.push(det); a = det;
      }
      out.push(b); a = b;
    }
    return out;
  }
  /** Spawn at a POI: warp in at gates, undock (slow) at stations. */
  launch(id, side, from, waypoints, opts = {}) {
    const pos = this.standoff(from);
    waypoints = this.route(pos, waypoints);
    const yaw = Math.atan2(-(waypoints[0].x - pos.x), -(waypoints[0].z - pos.z));
    const s = this.spawnShip(id, side, null, pos, yaw, { warp: from.kind === 'gate', side, ...opts });
    const ai = s.ai; ai.waypoints = waypoints; ai.wpIndex = 0; ai.arriveRadius = opts.arrive || 900;
    ai.traffic = true; ai.leash = opts.leash || null;
    ai.onArrive = (a) => {
      if (a.wpIndex < a.waypoints.length) return;
      if (opts.loop) { a.wpIndex = 0; return; }
      this.warpOut(s);                                 // jumped out / docked
    };
    this.ships.push(s);
    return s;
  }
  civilian() {
    const gates = this.pois('gate'), stations = this.pois('station'), fields = this.pois('field');
    const ends = gates.concat(stations);
    if (ends.length < 2 && !(fields.length && ends.length)) return;
    if (fields.length && Math.random() < 0.35) {        // mining run: station/gate → field (work it) → back
      const home = pick(ends), f = pick(fields);
      const work = [];
      for (let i = 0; i < 3; i++) work.push(new THREE.Vector3(rr(-1, 1), rr(-0.15, 0.15), rr(-1, 1)).multiplyScalar(f.radius * 0.5).add(f.pos));
      const back = pick(ends);
      this.launch('miner', 'civil', home, [...work, this.standoff(back)]);
      return;
    }
    const a = pick(ends); let b = pick(ends); let n = 0;
    while (b === a && n++ < 6) b = pick(ends);
    if (a === b) return;
    this.launch('hauler', 'civil', a, [this.standoff(b)], { arrive: 800 });
  }
  patrol(own) {
    const pts = this.world.pois.filter((p) => p.kind !== 'field' || Math.random() < 0.5);
    if (pts.length < 2) return;
    const route = []; const used = new Set();
    for (let i = 0; i < 3 && used.size < pts.length; i++) { let p; do p = pick(pts); while (used.has(p)); used.add(p); route.push(this.standoff(p)); }
    const gates = this.pois('gate'); const from = gates.length ? pick(gates) : pick(pts);
    const lead = this.launch(pick(['frigate', 'destroyer', 'npcHeavyCruiser']), own, from, route, { loop: true, leash: 2600, arrive: 1100 });
    const wing = this.launch(pick(['frigate', 'corvette']), own, from, lead.ai.waypoints.map((v) => v.clone().add(new THREE.Vector3(rr(-200, 200), rr(-60, 60), rr(-200, 200)))), { loop: true, leash: 2600, arrive: 1100 });
    wing.ai.wpIndex = 0; lead.patrol = wing.patrol = true;
  }
  update(dt) {
    const P = this.player && this.player();
    for (const s of this.ships) if (s.alive && P && s.pos.distanceTo(P.pos) > 4e6) { s.alive = false; s.removed = true; s.model.root.visible = false; }
    this.ships = this.ships.filter((s) => s.alive);
    const busy = this.combat.ships.filter((s) => s.alive).length;
    const civ = this.ships.filter((s) => !s.patrol).length, pat = this.ships.length - civ;
    this.t -= dt; this.patrolT -= dt;
    if (this.t <= 0) {
      this.t = rr(14, 26);
      if (civ < 3 && busy < 16) this.civilian();
    }
    if (this.patrolT <= 0) {
      this.patrolT = rr(45, 80);
      const own = this.owner();
      if (own && pat < 2 && busy < 14) this.patrol(own);
    }
  }
}
