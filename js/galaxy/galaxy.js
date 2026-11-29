import { STARS } from '../config/galaxy/stars.js';
import { HANDCRAFTED } from '../config/sectors.js';
import { POWERS } from '../config/powers.js';
import { mulberry32 } from '../core/utils.js';

/*
 * The galaxy: every catalogued star system becomes a sector.
 *  SYSTEMS   [{ id, starId, name, alias, x, y, z (pc, equatorial), sp, lum, planets, lanes[] }]
 *  SECTORS   id → sector definition consumed by SectorWorld (generated, or hand-built for campaign systems)
 * Lanes connect each system to its nearest real neighbours (k-nearest + a spanning tree so all are reachable).
 */
export const LY_PER_PC = 3.2616;
const starToSector = {};
for (const h of Object.values(HANDCRAFTED)) starToSector[h.star] = h.id;

export const SYSTEMS = STARS.map((s) => ({
  id: starToSector[s.id] || s.id, starId: s.id, name: s.n, alias: s.c, x: s.x, y: s.y, z: s.z,
  sp: s.sp || 'M', lum: s.l, planets: s.p || [], lanes: [],
}));
export const SYS = Object.fromEntries(SYSTEMS.map((s) => [s.id, s]));
export const sectorOfStar = (starId) => starToSector[starId] || starId;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/* ---------------- jump lanes ---------------- */
(function buildLanes() {
  const N = SYSTEMS.length, link = (a, b) => { if (!a.lanes.includes(b.id)) { a.lanes.push(b.id); b.lanes.push(a.id); } };
  // spanning tree (Prim) guarantees connectivity
  const inTree = new Uint8Array(N), best = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1);
  best[0] = 0;
  for (let k = 0; k < N; k++) {
    let u = -1; for (let i = 0; i < N; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
    inTree[u] = 1; if (from[u] >= 0) link(SYSTEMS[u], SYSTEMS[from[u]]);
    for (let v = 0; v < N; v++) if (!inTree[v]) { const d = dist(SYSTEMS[u], SYSTEMS[v]); if (d < best[v]) { best[v] = d; from[v] = u; } }
  }
  // plus up to 3 nearest neighbours within 3 pc for a richer web
  for (const a of SYSTEMS) {
    const near = SYSTEMS.filter((b) => b !== a).map((b) => [dist(a, b), b]).sort((p, q) => p[0] - q[0]);
    for (let i = 0; i < 3 && i < near.length; i++) if (near[i][0] < 3 || a.lanes.length < 2) link(a, near[i][1]);
  }
  for (const s of SYSTEMS) if (s.lanes.length > 7) s.lanes.sort((p, q) => dist(s, SYS[p]) - dist(s, SYS[q])).length = 7;
  // keep symmetry after trimming
  for (const s of SYSTEMS) s.lanes = s.lanes.filter((o) => SYS[o].lanes.includes(s.id) || SYS[o].lanes.push(s.id));
})();

/** Shortest jump route (list of system ids, inclusive) or null. */
export function route(fromId, toId) {
  if (fromId === toId) return [fromId];
  const prev = { [fromId]: null }, q = [fromId];
  while (q.length) {
    const u = q.shift();
    for (const v of SYS[u].lanes) if (!(v in prev)) { prev[v] = u; if (v === toId) { const out = [v]; let c = u; while (c) { out.unshift(c); c = prev[c]; } return out; } q.push(v); }
  }
  return null;
}

