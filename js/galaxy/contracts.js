import { POWERS, POWER_IDS, isPirate } from '../config/powers.js';
import { SYS, SYSTEMS, SECTORS, route, colonyFor } from './galaxy.js';
import { mulberry32 } from '../core/utils.js';

/*
 * Mercenary / faction contracts, offered on station boards.
 *   hunt     destroy N ships of a faction (pirates, or an enemy the client is at war with)
 *   defend   win the live battle at a system the client is defending
 *   assault  take an enemy border system for the client (starts a front there)
 *   strike   descend on an enemy colony and destroy its ground defenses
 * Accepting a contract against a non-pirate makes that faction hostile to you until it ends.
 * Members of a power may only fight its enemies; freelancers can work for anyone.
 */
export const TYPE_NAME = { hunt: 'HUNT', defend: 'DEFEND', assault: 'ASSAULT', strike: 'STRIKE' };
const MAX_ACTIVE = 3;

export class Contracts {
  constructor(politics, hooks) { this.P = politics; this.hooks = hooks; }
  get list() { return this.P.s.p.contracts; }
  get p() { return this.P.s.p; }

  /** Can the player work for `client` against `target`? */
  allowed(client, target) {
    const f = this.p.f;
    if (this.P.hostile('player', client)) return false;
    if (!target || isPirate(target)) return true;
    if (target === f) return false;
    if (!f) return true;
    return client === f || ['treaty', 'alliance'].includes(this.P.status(client, f));
  }
  offers(sysId, client) {
    if (!client || isPirate(client) || !POWERS[client]) return [];
    const P = this.P, R = mulberry32((P.day * 977 + sysId.length * 131 + client.length * 17) | 0), out = [];
    const jumps = (to) => (route(sysId, to) || []).length - 1;
    const add = (o) => { if (this.allowed(client, o.target)) out.push({ id: `${o.type}-${o.target}-${o.sys || ''}-${P.day}-${out.length}`, client, ...o }); };
    const pirates = POWER_IDS.filter(isPirate);
    add({ type: 'hunt', target: pirates[(R() * pirates.length) | 0], count: 3 + ((R() * 3) | 0), reward: 0, sys: null });
    for (const e of P.enemies(client).filter((x) => !isPirate(x)).slice(0, 2)) add({ type: 'hunt', target: e, count: 3 + ((R() * 4) | 0), reward: 0, sys: null });
    for (const fr of P.s.fronts) {
      if (fr.d === client && !isPirate(fr.a)) add({ type: 'defend', target: fr.a, sys: fr.sys, reward: 2200 + 400 * Math.max(0, jumps(fr.sys)) });
    }
    for (const e of P.enemies(client).filter((x) => !isPirate(x))) {
      const border = SYSTEMS.filter((x) => P.owner(x.id) === e && x.lanes.some((v) => P.owner(v) === client));
      if (border.length) { const t = border[(R() * border.length) | 0]; add({ type: 'assault', target: e, sys: t.id, reward: 3500 + 450 * Math.max(0, jumps(t.id)) }); }
    }
    for (const e of P.enemies(client).filter((x) => !isPirate(x))) {   // colony strikes inside enemy space
      const near = SYSTEMS.filter((x) => P.owner(x.id) === e && x.lanes.some((v) => P.owner(v) === client || SYS[v].lanes.some((w) => P.owner(w) === client)));
      const targets = [];
      for (const x of near) for (const pl of SECTORS[x.id].planets) { const c = colonyFor(pl, x.id, e); if (c) targets.push([x.id, pl.name, c]); }
      if (targets.length) { const [sys, planet, c] = targets[(R() * targets.length) | 0]; add({ type: 'strike', target: e, sys, planet, colony: c.name, reward: 2600 + 900 * c.size + 400 * Math.max(0, jumps(sys)) }); }
    }
    for (const o of out) if (o.type === 'hunt') o.reward = o.count * (isPirate(o.target) ? 320 : 480);
    if (this.p.f === client) for (const o of out) o.reward = Math.round(o.reward * 1.2);
    return out.slice(0, 6);
  }
  describe(c) {
    const T = POWERS[c.target]?.name || c.target, S = c.sys ? SYS[c.sys].name : '';
    if (c.type === 'hunt') return `Destroy ${c.count} ${T} ships${c.done !== undefined ? ` (${c.done}/${c.count})` : ''}`;
    if (c.type === 'defend') return `Defend ${S} against the ${T}`;
    if (c.type === 'strike') return `Destroy the defenses of ${c.colony} on ${c.planet} (${S})`;
    return `Take ${S} from the ${T}`;
  }
  accept(o) {
    if (this.list.length >= MAX_ACTIVE) return 'CONTRACT LIMIT REACHED (3)';
    if (this.list.some((c) => c.id === o.id)) return 'ALREADY ACCEPTED';
    const c = { ...o, done: 0, expires: this.P.day + 14 };
    this.list.push(c);
    if (!isPirate(c.target)) this.P.addRep(c.target, -8);
    if (c.type === 'assault') this.P.forceFront(c.sys, c.client);
    this.refreshHostile();
  }
  abandon(id) {
    const i = this.list.findIndex((c) => c.id === id); if (i < 0) return;
    this.P.addRep(this.list[i].client, -5); this.list.splice(i, 1); this.refreshHostile();
  }
  refreshHostile() {
    this.p.hostile = {};
    for (const c of this.list) if (!isPirate(c.target)) this.p.hostile[c.target] = 1;
  }
  complete(c, ok, note = '') {
    const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1);
    if (ok) {
      this.P.addRep(c.client, 8);
      if (this.p.f === c.client) this.p.merit += c.type === 'hunt' ? 30 : c.type === 'strike' ? 60 : 80;
      this.hooks.reward(c.reward, `CONTRACT COMPLETE · ${POWERS[c.client].short}`);
    } else {
      this.P.addRep(c.client, -4);
      this.hooks.banner('CONTRACT FAILED', note || this.describe(c).toUpperCase());
    }
    this.refreshHostile();
  }
  onKill(side) {
    for (const c of [...this.list]) if (c.type === 'hunt' && c.target === side) { c.done++; if (c.done >= c.count) this.complete(c, true); else this.hooks.toast(`${this.describe(c).toUpperCase()}`); }
  }
  /** All ground defenses of a colony were destroyed. */
  onStrike(sys, planet) {
    for (const c of [...this.list]) if (c.type === 'strike' && c.sys === sys && c.planet === planet) this.complete(c, true);
  }
  /** A front was resolved somewhere. */
  onFront(front, winner, live) {
    for (const c of [...this.list]) {
      if ((c.type !== 'defend' && c.type !== 'assault') || c.sys !== front.sys) continue;
      if (!live) { this.complete(c, false, `${SYS[c.sys].name.toUpperCase()} WAS DECIDED WITHOUT YOU`); continue; }
      this.complete(c, winner === c.client);
    }
  }
  tick() {
    for (const c of [...this.list]) if (this.P.day > c.expires) this.complete(c, false, 'CONTRACT EXPIRED');
  }
  /** Ticker text for the most relevant contract. */
  ticker(sysId) {
    const c = this.list.find((x) => x.sys === sysId) || this.list[0];
    return c ? `⚔ ${POWERS[c.client].short}: ${this.describe(c)}` : '';
  }
}
