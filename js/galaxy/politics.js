import { POWERS, POWER_IDS, isPirate, affinity, RANKS, rankFor } from '../config/powers.js';
import { SYSTEMS, SYS, sectorOfStar } from './galaxy.js';
import { mulberry32 } from '../core/utils.js';

/*
 * Galactic politics simulation (one tick = one "day", run every ~25 s of open-world play).
 *
 * Relations −100…100 drift toward each pair's ideological affinity, pushed by borders, trade, pacts and
 * shared enemies. Pair status machine:
 *     peace ⇄ treaty ⇄ alliance          peace → war → ceasefire → peace (or war again)
 * plus an independent trade agreement flag. Wars open fronts on border systems that resolve into
 * captures; a front in the player's system is fought live (see battles.js). Pirates are at permanent war.
 *
 * Player standing: reputation per power, optional membership (rank/merit/salary), contract hostility flags.
 * State lives in save.galaxy and is fully serialisable.
 */
const STATUS_TEXT = { war: 'WAR', ceasefire: 'CEASEFIRE', peace: 'PEACE', treaty: 'TREATY', alliance: 'ALLIANCE' };
export { STATUS_TEXT };
const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const PAIRS = [];
for (let i = 0; i < POWER_IDS.length; i++) for (let j = i + 1; j < POWER_IDS.length; j++) PAIRS.push([POWER_IDS[i], POWER_IDS[j]]);

export class Politics {
  constructor(save) {
    if (!save.galaxy || save.galaxy.v !== 1) save.galaxy = Politics.initial();
    this.s = save.galaxy;
    this.listeners = [];
    this.rng = Math.random;
    this.recount();
  }
  on(fn) { this.listeners.push(fn); }
  emit(ev) { for (const f of this.listeners) f(ev); }

  /* ---------------- initial state ---------------- */
  static initial() {
    const R = mulberry32(4242), owner = {};
    // territories: each capital claims the real stars nearest to it (size-weighted), so crowded cores split fairly
    const claimed = {}, caps = {};
    for (const f of POWER_IDS) { const cap = sectorOfStar(POWERS[f].capital); if (SYS[cap]) { caps[f] = SYS[cap]; owner[cap] = f; claimed[f] = 1; } }
    const cand = [];
    for (const sys of SYSTEMS) for (const f of Object.keys(caps)) {
      const c = caps[f], d = Math.hypot(sys.x - c.x, sys.y - c.y, sys.z - c.z);
      if (d < 9) cand.push([d / Math.sqrt(POWERS[f].size) * (0.85 + R() * 0.3), f, sys.id]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, f, id] of cand) if (!owner[id] && claimed[f] < POWERS[f].size) { owner[id] = f; claimed[f]++; }
    const rel = {}, st = {}, since = {}, trade = {};
    for (const [a, b] of PAIRS) {
      const k = key(a, b);
      if (isPirate(a) || isPirate(b)) { rel[k] = -100; st[k] = 'war'; since[k] = 0; continue; }
      rel[k] = affinity(a, b) + Math.round((R() - 0.5) * 30);
      st[k] = rel[k] > 40 ? 'treaty' : 'peace'; since[k] = 0;
      if (rel[k] > 15 && POWERS[a].trade * POWERS[b].trade > 0.3) trade[k] = 1;
    }
    // two opening wars between the most hostile neighbours
    const s = { v: 1, day: 1, owner, rel, st, since, trade, str: {}, fronts: [], news: [],
      p: { f: 'aegis', merit: 0, rep: Object.fromEntries(POWER_IDS.map((f) => [f, isPirate(f) ? -100 : 0])), hostile: {}, contracts: [], joined: 1 } };
    s.p.rep.aegis = 40; s.p.rep.terran = 15;
    for (const f of POWER_IDS) s.str[f] = 40 + (claimed[f] || 0) * 2;
    const tmp = new Politics({ galaxy: s });
    const cands = PAIRS.filter(([a, b]) => !isPirate(a) && !isPirate(b) && tmp.borders(a, b) > 0).sort((p, q) => s.rel[key(...p)] - s.rel[key(...q)]);
    for (const [a, b] of cands.slice(0, 2)) { s.st[key(a, b)] = 'war'; s.rel[key(a, b)] = Math.min(s.rel[key(a, b)], -60); s.news.unshift([1, `${POWERS[a].name} and ${POWERS[b].name} are at war.`, 'war']); }
    s.news.unshift([1, 'Galactic news service online. Relations between the powers are tense.', 'info']);
    return s;
  }

