import * as THREE from 'three';
import { isTouch, clamp, wrapAngle } from './core/utils.js';
import { initAssets, cloakMaterial } from './core/assets.js';
import { RenderPipeline } from './core/renderPipeline.js';
import { VFX } from './core/vfx.js';
import { Q, QUALITY_ID, cycleQuality, PRESETS } from './core/quality.js';
import { ParticlePool } from './core/pools.js';
import { InputManager } from './core/inputManager.js';
import { CameraRig } from './core/cameraRig.js';
import { loadSave, writeSave } from './core/save.js';
import { GAME } from './config/game.js';
import { BLUEPRINTS, PLAYABLE } from './config/blueprints.js';
import { WEAPONS } from './config/weapons.js';
import { MODULES } from './config/modules.js';
import { SECTORS, SYS, route as galaxyRoute, refreshSector } from './galaxy/galaxy.js';
import { Politics } from './galaxy/politics.js';
import { Contracts } from './galaxy/contracts.js';
import { BattleManager } from './galaxy/battles.js';
import { POWERS, POWER_IDS, isPirate } from './config/powers.js';
import { SectorWorld } from './world/sectorWorld.js';
import { TrafficDirector } from './world/traffic.js';
import { SurfaceDirector } from './world/surface.js';
import { EntrySequence } from './world/entry.js';
import { SURF, surfaceProfile } from './world/terrain.js';
import { prefetchGround, groundReady, setGroundAniso } from './world/groundTextures.js';
import { EncounterDirector } from './world/encounters.js';
import { CombatManager } from './combat/combat.js';
import { WaveDirector } from './combat/waveDirector.js';
import { Ship } from './ship/ship.js';
import { SYS_NAME } from './ship/powerSystem.js';
import { FACING_NAME } from './ship/shields.js';
import { MODULE_KEYS } from './ship/modules.js';
import { AIController } from './ai/aiController.js';
import { HUD } from './ui/hud.js';
import { MapView } from './ui/mapView.js';
import { Drydock, loadoutFor } from './ui/drydock.js';
import { Campaign } from './campaign/campaign.js';
import { WingmanManager, ORDER_NAME } from './combat/wingmen.js';
import { HULL_PRICES } from './config/economy.js';
import { fmtDist } from './ui/hud.js';

/* ---------------- renderer / scene ---------------- */
const canvas = document.getElementById('c');
const pipeline = new RenderPipeline(canvas);
const renderer = pipeline.renderer;
renderer.info.autoReset = false;
const RES_STEPS = [0.75, 1, 1.25, 1.5, 2, 2.5];
let resScale = pipeline.pixelRatio;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(GAME.camera.fov, innerWidth / innerHeight, 1, 200000);
initAssets(renderer);
setGroundAniso(renderer);

/* ---------------- systems ---------------- */
const params = new URLSearchParams(location.search);
const save = loadSave();
const world = new SectorWorld(scene, renderer);
const fx = new ParticlePool(4000); scene.add(fx.points);
const vfx = new VFX(scene, fx);
const combat = new CombatManager(scene, fx, vfx);
combat.world = world;
const politics = new Politics(save);
combat.hostility = (a, b) => politics.hostile(a, b);
const farCamera = new THREE.PerspectiveCamera(GAME.camera.fov, innerWidth / innerHeight, 5, 4e7);
pipeline.init(scene, camera, world.farScene, farCamera);
const input = new InputManager(canvas);
const rig = new CameraRig(camera);
const hud = new HUD();
const btn = (id) => document.getElementById(id);

const G = {
  player: null, combat, director: null, encounters: null, renderer, input, fx, vfx, hud, rig, world, autofire: false, hitFx: 0,
  mode: 'open', modeText: '', credits: save.credits, score: 0, kills: 0, frameMs: 16, time: 0,
  lock: null, lockHold: 0, lead: new THREE.Vector3(), assisted: false, incoming: 0,
  nav: null, autopilot: false, action: null, jumping: null, surface: null, agl: null,
  cmd: { thrust: 0, yaw: 0, lift: 0, fire: false, broadside: false, launch: false, aimPoint: rig.aimPoint, aimDir: rig.aimDir, target: null },
};
const IDLE = { thrust: 0, yaw: 0, lift: 0, fire: false, broadside: false, launch: false, aimPoint: rig.aimPoint, aimDir: rig.aimDir, target: null };
let lastNag = 0;
const nag = (msg) => { if (G.time - lastNag > 1.5) { lastNag = G.time; hud.toast(msg, 1.2); } };
let saveT = 0;
function persist() { save.galaxy = politics.s; save.credits = G.credits; save.ship = G.player.bp.id; save.sector = world.def.id; writeSave(save); }

/* ---------------- player ship (swappable class) ---------------- */
function createPlayer(bpId) {
  if (G.player) {
    const old = G.player; old.dispose();
    combat.ships.splice(combat.ships.indexOf(old), 1);
  }
  const loadout = G.mode === 'open' ? loadoutFor(save, bpId) : null;
  const p = new Ship({ blueprint: bpId, faction: 'aegis', team: 0, name: 'AEGIS-01', scene, combat, isPlayer: true, loadout });
  combat.ships.unshift(p);
  p.invulnerable = params.has('god');
  p.reset(new THREE.Vector3(0, 0, 0), 0);
  p.physics.align = btn('alignBtn').classList.contains('on');
  G.player = p;
  if (G.director) G.director.player = p;
  rig.snapTo(p.pos);
  GAME.camera.minDist = Math.round(p.bp.camDist * 0.5);
  rig.distT = p.bp.camDist; rig.height = p.bp.camHeight;
  hud.setPlayer(p);

  p.power.on((type, s) => {
    if (type === 'route') hud.toast(s === 'bal' ? 'POWER BALANCED' : `POWER → ${SYS_NAME[s]}`, 1.1);
    if (type === 'charging') hud.toast(`CHARGING ${SYS_NAME[s]} OVERCHARGE`, 1.2);
    if (type === 'cooldown') hud.toast(`OVERCHARGE COOLING ${p.power.cd.toFixed(0)}s`, 1.2);
    if (type === 'oc-start') {
      hud.toast({ wep: 'WEAPONS OVERCHARGE · RAILGUN ONLINE', shd: 'SHIELD OVERCHARGE · BARRIER UP', eng: 'ENGINE OVERCHARGE · EMERGENCY BURN' }[s], 2.2);
      rig.shake = Math.max(rig.shake, 3);
    }
    if (type === 'oc-end') hud.toast(`${SYS_NAME[s]} OVERCHARGE ENDED`, 1.2);
  });
  const on = p.weapons.on;
  on.overheat = () => hud.toast('PRIMARY BATTERIES OVERHEATED', 1.4);
  on.broadside = (side) => hud.toast(side > 0 ? 'STARBOARD BROADSIDE' : 'PORT BROADSIDE', 0.9);
  on.noArc = () => nag('NO BROADSIDE ARC · AIM TO PORT OR STARBOARD');
  on.noTarget = () => nag(`${p.weapons.launcher.name.toUpperCase()} NEEDS A TARGET LOCK`);
  on.outOfRange = (d) => nag(d > 1000 ? 'TARGET OUT OF LAUNCHER RANGE' : 'TOO CLOSE TO LAUNCH');
  on.launch = () => hud.toast(`${p.weapons.launcher.name.toUpperCase()} AWAY`, 1);
  on.recoil = (k) => { rig.shake = Math.max(rig.shake, k * (p.bp.length / 180)); };
  on.decloak = () => hud.toast('CLOAK DISENGAGED', 1);
  p.cruise.onDrop = (reason) => {
    const msg = { masslock: 'MASS LOCKED · CRUISE DROPPED', hit: 'CRUISE INTERRUPTED', interdicted: 'INTERDICTED!', manual: 'CRUISE DISENGAGED',
      arrived: `ARRIVED · ${G.nav ? G.nav.name : ''}`, collision: 'COLLISION · CRUISE DROPPED', 'gravity well': 'GRAVITY WELL · CRUISE DROPPED' }[reason];
    if (msg) hud.toast(msg, 1.6);
    if (reason !== 'manual') rig.shake = Math.max(rig.shake, 3);
  };
  return p;
}

