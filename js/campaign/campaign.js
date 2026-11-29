import * as THREE from 'three';
import { MISSIONS } from '../config/campaign.js';
import { SECTORS } from '../galaxy/galaxy.js';

const _v = new THREE.Vector3();

/** Shortest gate route: returns the next sector to jump to on the way from → to. */
export function nextHop(from, to) {
  if (from === to) return null;
  const prev = { [from]: null }, queue = [from];
  while (queue.length) {
    const s = queue.shift();
    for (const g of SECTORS[s].gates) if (!(g.to in prev)) { prev[g.to] = s; queue.push(g.to); }
  }
  if (!(to in prev)) return null;
  let cur = to; while (prev[cur] !== from) cur = prev[cur];
  return cur;
}

/**
 * Campaign mission tracker. Fed game events (dock, kill, hire, encounter, sector) and drives
 * scripted assault battles. Progress lives in save.campaign.
 */
export class Campaign {
  constructor(save, hooks) {
    this.save = save; this.s = save.campaign; this.hooks = hooks;
    this.assault = null; // { ships, spawned } for the active assault objective
  }
  get done() { return this.s.done || this.s.mission >= MISSIONS.length; }
  get mission() { return this.done ? null : MISSIONS[this.s.mission]; }
  get objective() { const m = this.mission; return m ? m.objectives[this.s.step] : null; }
  progressText() {
    const o = this.objective; if (!o) return '';
    return o.count > 1 ? ` (${this.s.progress}/${o.count})` : '';
  }
  /** One-line tracker text for the HUD. */
  text() {
    if (this.done) return '◆ CAMPAIGN COMPLETE · THE RED TALON IS BROKEN';
    const o = this.objective;
    return `◆ ${this.mission.title.toUpperCase()}: ${o.text}${this.progressText()}`;
  }
  event(type, data = {}) {
    const o = this.objective; if (!o) return;
    const inSector = !o.sector || o.sector === data.sector;
    switch (o.type) {
      case 'dock': if (type === 'dock' && (!o.station || o.station === data.poiId) && inSector) this.advance(); break;
      case 'hire': if (type === 'hire') this.advance(); break;
      case 'sector': if (type === 'sector' && data.sector === o.sector) this.advance(); break;
      case 'kill': if (type === 'kill' && inSector) this.bump(o); break;
      case 'encounter': if (type === 'encounter' && data.ok && data.kind === o.kind && inSector) this.bump(o); break;
      default: break;
    }
  }
  bump(o) {
    this.s.progress++;
    if (this.s.progress >= (o.count || 1)) this.advance();
    else { this.hooks.onProgress(this); this.hooks.persist(); }
  }
  advance() {
    const m = this.mission;
    this.s.progress = 0; this.s.step++; this.assault = null;
    if (this.s.step >= m.objectives.length) {
      this.s.step = 0; this.s.mission++;
      if (this.s.mission >= MISSIONS.length) this.s.done = true;
      this.hooks.onMissionComplete(m, this);
    } else this.hooks.onObjective(this);
    this.hooks.persist();
  }
  /** Skip straight to a mission (debug / testing). */
  jump(i) { this.s.mission = i; this.s.step = 0; this.s.progress = 0; this.s.done = false; this.assault = null; }
  /** Scripted assaults: spawn the fleet when the player approaches; complete when it is destroyed. */
  update(dt, ctx) {
    const o = this.objective;
    if (!o || o.type !== 'assault') return;
    if (ctx.sector !== o.sector) { this.assault = null; return; }
    const pos = ctx.world ? ctx.world.fromHub(o.pos, _v) : _v.fromArray(o.pos);
    if (!this.assault) {
      if (ctx.player.pos.distanceTo(pos) < 5500) {
        const ships = [];
        for (const [id, n, opts] of o.fleet) {
          for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, r = id === 'talonDreadnought' ? 0 : 500 + Math.random() * 600;
            const p = pos.clone().add(new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.5) * 200, Math.sin(a) * r));
            ships.push(ctx.spawnShip(id, 'talon', 1, p, Math.random() * 6, { ...(opts || {}), warp: false }));
          }
        }
        this.assault = { ships };
        this.hooks.onAssault(o, this);
      }
    } else if (this.assault.ships.every((s) => !s.alive)) this.advance();
  }
  /** Where the current objective wants you to go: { name, pos } or null. */
  target(world) {
    const o = this.objective; if (!o) return null;
    const here = world.def.id;
    const want = o.sector || (o.type === 'dock' && o.station ? null : null);
    if (want && want !== here) {
      const hop = nextHop(here, want); const gate = hop && world.gateTo(hop);
      return gate ? { id: gate.id, name: gate.name, pos: gate.pos, kind: 'gate', radius: gate.radius, type: 'poi' } : null;
    }
    if (o.type === 'dock') {
      const p = o.station ? world.poi(o.station) : world.pois.find((q) => q.kind === 'station' && q.dockable);
      return p ? { id: p.id, name: p.name, pos: p.pos, kind: 'station', radius: p.radius, type: 'poi' } : null;
    }
    if (o.type === 'assault') return { id: 'mission', name: o.name, pos: world.fromHub ? world.fromHub(o.pos) : new THREE.Vector3().fromArray(o.pos), kind: 'mission', radius: 1500, type: 'mission' };
    return null;
  }
}