/* ---------------- sector definition generation ---------------- */
const SPECTRAL = {
  O: { sun: 0x9bb0ff, halo: 0x6f8cff, sky: ['60,90,200', '90,140,255', '40,60,160', '140,170,255', '80,70,190'], desc: 'blue giant' },
  B: { sun: 0xaabfff, halo: 0x7a9aff, sky: ['60,100,200', '100,150,240', '50,70,170', '150,180,240', '90,80,200'], desc: 'blue-white star' },
  A: { sun: 0xd6e0ff, halo: 0x9ab4ff, sky: ['70,100,190', '120,150,220', '60,60,150', '150,160,220', '100,90,170'], desc: 'white star' },
  F: { sun: 0xf8f7ff, halo: 0xc8d0ff, sky: ['90,80,170', '60,110,180', '140,90,150', '50,140,150', '170,130,100'], desc: 'yellow-white star' },
  G: { sun: 0xfff1dc, halo: 0xff9a50, sky: ['90,60,170', '40,90,180', '170,60,130', '40,150,160', '210,120,70'], desc: 'yellow dwarf' },
  K: { sun: 0xffd2a1, halo: 0xff8040, sky: ['150,70,60', '110,60,130', '190,110,60', '70,60,140', '160,90,80'], desc: 'orange dwarf' },
  M: { sun: 0xffb27a, halo: 0xff5030, sky: ['170,40,30', '120,30,60', '200,90,40', '90,20,20', '150,60,90'], desc: 'red dwarf' },
  D: { sun: 0xe8eeff, halo: 0x8fa8ff, sky: ['50,60,120', '90,100,160', '40,40,90', '120,130,180', '70,60,120'], desc: 'white dwarf' },
};
function specClass(sp) {
  const c = (sp || 'M').replace(/^sd/, '').charAt(0).toUpperCase();
  return SPECTRAL[c] ? c : (c === 'W' ? 'O' : 'M');
}
const hashStr = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
/** Equatorial pc offset → in-system direction (horizontal-ish; the galactic "up" is compressed). */
function gameDir(dx, dy, dz) { const x = dx, z = -dy, y = dz * 0.25; const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }

const SOL_PLANETS = [
  { name: 'Earth', type: 'terran', palette: 'terran', radius: 2600, pos: [21000, -2500, -26000], atmo: [0.45, 0.7, 1] },
  { name: 'Mars', type: 'rock', palette: 'dark', radius: 1500, pos: [-30000, -2000, 9000], atmo: [1, 0.5, 0.3] },
  { name: 'Jupiter', type: 'gas', palette: 'amber', radius: 16000, pos: [-26000, -6000, -48000], atmo: [1, 0.72, 0.45] },
  { name: 'Saturn', type: 'gas', palette: 'amber', radius: 13000, pos: [42000, -5000, 30000], rings: true, atmo: [1, 0.85, 0.6] },
  { name: 'Neptune', type: 'ice', palette: 'ice', radius: 6000, pos: [-48000, -3000, 42000], atmo: [0.4, 0.6, 1] },
];
function planetDefs(sys, R) {
  if (sys.starId === 'sol') return SOL_PLANETS.map((p) => ({ ...p, known: true }));
  const out = [], used = new Set();
  const known = sys.planets.slice(0, 5);
  const list = known.length ? known.map(([l, type, mass]) => ({ name: `${sys.name} ${l}`, type, mass, known: true }))
    : Array.from({ length: 1 + ((R() * 3) | 0) }, (_, i) => ({ name: `${sys.name} ${ROMAN[i]} (uncharted)`, type: ['rock', 'gas', 'ice', 'lava'][(R() * 4) | 0], mass: null, known: false }));
  list.forEach((p, i) => {
    while (used.has(p.name)) p.name += "'";   // catalogue duplicates across binary components
    used.add(p.name);
    let radius, palette, rings = false, atmo = null;
    if (p.type === 'gas') { radius = Math.min(16000, 6000 + (p.mass || R() * 3) * 2200); palette = R() < 0.5 ? 'amber' : 'storm'; rings = R() < 0.45; atmo = palette === 'storm' ? [0.9, 0.55, 1] : [1, 0.72, 0.45]; }
    else if (p.type === 'ice') { radius = 1800 + R() * 5000; palette = R() < 0.5 ? 'ice' : 'pale'; atmo = [0.55, 0.8, 1]; rings = radius > 5000 && R() < 0.4; }
    else if (p.type === 'lava') { radius = 1400 + R() * 3500; palette = 'lava'; atmo = [1, 0.35, 0.15]; }
    else { radius = 900 + R() * 2200; palette = R() < 0.5 ? 'grey' : 'dark'; }
    const a = R() * Math.PI * 2, d = 26000 + i * 9000 + radius * 1.6;
    const pos = [Math.round(Math.cos(a) * d), Math.round(-3000 - R() * 4000), Math.round(Math.sin(a) * d)];
    // surface traits use their own stream so the system layout above stays stable
    const S = mulberry32(hashStr(p.name) ^ 0x51f7);
    let type = p.type;
    if (type === 'rock' && radius > 1700 && S() < 0.3) { type = 'terran'; palette = 'terran'; atmo = [0.45, 0.7, 1]; }
    else if (type === 'rock' && S() < 0.35) atmo = S() < 0.5 ? [0.95, 0.7, 0.5] : [0.6, 0.75, 0.95];
    out.push({ name: p.name, type, palette, radius: Math.round(radius), pos, rings, atmo, known: p.known });
  });
  return out;
}