  /* ---------------- queries ---------------- */
  get day() { return this.s.day; }
  owner(sys) { return this.s.owner[sys] || null; }
  rel(a, b) { return a === b ? 100 : this.s.rel[key(a, b)] ?? 0; }
  status(a, b) { return a === b ? 'alliance' : this.s.st[key(a, b)] || 'peace'; }
  trading(a, b) { return !!this.s.trade[key(a, b)]; }
  atWar(a, b) { return this.status(a, b) === 'war'; }
  enemies(f) { return POWER_IDS.filter((o) => o !== f && this.atWar(f, o)); }
  recount() {
    this.count = Object.fromEntries(POWER_IDS.map((f) => [f, 0]));
    for (const f of Object.values(this.s.owner)) if (f in this.count) this.count[f]++;
  }
  systemsOf(f) { return SYSTEMS.filter((s) => this.s.owner[s.id] === f).map((s) => s.id); }
  /** Number of lanes joining territory a to territory b. */
  borders(a, b) {
    let n = 0;
    for (const s of SYSTEMS) if (this.s.owner[s.id] === a) for (const v of s.lanes) if (this.s.owner[v] === b) n++;
    return n;
  }
  isBorder(sys) {
    const f = this.owner(sys); if (!f) return true;
    return SYS[sys].lanes.some((v) => this.s.owner[v] && this.s.owner[v] !== f && this.atWar(f, this.s.owner[v]));
  }
  frontAt(sys) { return this.s.fronts.find((x) => x.sys === sys) || null; }

  /* ---------------- player standing & hostility ---------------- */
  get player() { return this.s.p; }
  rep(f) { return this.s.p.rep[f] ?? 0; }
  addRep(f, d) { if (!POWERS[f] || isPirate(f)) return; this.s.p.rep[f] = Math.max(-100, Math.min(100, this.rep(f) + d)); }
  rank() { return rankFor(this.s.p.merit); }
  rankName() { return RANKS[this.rank()][0]; }
  /** Is side a hostile to side b? Sides: power ids, 'player', 'civil'. */
  hostile(a, b) {
    if (a === b) return false;
    if (a === 'player' || b === 'player') {
      const o = a === 'player' ? b : a;
      if (o === 'civil') return false;
      if (isPirate(o)) return true;
      if (!POWERS[o]) return false;
      const p = this.s.p;
      if (p.hostile[o]) return true;
      if (p.f && p.f !== o && this.atWar(p.f, o)) return true;
      if (p.f === o) return false;
      return this.rep(o) <= -50;
    }
    if (a === 'civil' || b === 'civil') return isPirate(a) || isPirate(b);
    if (!POWERS[a] || !POWERS[b]) return false;
    return this.atWar(a, b);
  }
  /** Player-facing stance toward a power: 'member' | 'ally' | 'friendly' | 'neutral' | 'hostile'. */
  stance(f) {
    const p = this.s.p;
    if (p.f === f) return 'member';
    if (this.hostile('player', f)) return 'hostile';
    if (p.f && ['treaty', 'alliance'].includes(this.status(p.f, f))) return 'ally';
    return this.rep(f) >= 25 ? 'friendly' : 'neutral';
  }
  canJoin(f) {
    if (isPirate(f) || this.s.p.f) return false;
    return this.rep(f) >= 15 && !this.hostile('player', f);
  }
  join(f) { const p = this.s.p; p.f = f; p.merit = 0; p.joined = this.s.day; this.addRep(f, 10); this.news(`A new captain has sworn service to the ${POWERS[f].name}.`, 'player'); }
  leave() { const p = this.s.p, f = p.f; if (!f) return; this.addRep(f, -25); p.f = null; p.merit = 0; this.news(`A captain has resigned from the ${POWERS[f].name}.`, 'player'); }
  /** Player destroyed a ship of side `f` in system `sys`. */
  onKill(f, sys) {
    if (!POWERS[f]) return;
    const p = this.s.p;
    if (!isPirate(f)) this.addRep(f, -6);
    for (const o of POWER_IDS) if (o !== f && !isPirate(o) && this.atWar(o, f)) this.addRep(o, isPirate(f) ? 1 : 2);
    if (p.f && (this.atWar(p.f, f) || isPirate(f))) p.merit += isPirate(f) ? 8 : 15;
  }