/* ---------------- spawning ---------------- */
const serial = {};
function spawnShip(id, faction, _team, pos, yaw, opts = {}) {
  serial[faction] = (serial[faction] || 0) + 1;
  const prefix = POWERS[faction] ? POWERS[faction].short : faction === 'civil' ? 'MV' : 'AEGIS';
  const name = opts.name || `${prefix}-${String(serial[faction] + 10).padStart(2, '0')}`;
  const side = opts.side || faction, team = politics.hostile('player', side) ? 1 : 0;
  const s = combat.addShip(new Ship({ blueprint: id, faction, team, name, scene, combat, side }));
  s.reset(pos, yaw);
  if (opts.elite) {
    s.elite = true; s.hullMax = Math.round(s.hullMax * 1.5); s.hull = s.hullMax;
    for (const f in s.shields.max) s.shields.max[f] *= 1.25;
    s.shields.reset(); s.bountyValue = 0;
  }
  if (opts.warp !== false) {
    s.physics.vel.copy(s.physics.fwd).multiplyScalar(s.bp.flight.maxSpeed * 2.5); // drop out of jump fast, then brake
    fx.burst(pos, 40, 160, 0.8, 20, 70, team ? 1 : 0.5, 0.6, team ? 0.3 : 1, null, 1.5);
    fx.burst(pos, 20, 40, 1.2, 40, 120, 0.9, 0.5, 1, null, 1);
  } else s.physics.vel.copy(s.physics.fwd).multiplyScalar(s.bp.flight.maxSpeed * 0.3);
  if (s.bp.ai) s.ai = new AIController(s, combat);
  return s;
}
const spawnEnemy = (id, pos, yaw) => spawnShip(id, 'talon', 1, pos, yaw);
function warpOut(s) {
  if (!s.alive) return;
  fx.burst(s.pos, 30, 120, 0.7, 16, 50, 0.5, 0.8, 1, null, 1.5);
  s.alive = false; s.removed = true; s.model.root.visible = false;
}
function reward(amount, msg) {
  G.credits += amount; G.score += amount; save.encounters++;
  hud.banner(msg, `+${amount.toLocaleString()} CR`, 3); persist();
}

G.director = new WaveDirector({ combat, player: null, spawn: spawnEnemy, hud });
G.encounters = new EncounterDirector({
  combat, fx, hud, world, scene, getPlayer: () => G.player, spawnShip, reward, warpOut,
  onResolved: (kind, ok) => G.campaign.event('encounter', { kind, ok, sector: world.def.id }),
  sides: (def) => encounterSides(def),
});
combat.spawner = spawnShip;
G.traffic = new TrafficDirector({ combat, world, spawnShip, warpOut, fx, owner: () => politics.owner(world.def.id), player: () => G.player });
G.wingmen = new WingmanManager({ save, combat, spawnShip, warpOut, getPlayer: () => G.player, getLock: () => G.lock, hud });
G.campaign = new Campaign(save, {
  persist: () => persist(),
  onProgress: (c) => hud.toast(`${c.objective.text.toUpperCase()}${c.progressText()}`, 1.6),
  onObjective: (c) => { hud.toast(`OBJECTIVE · ${c.objective.text.toUpperCase()}`, 2.4); autoTrack(); checkSectorObjective(); },
  onAssault: (o) => hud.banner(o.name, 'HOSTILE FLEET ENGAGING', 3),
  onMissionComplete: (m, c) => {
    G.credits += m.reward; G.score += m.reward;
    hud.banner(`MISSION COMPLETE · ${m.title.toUpperCase()}`, `+${m.reward.toLocaleString()} CR`, 3.5);
    setTimeout(() => {
      if (c.done) hud.banner('CAMPAIGN COMPLETE', 'THE RED TALON IS BROKEN · THANK YOU FOR PLAYING', 5);
      else { hud.banner(`NEW MISSION · ${c.mission.title.toUpperCase()}`, c.objective.text.toUpperCase(), 3.5); autoTrack(); checkSectorObjective(); }
    }, 3600);
  },
});
function checkSectorObjective() { if (G.mode === 'open') G.campaign.event('sector', { sector: world.def.id }); }
/** Point NAV at the current objective unless the player already chose a course. */
function autoTrack() { if (G.mode === 'open' && !G.nav && !G.route) { const t = G.campaign.target(world); if (t) G.nav = t; } }
/** After arriving far out at a gate with nothing to steer for, set a course to the system's main station. */
function courseToHub() {
  if (G.mode !== 'open' || G.nav || G.route || world.terrain) return;
  const st = world.pois.filter((p) => p.kind === 'station' && p.dockable).sort((a, b) => (a.station.kind === 'cloudCity') - (b.station.kind === 'cloudCity'))[0];
  if (!st || st.pos.distanceTo(G.player.pos) < 5e5) return;
  G.nav = resolveNav({ type: 'poi', id: st.id });
  setTimeout(() => { if (G.nav && G.nav.id === st.id) hud.toast(`COURSE SET · ${st.name} · ${fmtDist(st.pos.distanceTo(G.player.pos) * GAME.metersPerUnit)} · ENGAGE CRUISE`, 3.5); }, 4500);
}
/**
 * Travel time to a point: normal flight for short hops, otherwise a supercruise flight simulated along the
 * straight line with the real speed law (exponential build-up, capped by nearby bodies and the approach).
 */
function travelEta(target, radius = 0, kind = null, id = null) {
  const p = G.player, cr = p.cruise;
  const d0 = p.pos.distanceTo(target) - radius;
  if (d0 <= 0) return 0;
  const flight = d0 / Math.max(p.physics.speed, p.bp.flight.maxSpeed * 0.8);
  if (world.terrain || d0 < 15000) return flight;
  // fly it the way the autopilot does: aim round any planet in the way, re-planning as the line clears
  let v = cr.state === 'on' ? cr.speed : Math.max(p.physics.speed, 50), t = cr.state === 'on' ? 0 : cr.state === 'spool' ? cr.t : 3;
  const c = 2500 / 1.6, pos = _eta2.copy(p.pos), via = new THREE.Vector3(), dir = _eta;
  const pid = kind === 'planet' ? id : null;
  let aim = world.routeVia(pos, target, pid, via) || target;
  for (let i = 0; i < 4000; i++) {
    const left = pos.distanceTo(target) - radius;
    const stop = kind === 'gate' ? GATE_CAPTURE : radius * 0.05 + 1200 + v * 0.8;
    if (left <= Math.max(1500, stop)) break;
    if (i % 10 === 0) aim = world.routeVia(pos, target, pid, via) || target;
    const toAim = aim === target ? left : pos.distanceTo(aim);
    const cap = Math.max(world.cruiseCap(pos, aim === target ? target : null), 300), dt = Math.min(0.05, Math.max(0.01, (toAim / Math.max(v, 1)) * 0.04));
    const v1 = Math.min(cap, (v + c) * Math.exp(1.6 * dt) - c);
    const step = Math.min(toAim, ((v + v1) / 2) * dt);
    dir.copy(aim).sub(pos).normalize(); pos.addScaledVector(dir, step); t += dt; v = v1;
  }
  return cr.state === 'off' ? Math.min(flight, t + 2) : t + 1;   // flight-speed shortcut only applies before cruise is engaged
}
const _via = new THREE.Vector3();
/** Gates grab ships cruising at them from this far out (≈240 km), so nobody has to thread a 2.5 km ring at light speed. */
const GATE_CAPTURE = 30000;
const _eta = new THREE.Vector3(), _eta2 = new THREE.Vector3();
const drydock = new Drydock({
  save, player: () => G.player, credits: () => G.credits, wingmen: G.wingmen, campaign: G.campaign, persist: () => persist(),
  spend: (n) => { if (G.credits < n) return false; G.credits -= n; return true; },
  refit: (hull) => refit(hull),
  politics, contracts: null, systemId: () => world.def.id,
  onStanding: () => { refreshSides(); persist(); },
  undock: () => { state = 'play'; G.player.shields.reset(); hud.toast('UNDOCKED', 1.2); canvas.focus(); },
});