/** Can ships descend to this planet's surface? Gas giants and big ice giants have no surface to fight over. */
export const landable = (p) => p.type === 'rock' || p.type === 'terran' || p.type === 'lava' || (p.type === 'ice' && (p.realKm ? p.realKm <= 9000 : p.radius <= 4500));
const COLONY_SUFFIX = ['Landing', 'Colony', 'Haven', 'Point', 'Reach', 'Hold', 'Station', 'Settlement'];
/**
 * Who has settled a planet, given the system owner. Deterministic per planet, so contracts and the map agree
 * with what you find on the ground. Returns { faction, name, size 1-3, pirate } or null.
 */
export function colonyFor(p, sysId, owner) {
  if (!landable(p)) return null;
  const R = mulberry32(hashStr(p.name) ^ 0xc01d);
  const pirate = owner && POWERS[owner].pirate, cap = owner && sectorOfStar(POWERS[owner].capital) === sysId;
  if (p.name === 'Earth' || p.name === 'Mars') return { faction: owner || 'civil', name: p.name === 'Earth' ? 'Earth' : 'Mars Colonies', size: 3, pirate: false };
  const roll = R(), size = cap ? 3 : 1 + ((R() * 2.2) | 0);
  const chance = cap || p.settled ? 1 : !owner ? 0.15 : pirate ? 0.35 : p.type === 'terran' ? 0.85 : p.type === 'lava' ? 0.3 : 0.5;
  if (roll > chance) return null;
  const name = pirate ? `${p.name.replace(/ \(uncharted\)/, '')} Den` : `${p.name.replace(/ \(uncharted\)/, '')} ${COLONY_SUFFIX[(R() * COLONY_SUFFIX.length) | 0]}`;
  return { faction: owner || 'civil', name, size: pirate ? 1 : size, pirate: !!pirate };
}

function generate(sys) {
  const R = mulberry32(hashStr(sys.starId)), cls = specClass(sys.sp), S = SPECTRAL[cls];
  const lum = Math.max(0.0005, sys.lum || 0.01);
  const sunDir = [R() * 2 - 1, 0.15 + R() * 0.4, R() * 2 - 1];
  const fields = [];
  const nf = (R() * 3) | 0;
  for (let i = 0; i < nf; i++) {
    const a = R() * Math.PI * 2, d = 5000 + R() * 15000;
    fields.push({ name: `${sys.name} Belt ${ROMAN[i]}`, center: [Math.round(Math.cos(a) * d), Math.round((R() - 0.5) * 1200), Math.round(Math.sin(a) * d)], radius: Math.round(1800 + R() * 2400), count: Math.round(180 + R() * 260), flat: Math.round(500 + R() * 500) });
  }
  const ly = (Math.hypot(sys.x, sys.y, sys.z) * LY_PER_PC);
  return {
    id: sys.id, name: sys.name, star: sys.name, seed: hashStr(sys.starId) & 0x7fffffff, danger: 1, generated: true,
    desc: `${S.desc} (${sys.sp}) · ${ly < 0.01 ? 'home system' : `${ly.toFixed(1)} ly from Sol`} · ${sys.starId === 'sol' ? 'the cradle of humanity' : sys.planets.length ? `${sys.planets.length} confirmed planet${sys.planets.length > 1 ? 's' : ''}` : 'no confirmed planets'}`,
    sky: { base: cls === 'M' || cls === 'K' ? '#060102' : '#010209', cols: S.sky, bandTilt: 0.06 + R() * 0.16 },
    sun: { dir: sunDir, color: S.sun, glow: S.sun, halo: S.halo, intensity: Math.max(1.8, Math.min(4.2, 3.1 + Math.log10(lum) * 0.35)), fill: 0x5a6890 },
    planets: planetDefs(sys, R), fields, stations: [], gates: [], spawn: [0, 0, 0],
    encounters: { max: 2, interval: [35, 70], weights: { distress: 3, skirmish: 2, derelict: 2, bounty: 1 }, ambushChance: 0.05 },
  };
}