  /* ---------------- simulation ---------------- */
  news(text, kind = 'info', involves = []) {
    this.s.news.unshift([this.s.day, text, kind]); if (this.s.news.length > 60) this.s.news.length = 60;
    this.emit({ type: 'news', text, kind, involves });
  }
  setStatus(a, b, st) { const k = key(a, b); this.s.st[k] = st; this.s.since[k] = this.s.day; }
  declareWar(a, b, why = '') {
    this.setStatus(a, b, 'war'); delete this.s.trade[key(a, b)];
    this.news(`${POWERS[a].name} declares war on ${POWERS[b].name}${why}.`, 'war', [a, b]);
    // alliances pull partners in
    for (const o of POWER_IDS) {
      if (o === a || o === b || isPirate(o)) continue;
      if (this.status(o, b) === 'alliance' && !this.atWar(o, a)) { this.setStatus(o, a, 'war'); this.news(`${POWERS[o].name} honours its alliance and joins the war against ${POWERS[a].name}.`, 'war', [o, a]); }
    }
  }
  tick() {
    const s = this.s, R = this.rng; s.day++;
    this.recount();
    // economy
    for (const f of POWER_IDS) {
      const deals = POWER_IDS.filter((o) => this.trading(f, o)).length;
      const cap = 60 + this.count[f] * 5;
      s.str[f] = Math.min(cap, (s.str[f] || 0) + this.count[f] * 0.5 + deals * 1.5 + (isPirate(f) ? 2 : 0));
    }
    // relations & diplomacy
    for (const [a, b] of PAIRS) {
      if (isPirate(a) || isPirate(b)) continue;
      const k = key(a, b), st = s.st[k] || 'peace', days = s.day - (s.since[k] || 0);
      const shared = POWER_IDS.some((o) => o !== a && o !== b && !isPirate(o) && this.atWar(a, o) && this.atWar(b, o));
      const bord = Math.min(4, this.borders(a, b));
      let target = affinity(a, b) - 10 - bord * 7 + (s.trade[k] ? 15 : 0) + (shared ? 15 : 0)
        + ({ war: -35, ceasefire: -15, peace: 0, treaty: 10, alliance: 20 }[st]);
      s.rel[k] = Math.round(Math.max(-100, Math.min(100, s.rel[k] + (target - s.rel[k]) * 0.08 + (R() - 0.5) * 8)));
      const r = s.rel[k], A = POWERS[a], B = POWERS[b];
      const aggressor = A.aggression * (s.str[a] || 1) >= B.aggression * (s.str[b] || 1) ? a : b, victim = aggressor === a ? b : a;
      if (st === 'peace') {
        if (r < -40 && bord > 0 && R() < 0.05 + POWERS[aggressor].aggression * 0.12) this.declareWar(aggressor, victim, r < -70 ? ' citing border provocations' : '');
        else if (r > 30 && R() < 0.1) { this.setStatus(a, b, 'treaty'); this.news(`${A.name} and ${B.name} sign a non-aggression treaty.`, 'treaty', [a, b]); }
      } else if (st === 'treaty') {
        if (r > 70 && shared && R() < 0.12) { this.setStatus(a, b, 'alliance'); this.news(`${A.name} and ${B.name} form a military alliance.`, 'treaty', [a, b]); }
        else if (r < 5 && R() < 0.2) { this.setStatus(a, b, 'peace'); this.news(`The treaty between ${A.name} and ${B.name} has lapsed.`, 'info', [a, b]); }
      } else if (st === 'alliance') {
        if (r < 30 && R() < 0.25) { this.setStatus(a, b, 'treaty'); this.news(`${A.name} and ${B.name} downgrade their alliance.`, 'info', [a, b]); }
      } else if (st === 'war') {
        const ratio = (s.str[a] + 1) / (s.str[b] + 1), lopsided = ratio > 3 || ratio < 1 / 3;
        if (days > 5 && R() < 0.03 + days * 0.006 + (r > -30 ? 0.15 : 0) + (lopsided ? 0.1 : 0)) {
          this.setStatus(a, b, 'ceasefire'); s.cf = s.cf || {}; s.cf[k] = s.day + 6 + ((R() * 6) | 0);
          s.fronts = s.fronts.filter((f) => !((f.a === a && f.d === b) || (f.a === b && f.d === a)));
          this.news(`${A.name} and ${B.name} agree to a ceasefire.`, 'peace', [a, b]);
        }
      } else if (st === 'ceasefire') {
        if (r < -75 && R() < 0.12) this.declareWar(aggressor, victim, ', breaking the ceasefire');
        else if (s.day >= (s.cf?.[k] || 0)) { this.setStatus(a, b, 'peace'); this.news(`The ceasefire between ${A.name} and ${B.name} becomes a lasting peace.`, 'peace', [a, b]); }
      }
      // trade
      const nst = s.st[k];
      if (!s.trade[k] && nst !== 'war' && nst !== 'ceasefire' && r > 10 && A.trade * B.trade > 0.25 && R() < 0.08) {
        s.trade[k] = 1; this.news(`${A.name} and ${B.name} sign a trade agreement.`, 'trade', [a, b]);
      } else if (s.trade[k] && (nst === 'war' || r < -10) && R() < 0.5) {
        delete s.trade[k]; this.news(`Trade between ${A.name} and ${B.name} collapses.`, 'trade', [a, b]);
      }
    }
    // war fronts
    for (const [a, b] of PAIRS) {
      if (!this.atWar(a, b)) continue;
      if (s.fronts.some((f) => (f.a === a && f.d === b) || (f.a === b && f.d === a))) continue;
      const pir = isPirate(a) || isPirate(b);
      if (R() > (pir ? 0.12 : 0.35)) continue;
      const att = (s.str[a] * POWERS[a].aggression) >= (s.str[b] * POWERS[b].aggression) ? a : b, def = att === a ? b : a;
      const targets = SYSTEMS.filter((x) => s.owner[x.id] === def && x.lanes.some((v) => s.owner[v] === att));
      if (!targets.length) continue;
      const t = targets[(R() * targets.length) | 0];
      s.fronts.push({ sys: t.id, a: att, d: def, t: 2 + ((R() * 2) | 0) });
      this.news(isPirate(att) ? `${POWERS[att].name} launch a raid on ${t.name}.` : `${POWERS[att].name} forces attack ${t.name}, held by ${POWERS[def].name}.`, 'battle', [att, def]);
    }
    for (const f of [...s.fronts]) {
      if (f.live) continue;
      if (--f.t > 0) continue;
      const capital = sectorOfStar(POWERS[f.d].capital) === f.sys;
      const pA = (s.str[f.a] || 1) * (0.6 + R() * 0.8), pD = (s.str[f.d] || 1) * (capital ? 1.8 : 1.15) * (0.6 + R() * 0.8);
      this.resolveFront(f, pA > pD ? f.a : f.d, false);
    }
    // expansion into unclaimed space
    for (const f of POWER_IDS) {
      if (R() > (isPirate(f) ? 0.05 : 0.06)) continue;
      const open = SYSTEMS.filter((x) => !s.owner[x.id] && x.lanes.some((v) => s.owner[v] === f));
      if (!open.length) continue;
      const t = open[(R() * open.length) | 0]; s.owner[t.id] = f;
      this.news(isPirate(f) ? `${POWERS[f].name} seize lawless ${t.name}.` : `${POWERS[f].name} colonizes ${t.name}.`, 'expand', [f]);
    }
    this.recount();
    for (const f of POWER_IDS) if (this.count[f] === 0 && !s.fallen?.[f]) { (s.fallen = s.fallen || {})[f] = 1; this.news(`The ${POWERS[f].name} has fallen. Its last system is lost.`, 'war', [f]); }
    this.emit({ type: 'tick', day: s.day });
  }
  /** winner: power id. live = decided by an actual fight in the player's system. */
  resolveFront(f, winner, live) {
    const s = this.s, idx = s.fronts.indexOf(f); if (idx >= 0) s.fronts.splice(idx, 1);
    const loser = winner === f.a ? f.d : f.a, sys = SYS[f.sys];
    s.str[f.a] = Math.max(5, (s.str[f.a] || 0) - 4 - this.rng() * 6);
    s.str[f.d] = Math.max(5, (s.str[f.d] || 0) - 4 - this.rng() * 6);
    let text;
    const pirateHome = isPirate(f.d) && sectorOfStar(POWERS[f.d].capital) === f.sys;
    if (winner === f.a && pirateHome) { s.str[f.d] = Math.max(5, s.str[f.d] - 10); text = `${POWERS[f.a].name} raids the ${POWERS[f.d].name} stronghold at ${sys.name}, but the pirates hold.`; }
    else if (winner === f.a && isPirate(f.d)) { s.owner[f.sys] = f.a; text = `${POWERS[f.a].name} clears ${POWERS[f.d].name} pirates from ${sys.name}.`; }
    else if (winner === f.a && !isPirate(f.a)) { s.owner[f.sys] = f.a; text = `${POWERS[f.a].name} captures ${sys.name} from ${POWERS[f.d].name}.`; }
    else if (winner === f.a) { s.str[f.d] = Math.max(5, s.str[f.d] - 6); text = `${POWERS[f.a].name} plunder ${sys.name}.`; }
    else text = `${POWERS[f.d].name} repels the ${POWERS[f.a].name} assault on ${sys.name}.`;
    this.news(text + (live ? ' (witnessed)' : ''), 'battle', [f.a, f.d]);
    this.recount();
    this.emit({ type: 'front', front: f, winner, loser, live });
  }
  /** Start a front immediately (used by assault contracts). */
  forceFront(sys, attacker) {
    const d = this.owner(sys); if (!d || d === attacker) return null;
    let f = this.frontAt(sys);
    if (!f) { f = { sys, a: attacker, d, t: 3 }; this.s.fronts.push(f); }
    return f;
  }
}