/* ---------------- buttons ---------------- */
input.bindHold(btn('btnFire'), 'fire');
input.bindHold(btn('btnBrd'), 'broadside');
input.bindHold(btn('btnTorp'), 'launch');
input.bindHold(btn('btnUp'), 'up');
input.bindHold(btn('btnDn'), 'down');
input.bindHold(btn('btnAct'), 'act');
input.bindTap(btn('btnZoom'), 'zoom');
input.bindTap(btn('btnLock'), 'lock');
input.bindTap(btn('btnCruise'), 'cruise');
input.bindTap(btn('dbgBtn'), 'debug');
input.bindTap(btn('alignBtn'), 'align');
input.bindTap(btn('resBtn'), 'res');
input.bindTap(btn('helpBtn'), 'help');
input.bindTap(btn('mapBtn'), 'map');
input.bindTap(btn('navBtn'), 'nav');
input.bindTap(btn('wingBtn'), 'wing');
input.bindTap(btn('autoBtn'), 'auto');
btn('gfxBtn').textContent = `GRAPHICS: ${Q.name} ▸`;
btn('gfxBtn').addEventListener('click', () => {
  const next = cycleQuality();
  btn('gfxBtn').textContent = `GRAPHICS: ${PRESETS[next].name} · RELOADING…`;
  if (G.mode === 'open' && state === 'play') persist();
  setTimeout(() => location.reload(), 250);
});
document.querySelectorAll('.pbtn').forEach((b) => input.bindTap(b, 'route:' + b.dataset.sys));
document.querySelectorAll('.mbtn').forEach((b) => input.bindTap(b, 'module:' + b.dataset.slot));
if (isTouch) document.body.classList.add('touch');

/* ---------------- combat feedback ---------------- */
combat.on((type, e) => {
  const player = G.player;
  if (type === 'hit') {
    if (e.ship === player) {
      hud.damageFlash(e.res.facing, e.res.hullDmg > 0);
      if (e.res.hullDmg > 0) G.hitFx = Math.min(1, G.hitFx + 0.5);
      rig.shake = Math.max(rig.shake, e.res.hullDmg > 0 ? 2.5 : 0.8);
      if (e.res.broke) hud.toast(`${FACING_NAME[e.res.facing]} SHIELDS DOWN`, 1.2);
    } else if (e.owner === player) hud.hitMarker(false);
  }
  if (type === 'kill') {
    if (e.ship === player) { onPlayerDeath(); return; }
    if (combat.hostile(e.ship, player)) {
      const bounty = e.ship.bountyValue ?? e.ship.bp.bounty;
      G.kills++; G.score += bounty; save.kills++;
      if (G.mode === 'open') {
        G.credits += bounty; G.campaign.event('kill', { sector: world.def.id, ship: e.ship });
        if (e.owner === player || e.owner?.side === 'player') { politics.onKill(e.ship.side, world.def.id); contracts.onKill(e.ship.side); }
      }
      hud.hitMarker(true);
      hud.toast(`${e.ship.elite ? e.ship.name : e.ship.bp.short} DESTROYED${bounty ? `  +${bounty}` : ''}`, 1.6);
    } else {
      hud.toast(`${e.ship.name} LOST`, 1.6);
      if (e.ship.isWingman) { G.wingmen.onLost(e.ship); persist(); }
    }
    if (G.lock === e.ship) G.lock = null;
  }
  if (type === 'removed') rig.shake = Math.max(rig.shake, Math.min(6, 2000 / Math.max(200, e.ship.pos.distanceTo(player.pos))));
});