function addGates(def, sys) {
  def.gates = sys.lanes.map((nid, i) => {
    const o = SYS[nid], [x, y, z] = gameDir(o.x - sys.x, o.y - sys.y, o.z - sys.z), r = 24000 + (i % 3) * 2600;
    return { to: nid, pos: [Math.round(x * r), Math.round(y * r * 0.6), Math.round(z * r)] };
  });
}

/* ---------------- true-scale layout ---------------- */
/** World units per astronomical unit (1 u = 8 m). */
export const AU = 1.496e8 * 125;
const SOL_REAL = { Earth: [1.0, 6371], Mars: [1.524, 3390], Jupiter: [5.203, 69911], Saturn: [9.537, 58232], Neptune: [30.07, 24622] };
/**
 * Put a sector at real scale: the star at the origin with its true radius, every planet at a real (or
 * plausible) orbital distance and radius, the inhabited "hub" in orbit around the main world (stations,
 * belts and everything else from the compact layout keep their arrangement around it) and the jump gates
 * out past the last planet, in the direction of the star they lead to.
 */
function realLayout(def, sys) {
  const R = mulberry32(hashStr(def.id) ^ 0xa0a0), sol = sys.starId === 'sol';
  const lum = sol ? 1 : Math.max(0.0005, sys.lum || 0.01), cls = specClass(sys.sp);
  const starKm = sol ? 696000 : 696000 * Math.min(12, Math.max(0.12, Math.pow(lum, cls === 'M' ? 0.38 : cls === 'D' ? 0.01 : 0.25))) * (cls === 'D' ? 0.012 : 1);
  def.starKm = Math.round(starKm); def.starR = Math.round(starKm * 125);
  const minA = Math.max((starKm * 20) / 1.496e8, 0.015);
  let maxA = 0;
  def.planets.forEach((p, i) => {
    const known = SOL_REAL[p.name];
    let km, a;
    if (known) [a, km] = known;
    else {
      const t = p.type, r = R();
      km = t === 'gas' ? 45000 + r * 30000 : t === 'ice' ? (p.radius > 5000 ? 22000 + r * 5000 : 1500 + r * 3500) : t === 'terran' ? 5200 + r * 2400 : t === 'lava' ? 3000 + r * 4500 : 2000 + r * 4200;
      a = Math.sqrt(lum) * 0.38 * Math.pow(1.75, i) * (t === 'gas' ? 2.6 : t === 'ice' && km > 9000 ? 4.5 : t === 'lava' ? 0.45 : 1) * (0.85 + R() * 0.3);
      a = Math.max(a, minA * (1 + i));
    }
    const ang = R() * Math.PI * 2, inc = (R() - 0.5) * 0.06;
    p.aAU = a; p.realKm = km; p.radius = Math.round(km * 125);
    p.pos = [Math.cos(ang) * a * AU, Math.sin(inc) * a * AU, Math.sin(ang) * a * AU];
    maxA = Math.max(maxA, a);
  });
  // hub: the settled / habitable world, else the first planet
  const score = (p) => (p.settled ? 10 : 0) + (p.type === 'terran' ? 6 : p.type === 'rock' ? 4 : p.type === 'ice' && p.realKm < 9000 ? 3 : p.type === 'lava' ? 2 : 1);
  const hub = def.planets.length ? def.planets.reduce((b, p) => (score(p) > score(b) ? p : b)) : null;
  if (hub) {
    const [x, y, z] = hub.pos, l = Math.hypot(x, z) || 1, a = Math.atan2(-z, -x) + 0.6;   // sunlit side of the hub world
    const alt = hub.radius + 90000;
    def.hub = [x + Math.cos(a) * alt, y + 2500, z + Math.sin(a) * alt]; def.hubPlanet = hub.name;
  } else def.hub = [0.8 * AU, 0, 0];
  def.gates.forEach((g, i) => {
    const o = SYS[g.to], [dx, dy, dz] = gameDir(o.x - sys.x, o.y - sys.y, o.z - sys.z), r = Math.max(maxA * 1.25, 2.5) * AU * (1 + (i % 3) * 0.04);
    g.pos = [dx * r, dy * r * 0.6, dz * r];
  });
  def.real = true;
}

export const SECTORS = {};
for (const sys of SYSTEMS) {
  const hand = HANDCRAFTED[sys.id];
  const def = hand ? { ...hand, planets: hand.planets.map((p) => ({ ...p })), star: sys.name, desc: `${hand.desc} · ${sys.name} system` } : generate(sys);
  addGates(def, sys);
  realLayout(def, sys);
  SECTORS[sys.id] = def;
}

/** Faction-dependent parts of a sector (stations, danger, encounter mix). Called right before a sector loads. */
export function refreshSector(def, politics) {
  const sys = SYS[def.id], owner = politics.owner(def.id);
  def.owner = owner;
  for (const p of def.planets) { p.landable = landable(p); p.colony = colonyFor(p, def.id, owner); }
  const front = politics.frontAt(def.id), pirate = owner && POWERS[owner].pirate;
  def.danger = pirate ? 3 : front ? 3 : !owner ? 2 : politics.isBorder(def.id) ? 2 : 1;
  def.encounters = {
    max: def.danger + 1, interval: def.danger >= 3 ? [25, 50] : [35, 70],
    weights: pirate ? { distress: 1, skirmish: 1, derelict: 2, bounty: 4 } : !owner ? { distress: 2, skirmish: 1, derelict: 4, bounty: 2 } : { distress: 3, skirmish: 2, derelict: 1, bounty: 2 },
    ambushChance: def.danger * 0.04,
  };
  if (HANDCRAFTED[def.id]) {
    for (const st of def.stations) if (!st.faction || st.faction === st._autoFaction) { st.faction = st._autoFaction = owner || 'civil'; }
    return def;
  }
  const R = mulberry32(def.seed ^ 0x5eed), stations = [];
  const cap = owner && SECTORS[sectorOfStar(POWERS[owner].capital)] === def;
  const name = sys.name;
  if (owner) {
    if (cap) stations.push({ kind: 'shipyard', name: `${POWERS[owner].short} Prime Yards`, pos: [-2600, 250, -3300], dockable: true, faction: owner });
    stations.push({ kind: 'outpost', name: `${name} ${pirate ? 'Den' : 'Station'}`, pos: [3200, 300, 3000], dockable: true, faction: owner });
    const giant = def.planets.find((p) => p.type === 'gas');
    if (giant && !pirate && R() < 0.6) stations.push({ kind: 'cloudCity', name: `${name} Aerostat`, near: giant.name, pos: [0, 0, 0], dockable: true, faction: owner });
  } else if (R() < 0.45) {
    stations.push({ kind: 'outpost', name: `${name} Free Port`, pos: [3200, 300, 3000], dockable: true, faction: 'civil' });
  }
  def.stations = stations;
  return def;
}