/* ---------------- class & mode picker ---------------- */
const STAT_KEYS = [['hull', 'HULL'], ['shields', 'SHLD'], ['speed', 'SPD'], ['firepower', 'FIRE'], ['range', 'RNG']];
let selected = PLAYABLE.includes(params.get('ship')) ? params.get('ship') : PLAYABLE.includes(save.ship) ? save.ship : 'dreadnought';
let selectedMode = params.get('mode') === 'survival' ? 'survival' : 'open';
function buildClassPicker() {
  const grid = btn('classGrid');
  grid.innerHTML = PLAYABLE.map((id) => {
    const b = BLUEPRINTS[id];
    const stats = STAT_KEYS.map(([k, l]) => `<div class="stat"><span>${l}</span><div class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= b.card[k] ? 'on' : ''}"></i>`).join('')}</div></div>`).join('');
    return `<button class="ccard" data-id="${id}"><b>${b.className.toUpperCase()}</b>${stats}</button>`;
  }).join('');
  grid.querySelectorAll('.ccard').forEach((c) => c.addEventListener('click', () => selectClass(c.dataset.id)));
  document.querySelectorAll('#modeRow .mode').forEach((m) => m.addEventListener('click', () => selectMode(m.dataset.mode)));
  selectClass(selected); selectMode(selectedMode);
}
function selectMode(m) {
  selectedMode = m;
  document.querySelectorAll('#modeRow .mode').forEach((x) => x.classList.toggle('sel', x.dataset.mode === m));
  if (btn('classGrid').children.length) selectClass(selected);
  btn('modeOpenSub').textContent = save.credits || save.kills
    ? `Continue in ${SECTORS[save.sector].name} · ${save.credits.toLocaleString()} CR`
    : '505 real star systems, rival powers, wars and contracts.';
}
function selectClass(id, warn = false) {
  selected = id;
  const b = BLUEPRINTS[id], w = b.weapons;
  btn('classGrid').querySelectorAll('.ccard').forEach((c) => {
    c.classList.toggle('sel', c.dataset.id === id);
    c.classList.toggle('locked', selectedMode === 'open' && !save.owned.hulls.includes(c.dataset.id));
  });
  const locked = selectedMode === 'open' && !save.owned.hulls.includes(id);
  const arms = [w.primary && WEAPONS[w.primary].name, w.broadside && WEAPONS[w.broadside].name, w.launcher && WEAPONS[w.launcher].name, w.pointDefense && 'Point Defense']
    .filter(Boolean).join(' · ');
  const mods = b.modules.map((m, i) => `<div><span>${MODULE_KEYS[i]} ${MODULES[m].name}</span>: ${MODULES[m].desc}</div>`).join('');
  const lockTxt = locked ? `<div class="lockNote${warn ? ' warn' : ''}">🔒 Not owned. Buy it at any station drydock for ${HULL_PRICES[id].toLocaleString()} CR (you have ${G.credits.toLocaleString()} CR), or play it in Wave Survival.</div>` : '';
  btn('classInfo').innerHTML = `${lockTxt}<b>${b.className}</b>: ${b.role}. ${b.desc}<br><b>Armament:</b> ${arms}<div class="mods">${mods}</div>`;
}

/* ---------------- sectors, nav, cruise, gates, docking ---------------- */
const mapView = new MapView({
  onSelect: (t) => setNav(t),
  onRoute: (id) => plotRoute(id),
  politics,
});
const mapState = () => ({ world, player: G.player, encounters: G.encounters.list, ships: combat.ships, nav: G.nav, combat, routePath: G.route });

/* ---------------- galaxy: politics, contracts, live battles ---------------- */
const contracts = new Contracts(politics, {
  reward: (n, msg) => reward(n, msg),
  banner: (a, b) => hud.banner(a, b, 3),
  toast: (m) => hud.toast(m, 1.6),
});
drydock.api.contracts = contracts;
/** Re-tint projectile colours after diplomacy or contracts change who is hostile. */
function refreshSides() { for (const s of combat.ships) if (s !== G.player) s.team = politics.hostile('player', s.side) ? 1 : 0; }
const battles = new BattleManager({ politics, combat, spawnShip, hud, world, getPlayer: () => G.player });
world.onBeforeLoad = (def) => refreshSector(def, politics);
G.politics = politics; G.contracts = contracts; G.battles = battles;
/** Which factions show up in this system's encounters. */
function encounterSides(def) {
  const owner = politics.owner(def.id), me = politics.player.f;
  const pirate = owner && isPirate(owner) ? owner : (SYS[def.id].x > 0 ? 'talon' : 'wolf');
  let friend = owner && !isPirate(owner) && !politics.hostile('player', owner) ? owner : me || 'aegis';
  const foes = politics.enemies(friend).filter((f) => !isPirate(f) && f !== me && politics.hostile('player', f));
  const foe = foes.length ? foes[0] : pirate;
  const ambusher = me && politics.enemies(me).filter((f) => !isPirate(f)).length && Math.random() < 0.4 ? politics.enemies(me).filter((f) => !isPirate(f))[0] : pirate;
  return { pirate, friend, foe, ambusher, friendShort: POWERS[friend]?.short || 'AEGIS', foeShort: POWERS[foe]?.short || 'PIRATE' };
}
politics.on((ev) => {
  if (ev.type === 'news' && G.mode === 'open' && state === 'play') {
    const me = politics.player.f, here = world.def ? world.def.id : null;
    const relevant = (me && ev.involves.includes(me)) || ev.kind === 'war' || ev.text.includes(SYS[here]?.name || '§');
    if (relevant) hud.toast(`📡 ${ev.text.toUpperCase()}`, 3.5);
  }
  if (ev.type === 'front') contracts.onFront(ev.front, ev.winner, ev.live);
});
let politicsT = 0;
function galaxyTick(dt) {
  politicsT += dt;
  if (politicsT < 25) return;
  politicsT = 0;
  politics.tick(); contracts.tick(); refreshSides();
  const me = politics.player.f;
  if (me) { const pay = 40 * (politics.rank() + 1); G.credits += pay; }
  battles.check(world.def.id);
  persist();
}
/** Plot a multi-jump route on the galaxy map; NAV then follows the gates one by one. */
function plotRoute(id) {
  if (!id) { G.route = null; hud.toast('ROUTE CLEARED', 1); return; }
  const path = galaxyRoute(world.def.id, id);
  if (!path) { nag('NO ROUTE'); return; }
  G.route = path; G.nav = null; followRoute();
  hud.toast(`ROUTE TO ${SYS[id].name.toUpperCase()} · ${path.length - 1} JUMPS`, 2);
}
function followRoute() {
  if (!G.route) return;
  const here = world.def.id, i = G.route.indexOf(here);
  if (i < 0) { G.route = galaxyRoute(here, G.route[G.route.length - 1]); return followRoute(); }
  if (i === G.route.length - 1) { hud.banner('ROUTE COMPLETE', SYS[here].name.toUpperCase(), 3); G.route = null; return; }
  const gate = world.gateTo(G.route[i + 1]);
  if (gate) G.nav = { type: 'poi', id: gate.id, name: gate.name, pos: gate.pos, kind: 'gate', radius: gate.radius };
}

function clearShips() {
  G.wingmen.despawnAll(true);
  for (const s of combat.ships) if (s !== G.player) { s.removed = true; s.alive = false; }
  combat.sweep(); combat.clearProjectiles(); fx.clear();
}
/** Place the player at a sector entry: arriving gate, docked station, or spawn. */
function placePlayer(at) {
  const p = G.player;
  const pos = new THREE.Vector3(), dir = new THREE.Vector3(0, 0, -1);
  if (at && at.kind === 'gate') { dir.copy(at.normal); pos.copy(at.pos).addScaledVector(dir, 900); }
  else if (at && at.kind === 'station') { dir.set(-at.pos.x, 0, -at.pos.z).normalize(); pos.copy(at.pos).addScaledVector(dir, at.radius + 700); }
  else if (at && at.kind === 'planet') { dir.set(-at.pos.x, 0, -at.pos.z).normalize(); pos.copy(at.pos).addScaledVector(dir, at.radius * 1.05 + 2600); }
  else if (at && at.kind === 'surface') { pos.copy(at.pos); dir.set(-Math.sin(at.yaw), 0, -Math.cos(at.yaw)); }
  else world.fromHub(world.def.spawn || [0, 0, 0], pos);
  if (world.terrain) pos.y = Math.max(pos.y, world.groundAt(pos.x, pos.z) + p.boundR + 250);
  p.reset(pos, Math.atan2(-dir.x, -dir.z));
  rig.snapTo(p.pos); rig.yaw = p.physics.yaw;
}
function loadSector(id, at = null) {
  battles.leave();
  clearShips();
  G.surface = null; G.agl = null;
  if (!world.def || world.def.id !== id || world.surface) world.load(id);
  G.encounters.reset(world.def);
  G.traffic.reset();
  G.nav = null;
  placePlayer(at);
  if (G.mode === 'open') { G.wingmen.spawnAll(); if (G.route) followRoute(); autoTrack(); battles.check(world.def.id); }
  // build ground materials for this system's landable worlds in the background, before anyone descends
  for (const p of world.pois) if (p.kind === 'planet' && p.landable) prefetchGround(surfaceProfile(p.planet).kind);
}
/* ---------------- planet surfaces ---------------- */
function pirateFor(def) { const o = politics.owner(def.id); return o && isPirate(o) ? o : (SYS[def.id].x > 0 ? 'talon' : 'wolf'); }
function enterSurface(planet, opts = {}) {
  battles.leave();
  clearShips();
  const colony = planet.colony;
  const outpost = !colony && Math.random() < 0.4 ? { faction: pirateFor(world.def) } : null;
  const info = world.loadSurface(planet, { colony, outpost, weather: G.forceWeather });
  G.nav = null; G.route = G.route || null;
  const director = new SurfaceDirector({
    combat, spawnShip, politics, hud, contracts, battles, getPlayer: () => G.player,
    reward: (n, msg) => reward(n, msg), sysId: () => world.def.id, pirateFor: () => pirateFor(world.def),
  });
  G.surface = { planet, director };
  if (world.atmo) world.atmo.onThunder = (d) => { rig.shake = Math.max(rig.shake, Math.max(0.4, 3 - d / 4000)); };
  const landed = () => {           // the ground war starts once you're down in the lower atmosphere
    director.setup(planet, colony, outpost, info);
    if (info.weather !== 'none') setTimeout(() => hud.toast(`WEATHER · ${info.weatherName}`, 3), 4500);
    refreshSides();
    G.wingmen.spawnAll();
    const city = world.pois.find((p) => p.kind === 'city');
    if (city) G.nav = resolveNav({ type: 'poi', id: city.id });
  };
  if (opts.instant) {
    placePlayer({ kind: 'surface', pos: info.entry.pos, yaw: info.entry.yaw });
    G.player.physics.vel.copy(G.player.fwd).multiplyScalar(G.player.bp.flight.maxSpeed * 0.6);
    landed(); return;
  }
  const kind = info.prof.atmo ? info.prof.kind : 'airless';
  G.player.reset(new THREE.Vector3(0, 0, 0), 0);
  G.player.inTransit = true;
  G.entry = new EntrySequence({
    mode: 'entry', kind, player: G.player, target: info.center.clone(),
    groundAt: (x, z) => world.groundAt(x, z), sphereY: (x, z, a) => world.sphereY(x, z, a), fx, rig, hud,
    onDone: () => {
      G.entry = null; G.player.inTransit = false; pipeline.setHeat(0);
      const p = G.player; p.physics.vel.copy(p.fwd).multiplyScalar(p.bp.flight.maxSpeed * 0.8); p.physics.throttle = 0.6;
      hud.banner(`${planet.name.toUpperCase()}`, 'ENTRY COMPLETE · YOU HAVE CONTROL', 3);
      landed();
    },
  });
  rig.snapTo(G.player.pos); rig.yaw = G.player.physics.yaw;
  hud.banner('ENTRY INTERFACE', `${planet.name.toUpperCase()} · ⌀ ${Math.round(info.radiusKm * 2).toLocaleString()} KM · ${kind === 'airless' ? 'POWERED DESCENT' : info.weatherName}`, 4);
}
/** Climb out under power, then jump back to the system map. */
function startAscent() {
  const planet = G.surface.planet;
  G.player.inTransit = true; G.lock = null;
  G.entry = new EntrySequence({
    mode: 'ascent', kind: 'ascent', player: G.player, groundAt: (x, z) => world.groundAt(x, z), sphereY: (x, z, a) => world.sphereY(x, z, a), fx, rig, hud,
    onDone: () => { G.entry = null; G.player.inTransit = false; pipeline.setHeat(0); startTransit('orbit', planet); },
  });
  hud.banner('ASCENT', 'MAIN ENGINES AT FULL POWER', 3);
}
function leaveSurface() {
  const planet = G.surface.planet;
  loadSector(world.def.id);
  const poi = world.poi('planet:' + planet.name);
  placePlayer(poi);
  G.player.physics.vel.copy(G.player.fwd).multiplyScalar(G.player.bp.flight.maxSpeed * 0.5);
  G.wingmen.despawnAll(true); G.wingmen.spawnAll();
}
function startTransit(kind, planet) {
  G.jumping = { t: 0, kind, planet, swapped: false };
  G.player.cruise.reset();
  btn('jumpFx').classList.add('on');
  rig.shake = 5;
}
function navTargets() {
  const out = [];
  if (G.mode === 'open' && G.campaign.target(world)) out.push({ type: 'mission', id: 'mission' });
  for (const p of world.pois) if (p.kind === 'station' || p.kind === 'gate' || p.kind === 'city' || (p.kind === 'planet' && p.landable)) out.push({ type: 'poi', id: p.id });
  for (const e of G.encounters.list) if (e.state !== 'done' && e.kind !== 'ambush') out.push({ type: 'enc', id: e.id });
  return out;
}
function resolveNav(t) {
  if (!t) return null;
  if (t.type === 'mission') return G.campaign.target(world);
  if (t.type === 'poi') { const p = world.poi(t.id); return p && { ...t, name: p.name, pos: p.pos, kind: p.kind, radius: p.radius }; }
  const e = G.encounters.list.find((x) => x.id === t.id);
  return e && e.state !== 'done' && { ...t, name: `${e.icon} ${e.name.toUpperCase()}`, pos: e.pos, kind: 'enc', radius: 1500 };
}
function setNav(t) {
  if (G.mode !== 'open') { nag('NAVIGATION IS FOR OPEN WORLD'); return; }
  G.nav = resolveNav(t);
  if (G.nav) hud.toast(`COURSE SET · ${G.nav.name}`, 1.4);
}
function cycleNav() {
  const p = G.player;
  const list = navTargets().map(resolveNav).filter(Boolean).sort((a, b) => a.pos.distanceToSquared(p.pos) - b.pos.distanceToSquared(p.pos));
  if (!list.length) return;
  const i = G.nav ? list.findIndex((x) => x.id === G.nav.id) : -1;
  setNav(list[(i + 1) % list.length]);
}
function toggleCruise() {
  if (G.mode !== 'open') { nag('CRUISE DRIVE IS FOR OPEN WORLD'); return; }
  const r = G.player.cruise.toggle(combat);
  if (r) nag(r); else if (G.player.cruise.state === 'spool') hud.toast('CRUISE DRIVE SPOOLING', 1.2);
}
function startJump(to) {
  G.jumping = { t: 0, to, from: world.def.id, swapped: false };
  G.player.cruise.reset();
  btn('jumpFx').classList.add('on');
  rig.shake = 6;
}
function updateJump(dt) {
  const J = G.jumping; J.t += dt;
  if (J.kind) {   // atmospheric entry / climb back to orbit
    const kind = J.kind === 'land' && surfaceProfile(J.planet).kind;
    if (kind && !groundReady(kind)) { prefetchGround(kind); J.t = Math.min(J.t, 0.5); if (!J.told) { J.told = true; hud.toast('ENTERING ATMOSPHERE…', 2); } }
    else if (!J.swapped && J.t > 0.5) { J.swapped = true; if (J.kind === 'land') enterSurface(J.planet); else leaveSurface(); persist(); }
    if (J.swapped && J.t > 1.3) {
      btn('jumpFx').classList.remove('on'); G.jumping = null;
      if (J.kind === 'orbit') hud.banner(J.planet.name.toUpperCase(), 'BACK IN ORBIT', 2.5);
    }
    return;
  }
  if (!J.swapped && J.t > 0.5) {
    J.swapped = true;
    world.load(J.to);
    loadSector(J.to, world.gateTo(J.from));
    checkSectorObjective();
    courseToHub();
    persist();
  }
  if (J.t > 1.3) {
    btn('jumpFx').classList.remove('on'); G.jumping = null;
    if (G.route) G.autoCruiseT = 2;
    const d = world.def;
    hud.banner(d.name.toUpperCase(), `${'⚠'.repeat(d.danger)} · ${d.desc}`, 4);
  }
}
let actWas = false;
function updateAction(dt, cmd) {
  const p = G.player; G.action = null;
  if (G.mode !== 'open' || !p.alive || p.cruise.engaged) { actWas = cmd.act; return; }
  const slow = p.physics.speed < Math.max(40, p.bp.flight.maxSpeed * 0.6);
  if (G.surface) {
    if (G.agl > 900) G.action = { kind: 'orbit', label: `${isTouch ? '' : '[H] '}RETURN TO ORBIT` };
  } else for (const poi of world.pois) {
    if (poi.kind !== 'planet' || !poi.landable) continue;
    if (p.pos.distanceTo(poi.pos) < poi.radius + 400000) prefetchGround(surfaceProfile(poi.planet).kind);
    if (p.pos.distanceTo(poi.pos) < poi.radius + 60000) { G.action = { kind: 'land', label: `${isTouch ? '' : '[H] '}DESCEND · ${poi.colony ? poi.colony.name.toUpperCase() : poi.name}`, poi }; break; }
  }
  for (const poi of world.pois) {
    if (poi.kind !== 'station' || !poi.dockable) continue;
    if (p.pos.distanceTo(poi.pos) < poi.radius + 900 && slow) { G.action = { kind: 'dock', label: `${isTouch ? '' : '[H] '}DOCK`, poi }; break; }
  }
  if (!G.action) {
    const e = G.encounters.salvageable(p);
    if (e && slow) {
      G.action = { kind: 'salvage', label: `${isTouch ? '' : '[H] '}${cmd.act ? 'SALVAGING' : 'HOLD TO SALVAGE'}`, enc: e, progress: e.salvage };
      if (cmd.act) G.action.progress = G.encounters.salvage(e, dt);
    }
  }
  if (G.action && G.action.kind === 'dock' && cmd.act && !actWas) dock(G.action.poi);
  if (G.action && G.action.kind === 'land' && cmd.act && !actWas) descend(G.action.poi);
  if (G.action && G.action.kind === 'orbit' && cmd.act && !actWas) ascend();
  actWas = cmd.act;
}
function descend(poi) {
  if (combat.nearestHostile(G.player, 2500)) { nag('CANNOT DESCEND · HOSTILES NEARBY'); return; }
  startTransit('land', poi.planet);
  hud.toast(`ATMOSPHERIC ENTRY · ${poi.name}`, 1.6);
}
function ascend() {
  if (combat.nearestHostile(G.player, 1500)) { nag('CANNOT BREAK ATMOSPHERE · HOSTILES TOO CLOSE'); return; }
  startAscent();
}
let dockedAt = null;
function dock(poi) {
  if (combat.nearestHostile(G.player, 3000)) { nag('CANNOT DOCK · HOSTILES NEARBY'); return; }
  if (poi.faction && politics.hostile('player', poi.faction)) { nag(`DOCKING DENIED · THE ${POWERS[poi.faction]?.short || ''} CONSIDER YOU HOSTILE`); return; }
  dockedAt = poi; state = 'dock';
  G.player.shields.reset(); G.player.power.reset(); G.player.weapons.reset(); G.player.clearEffects();
  save.dock = { sector: world.def.id, id: poi.id };
  persist();
  if (document.pointerLockElement) document.exitPointerLock();
  drydock.open(poi.name, poi.faction);
  G.campaign.event('dock', { poiId: poi.id, sector: world.def.id });
}
/** Swap hull / loadout while docked: rebuild the player ship at the berth and bring the wing along. */
function refit(hull) {
  const frac = hull === G.player.bp.id ? G.player.hullFrac : 1;
  createPlayer(hull);
  G.player.hull = G.player.hullMax * frac;
  placePlayer(dockedAt);
  save.ship = hull;
  G.wingmen.spawnAll();
  hud.setPlayer(G.player);
}

/* ---------------- game state ---------------- */
let state = 'menu';
const overlay = btn('overlay'), gameover = btn('gameover');
function onPlayerDeath() {
  hud.banner(`${G.player.name} LOST`, 'REACTOR BREACH', 3);
  G.player.cruise.reset();
  setTimeout(() => {
    state = 'dead';
    if (G.mode === 'open') {
      const loss = Math.round(G.credits * 0.1); G.credits -= loss; persist();
      btn('goStats').innerHTML = `${G.player.bp.className} lost in ${world.def.name}. Insurance deductible: <b>−${loss.toLocaleString()} CR</b>. Balance <b>${G.credits.toLocaleString()} CR</b>.`;
      btn('relaunch').textContent = 'RESPAWN';
    } else {
      btn('goStats').innerHTML = `${G.player.bp.className} · reached wave <b>${G.director.wave}</b> · <b>${G.kills}</b> kills · score <b>${G.score}</b>`;
      btn('relaunch').textContent = 'RELAUNCH';
    }
    gameover.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
  }, 2600);
}
function startRun(bpId, mode = selectedMode) {
  const modeChanged = G.mode !== mode; G.mode = mode;
  if (bpId !== G.player.bp.id || modeChanged || mode === 'open') createPlayer(bpId);
  G.score = 0; G.kills = 0; G.lock = null; G.nav = null;
  if (mode === 'survival') {
    loadSector('kepler'); G.player.reset(new THREE.Vector3(0, 0, 0), 0); rig.snapTo(G.player.pos);
    G.wingmen.despawnAll(true);
    G.director.reset();
  } else {
    const dockSector = save.dock && SECTORS[save.dock.sector] ? save.dock.sector : null;
    const sector = dockSector || (SECTORS[save.sector] ? save.sector : 'kepler');
    if (world.def?.id !== sector) world.load(sector);
    loadSector(sector, dockSector ? world.poi(save.dock.id) : null);
    checkSectorObjective(); autoTrack();
    persist();
    if (!G.campaign.done) setTimeout(() => { if (state === 'play' && G.campaign.mission && G.campaign.objective) hud.banner(`MISSION · ${G.campaign.mission.title.toUpperCase()}`, G.campaign.objective.text.toUpperCase(), 3.5); }, 4200);
  }
  gameover.style.display = 'none'; overlay.style.display = 'none'; state = 'play';
  hud.toast(`${G.player.name} · ${G.player.bp.className.toUpperCase()} READY`, 2);
  if (mode === 'open') { const d = world.def; hud.banner(d.name.toUpperCase(), `${'⚠'.repeat(d.danger)} · ${d.desc}`, 4); }
  canvas.focus();
}
btn('engage').addEventListener('click', () => {
  if (selectedMode === 'open' && !save.owned.hulls.includes(selected)) { selectClass(selected, true); return; }
  if (state === 'menu' || state === 'dead' || selected !== G.player.bp.id || selectedMode !== G.mode) startRun(selected, selectedMode);
  else { overlay.style.display = 'none'; canvas.focus(); } // resumed from the help screen
});
btn('relaunch').addEventListener('click', () => startRun(G.player.bp.id, G.mode));
btn('changeShip').addEventListener('click', () => { gameover.style.display = 'none'; overlay.style.display = 'flex'; selectClass(G.player.bp.id); });

function useModule(i) {
  const p = G.player; if (!p.alive || state !== 'play') return;
  if (p.cruise.engaged) { nag('MODULES OFFLINE IN CRUISE'); return; }
  p.lockTarget = G.lock;
  const r = p.modules.activate(i);
  const b = document.querySelector(`.mbtn[data-slot="${i}"]`);
  if (!r.ok) {
    nag(r.reason);
    if (b) { b.classList.remove('refuse'); void b.offsetWidth; b.classList.add('refuse'); }
    return;
  }
  hud.toast(r.off ? `${r.slot.def.name.toUpperCase()} OFF` : r.slot.def.name.toUpperCase(), 1.1);
}

function handleEvents() {
  const player = G.player;
  for (const e of input.drainEvents()) {
    if (G.jumping && e !== 'debug') continue;
    if (e.startsWith('route:')) { if (player.alive) player.power.route(e.slice(6)); }
    else if (e.startsWith('module:')) useModule(+e.slice(7));
    else if (e === 'zoom') { rig.zoom = !rig.zoom; document.body.classList.toggle('zoom', rig.zoom); btn('btnZoom').classList.toggle('on', rig.zoom); }
    else if (e === 'debug') { document.body.classList.toggle('dbg'); btn('dbgBtn').classList.toggle('on'); }
    else if (e === 'align') {
      player.physics.align = !player.physics.align; const b = btn('alignBtn');
      b.classList.toggle('on', player.physics.align);
      hud.toast(player.physics.align ? 'PITCH FOLLOWS AIM' : 'AUTO-LEVEL', 1);
    }
    else if (e === 'lock') cycleLock();
    else if (e === 'cruise') { if (state === 'play' && player.alive) toggleCruise(); }
    else if (e === 'map') { if (G.mode === 'open') mapView.toggle(mapState); else nag('MAP IS FOR OPEN WORLD'); }
    else if (e === 'nav') cycleNav();
    else if (e === 'auto') {
      G.autofire = !G.autofire; btn('autoBtn').classList.toggle('on', G.autofire);
      hud.toast(G.autofire ? 'AUTO-FIRE ON · ALL WEAPONS ENGAGE YOUR LOCK IN RANGE' : 'AUTO-FIRE OFF', 1.6);
    }
    else if (e === 'wing') {
      if (!G.wingmen.ships.length) nag('NO WINGMEN · HIRE ESCORTS AT A DRYDOCK');
      else hud.toast(`WING ORDERS · ${ORDER_NAME[G.wingmen.cycleOrders()]}`, 1.4);
    }
    else if (e === 'res') {
      const i = RES_STEPS.findIndex((r) => r >= resScale - 0.01); resScale = RES_STEPS[(i + 1) % RES_STEPS.length];
      pipeline.setPixelRatio(resScale); world.setPixelRatio(resScale); resize(); hud.toast(`RENDER SCALE ${resScale}×`, 1);
    }
    else if (e === 'help') { overlay.style.display = 'flex'; selectClass(player.bp.id); selectMode(G.mode); }
  }
}

/* ---------------- targeting ---------------- */
const _d = new THREE.Vector3();
function cycleLock() {
  const player = G.player;
  const list = combat.ships.filter((s) => s.alive && combat.hostile(s, player))
    .sort((a, b) => a.pos.distanceToSquared(player.pos) - b.pos.distanceToSquared(player.pos));
  if (!list.length) { G.lock = null; return; }
  G.lock = list[(list.indexOf(G.lock) + 1) % list.length]; G.lockHold = 4;
  hud.toast(`LOCKED ${G.lock.name}`, 0.8);
}
function updateLock(dt) {
  const player = G.player;
  G.lockHold -= dt;
  if (G.lock && (!G.lock.alive || G.lock.pos.distanceTo(player.pos) > GAME.combat.lockRange)) G.lock = null;
  if (G.lockHold <= 0) {
    let best = null, bestAng = GAME.combat.lockCone;
    for (const s of combat.ships) {
      if (!s.alive || !combat.hostile(s, player)) continue;
      const ang = rig.aimDir.angleTo(_d.subVectors(s.pos, camera.position));
      if (ang < bestAng) { bestAng = ang; best = s; }
    }
    if (best) G.lock = best;
  }
  if (!G.lock) G.lock = combat.nearestHostile(player, GAME.combat.lockRange);
  player.lockTarget = G.lock;
  if (G.lock) {
    const sp = player.weapons.primary.speed * player.mods.boltSpeed;
    let t = G.lock.pos.distanceTo(player.pos) / sp;
    G.lead.copy(G.lock.vel).sub(player.vel).multiplyScalar(t).add(G.lock.pos);
    t = G.lead.distanceTo(player.pos) / sp;
    G.lead.copy(G.lock.vel).sub(player.vel).multiplyScalar(t).add(G.lock.pos);
  }
}

/* ---------------- loop ---------------- */
/** HUD scale factor from the real viewport, so controls never pile up on small or short screens. */
function layoutHud() {
  const W = innerWidth, H = innerHeight, portrait = H > W * 1.1;
  const s = portrait ? Math.min(W / 430, H / 860) : Math.min(W / 900, H / 440);
  document.documentElement.style.setProperty('--s', Math.max(0.55, Math.min(1.25, s)).toFixed(3));
  document.body.classList.toggle('portrait', portrait);
}
function resize() { pipeline.resize(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); layoutHud(); }
layoutHud();
addEventListener('resize', resize);
if (window.visualViewport) visualViewport.addEventListener('resize', resize);

/** Open-world piloting assists: autopilot steering/climb toward the nav target, arrival drop, gates, interdiction. */
function openWorldFlight(dt, cmd) {
  const p = G.player, cr = p.cruise;
  G.autopilot = false;
  if (G.autoCruiseT > 0) { G.autoCruiseT -= dt; if (G.autoCruiseT <= 0 && cr.state === 'off' && G.nav) cr.toggle(combat); }
  if (G.nav) G.nav = resolveNav(G.nav);
  if (cr.state === 'on' || cr.state === 'spool') {
    cr.climb = cmd.lift * Math.max(250, cr.speed * 0.5);            // climb authority scales with supercruise speed
    const aim = G.nav ? world.routeVia(p.pos, G.nav.pos, G.nav.kind === 'planet' ? G.nav.id : null, _via) || G.nav.pos : null;
    if (G.nav && Math.abs(cmd.yaw) < 0.15) {
      _d.subVectors(aim, p.pos);
      const err = wrapAngle(Math.atan2(-_d.x, -_d.z) - p.physics.yaw);
      cmd.yaw = clamp(-err * 2.5, -1, 1);
      const hd = Math.hypot(_d.x, _d.z) || 1, lim = Math.max(350, cr.speed * 0.9);
      cr.climb = clamp((_d.y / hd) * cr.speed + _d.y * 0.6, -lim, lim);   // aim the flight path at the target in 3D
      G.autopilot = true;
    }
    cr.target = aim === G.nav?.pos ? aim : null;      // only brake for the destination itself, not a limb waypoint
    if (cr.state === 'on' && G.nav && G.nav.kind !== 'gate') {
      const stop = G.nav.radius * (G.nav.kind === 'planet' ? 1.05 : 1) + 1200 + p.physics.speed * 0.8;
      if (p.pos.distanceTo(G.nav.pos) < stop) cr.drop('arrived');
    }
    if (cr.state === 'on' && !G.surface && G.encounters.maybeInterdict(dt)) cr.drop('interdicted');
  }
  if (G.surface) {
    if (G.agl < p.boundR * 0.8 + 60 && p.physics.vel.y < -4) nag('PULL UP · TERRAIN');
    return;
  }
  for (const poi of world.pois) {
    if (poi.kind !== 'gate') continue;
    const gd = p.pos.distanceTo(poi.pos);
    // fly through the ring, or (on course for this gate in cruise) get pulled in by its capture field
    if (gd < poi.radius * 0.8 || (cr.engaged && G.nav && G.nav.id === poi.id && gd < GATE_CAPTURE)) {
      if (gd >= poi.radius * 0.8) hud.toast('GATE CAPTURE FIELD · JUMPING', 1.5);
      startJump(poi.to); return;
    }
  }
}

const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, fpsWarned = false;
function fpsWatch(dt) {
  if (fpsWarned || state !== 'play' || QUALITY_ID === 'low') return;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 12) {
    const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (fps < 32) { fpsWarned = true; hud.toast(`LOW FPS (${fps.toFixed(0)}) · LOWER GRAPHICS IN THE ? MENU`, 4); }
  }
}
const markerList = [];

/**
 * Auto-fire: with a lock, every weapon that can reach it fires at its lead point.
 * Turrets track the target instead of the reticle while it's on.
 */
const _auto = new THREE.Vector3(), _autoDir = new THREE.Vector3();
function autoFire(cmd, p) {
  const t = G.lock;
  if (!t || !t.alive || p.cruise.engaged) return;
  _auto.copy(G.lead); _autoDir.subVectors(_auto, p.pos).normalize();
  cmd.aimPoint = _auto; cmd.aimDir = _autoDir;
  const d = t.pos.distanceTo(p.pos), w = p.weapons;
  if (d < w.primaryRange()) cmd.fire = true;
  if (w.broadside && d < w.broadside.speed * w.broadside.life * 0.85) cmd.broadside = true;
  if (w.launcher && w.launchReload <= 0 && d > w.launcher.minRange && d < w.launcher.maxRange) cmd.launch = true;
}

/** Entry / ascent: the profile flies the ship; the pilot steers crossrange and can time-warp. */
function stepEntry(dt, raw) {
  const p = G.player, E = G.entry;
  G.action = { kind: 'warp', label: `${isTouch ? '' : '[H] '}TIME WARP ${E.warp === 1 ? '×1 → ×4' : '×4 → ×1'}` };
  if (raw.act && !actWas) E.warp = E.warp === 1 ? 4 : 1;
  actWas = raw.act;
  E.update(dt, raw);
  checkRebase();
  p.updateFx(dt);
  rig.update(dt, input.consumeLook(), p);
  keepCameraAboveGround();
  if (!G.entry) return;
  const T = G.entryT = E.telemetry();
  pipeline.setHeat(E.h || 0);
  G.agl = p.pos.y - world.groundAt(p.pos.x, p.pos.z);
  G.missionText = `${E.mode === 'ascent' ? '▲' : '▼'} ${T.phase}`;
  G.modeText = `${G.surface.planet.name.toUpperCase()} · ${E.mode === 'ascent' ? 'ASCENT' : 'ENTRY'}`;
  G.incoming = 0;
}
/** True-scale planets: re-centre the world under the player when they travel far from the frame origin. */
function checkRebase() {
  const p = G.player;
  if (!world.terrain) {           // space: translate everything so the player stays near the origin
    if (p.pos.lengthSq() < 20000 * 20000) return;
    const d = p.pos.clone();
    world.shiftOrigin(d);
    const wps = new Set();
    for (const s of combat.ships) { s.pos.sub(d); s.model.root.updateMatrixWorld(true); s.updateHitSpheres(); if (s.ai && s.ai.waypoints) wps.add(s.ai.waypoints); }
    const seen = new Set();
    for (const list of wps) for (const v of list) if (!seen.has(v)) { seen.add(v); v.sub(d); }
    G.encounters.shift(d); battles.shift(d);
    combat.clearProjectiles(); fx.clear();
    rig.focus.sub(d); camera.position.sub(d); camera.updateMatrixWorld();
    return;
  }
  const T = world.rebase(p.pos.x, p.pos.z);
  if (!T) return;
  const waypoints = new Set(), f = new THREE.Vector3();
  for (const s of combat.ships) {
    T.point(s.pos); T.dir(s.vel);
    f.set(-Math.sin(s.physics.yaw), 0, -Math.cos(s.physics.yaw)); T.dir(f); s.physics.yaw = Math.atan2(-f.x, -f.z);
    s.model.root.updateMatrixWorld(true); s.updateHitSpheres();
    if (s.ai && s.ai.waypoints) waypoints.add(s.ai.waypoints);
  }
  const seen = new Set();
  for (const list of waypoints) for (const v of list) if (!seen.has(v)) { seen.add(v); T.point(v); }
  combat.clearProjectiles(); fx.clear();
  if (G.surface && G.surface.director.rebase) G.surface.director.rebase(T);
  if (G.entry) G.entry.rebase(T);
  rig.snapTo(p.pos);
}
function keepCameraAboveGround() {
  if (!world.terrain) return;
  const c = camera.position, g = world.groundAt(c.x, c.z) + 12;
  if (c.y < g) { c.y = g; camera.updateMatrixWorld(); }
}
function step(dt) {
  G.time += dt;
  const player = G.player;
  const raw = input.poll();
  handleEvents();
  if (G.jumping) { updateJump(dt); rig.update(dt, input.consumeLook(), player); return; }
  if (state === 'dock') { rig.update(dt, input.consumeLook(), player); G.action = null; return; }
  if (G.entry && state === 'play') { stepEntry(dt, raw); return; }
  const playing = state === 'play' && player.alive;
  const cmd = G.cmd;
  Object.assign(cmd, raw); cmd.target = G.lock;
  cmd.aimPoint = rig.aimPoint; cmd.aimDir = rig.aimDir;
  if (playing && G.autofire) autoFire(cmd, player);
  if (playing && G.mode === 'open') openWorldFlight(dt, cmd);
  if (G.jumping) return;
  player.update(dt, playing ? cmd : IDLE);
  rig.update(dt, input.consumeLook(), player);
  keepCameraAboveGround();
  updateLock(dt);
  rig.computeAim((s) => combat.hostile(s, player), combat.ships, G.lock, G.lock ? G.lead : null);
  G.assisted = rig.assisted;
  if (state !== 'menu') {
    for (const s of combat.ships) if (s.ai && s.alive) s.update(dt, s.ai.update(dt));
    combat.update(dt);
    combat.endFrame();
    world.collide(combat.ships, combat, dt);
    checkRebase();
    combat.sweep();
    if (G.mode === 'survival') G.director.update(dt);
    else if (player.alive && G.surface) {
      G.surface.director.update(dt);
      G.wingmen.update();
      galaxyTick(dt);
    } else if (player.alive) {
      G.encounters.update(dt);
      G.wingmen.update();
      G.traffic.update(dt);
      G.campaign.update(dt, { sector: world.def.id, player, spawnShip, world });
      battles.update(dt);
      galaxyTick(dt);
    }
    updateAction(dt, raw);
  }
  G.incoming = combat.incomingMissiles(player, 2500);
  G.etaT = (G.etaT || 0) - dt;
  if (G.etaT <= 0) { G.etaT = 0.25; G.navEta = G.nav ? travelEta(G.nav.pos, G.nav.kind === 'planet' ? G.nav.radius : 0, G.nav.kind, G.nav.id) : null; }
  G.missionText = G.mode === 'open' ? (G.surface ? G.surface.director.text : contracts.ticker(world.def.id) || G.campaign.text()) : '';
  G.agl = world.terrain ? player.pos.y - world.groundAt(player.pos.x, player.pos.z) : null;
  G.wingText = G.mode === 'open' ? G.wingmen.statusText() : '';
  const own = politics.owner(world.def.id);
  G.modeText = G.mode === 'open' ? (G.surface ? `${G.surface.planet.name.toUpperCase()} · SURFACE` : `${world.def.name.toUpperCase()} · ${own ? POWERS[own].short : 'FREE'} ${'⚠'.repeat(world.def.danger)}`) : G.director.statusText;
  saveT += dt; if (saveT > 15 && G.mode === 'open' && state === 'play') { saveT = 0; persist(); }
}

const ZERO_V = new THREE.Vector3();
const entryEl = (() => { const d = document.createElement('div'); d.id = 'entryHud'; document.getElementById('hud').appendChild(d); return d; })();
function updateEntryHud() {
  const E = G.entry, T = G.entryT;
  entryEl.style.display = E && T ? 'block' : 'none';
  if (!E || !T) return;
  const mm = Math.floor(T.left / 60), ss = String(Math.floor(T.left % 60)).padStart(2, '0');
  const hot = T.temp > 900 ? 'hot' : T.temp > 400 ? 'warm' : '';
  entryEl.innerHTML = `<b>${T.phase}</b><div class="eRow"><span>ALT</span>${T.alt.toFixed(1)} km<span>SPD</span>${Math.round(T.speed).toLocaleString()} m/s${T.mach ? ` · M${T.mach.toFixed(1)}` : ''}</div>`
    + `<div class="eRow"><span>HULL TEMP</span><i class="${hot}">${T.temp.toLocaleString()} °C</i><span>LOAD</span>${T.g.toFixed(1)} g</div>`
    + `<div class="eBar"><i style="width:${(T.s * 100).toFixed(1)}%"></i></div><div class="eRow"><span>${E.mode === 'ascent' ? 'ORBIT IN' : 'ENTRY ENDS IN'}</span>${mm}:${ss}${T.warp > 1 ? ' <em>TIME ×4</em>' : ''}</div>`;
}
function frame() {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  const dt = Math.min(clock.getDelta(), 0.05);
  step(dt);
  const player = G.player;
  document.body.classList.toggle('cruising', player.cruise.engaged);
  cloakMaterial().uniforms.uTime.value = G.time;
  world.update(dt, camera, G.entry ? ZERO_V : player.vel, G.entry ? false : player.physics.cruising);
  fx.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  fx.update(dt);
  vfx.update(dt, camera, renderer);
  world.focusShadows(rig.focus, Math.max(320, player.bp.length * 2.2));
  G.hitFx = Math.max(0, G.hitFx - dt * 3); pipeline.setHit(G.hitFx);
  fpsWatch(dt);
  // planets render in a separate pass, so cull main-pass objects (and their markers) that sit behind one
  world.cullOccluded(camera.position);
  for (const s of combat.ships) if (s.alive && s !== player && !s.cloakVisual) s.model.root.visible = !world.occluded(camera.position, s.pos, s.boundR);
  markerList.length = 0;
  for (const poi of world.pois) {
    if (poi.kind !== 'station' && poi.kind !== 'gate' && poi.kind !== 'city') continue;
    const isNav = G.nav && G.nav.id === poi.id;
    markerList.push({ pos: poi.pos, name: poi.name, cls: 'sta', offscreen: isNav, nav: isNav });
  }
  if (G.mode === 'open') {
    const mt = G.surface ? null : G.campaign.target(world);
    if (mt && mt.kind === 'mission') markerList.push({ pos: mt.pos, name: `◆ ${mt.name}`, cls: 'mis', offscreen: true, nav: G.nav && G.nav.id === 'mission' });
  }
  if (G.mode === 'open') { const bm = battles.marker(); if (bm) markerList.push(bm); }
  if (G.mode === 'open') for (const m of G.encounters.markers()) { m.nav = G.nav && G.nav.id === m.enc.id; markerList.push(m); }
  for (const s of combat.ships) {
    if (!s.alive || s === player) continue;
    const hostile = combat.hostile(s, player); s.hostileToPlayer = hostile;
    if (!hostile && s.emplacement) continue;
    if (!hostile && s.side !== 'player' && s.pos.distanceTo(player.pos) > 6000 && !s.battle) continue;
    if (!hostile && s.pos.distanceTo(player.pos) > 6000) continue;
    markerList.push({ pos: s.pos, name: s.elite ? s.name : hostile ? s.bp.short : s.name, cls: hostile ? 'tgt' : s.side === 'player' || (politics.player.f && s.side === politics.player.f) ? 'ally' : 'neu', offscreen: hostile, lock: s === G.lock, ship: s });
  }
  for (let i = markerList.length - 1; i >= 0; i--) {
    const m = markerList[i];
    if (!m.nav && !m.lock && world.occluded(camera.position, m.pos, m.ship ? m.ship.boundR : 0)) markerList.splice(i, 1);
  }
  hud.updateMarkers(camera, markerList);
  hud.updateLead(camera, G.lead, !!G.lock && player.alive && !player.cruise.engaged);
  hud.update(dt, G);
  updateEntryHud();
  if (mapView.open && ((G.time * 4) | 0) !== mapView._tick) { mapView._tick = (G.time * 4) | 0; mapView.draw(); }
  farCamera.position.copy(camera.position); farCamera.quaternion.copy(camera.quaternion);
  farCamera.fov = camera.fov; farCamera.aspect = camera.aspect; farCamera.near = world.farNear; farCamera.far = world.farFar;
  farCamera.updateProjectionMatrix(); farCamera.updateMatrixWorld();
  renderer.info.reset();
  pipeline.render(G.time);
  G.frameMs = performance.now() - t0;
}

/* ---------------- boot ---------------- */
world.load(SECTORS[save.sector] ? save.sector : 'kepler');
createPlayer(selected);
G.director.player = G.player;
G.encounters.reset(world.def);
placePlayer(save.dock && save.dock.sector === world.def.id ? world.poi(save.dock.id) : null);
buildClassPicker();
window.__aegisBooted = true;
window.__aegis = G;
Object.assign(G, { courseToHub, descend, ascend, enterSurface: (p) => enterSurface(p, { instant: true }), enterSurfaceFlown: (p) => enterSurface(p), skipEntry: () => { if (G.entry) G.entry.t = G.entry.P.T - 0.01; }, leaveSurface, useModule, startRun, setNav, toggleCruise, cycleNav, startJump, dock, drydock, refit, plotRoute, galaxyTick: () => { politicsT = 99; galaxyTick(0); } });
/** Test hook: advance the simulation without rendering. */
window.__aegisSim = (seconds, dt = 1 / 30) => { for (let t = 0; t < seconds; t += dt) { step(dt); fx.update(dt); vfx.update(dt, camera, renderer); } };
const engage = btn('engage');
engage.disabled = false; engage.textContent = 'ENGAGE';
frame();
