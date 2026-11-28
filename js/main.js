import * as THREE from 'three';
import { isTouch } from './core/utils.js';
import { initAssets, cloakMaterial } from './core/assets.js';
import { ParticlePool } from './core/pools.js';
import { InputManager } from './core/inputManager.js';
import { CameraRig } from './core/cameraRig.js';
import { GAME } from './config/game.js';
import { BLUEPRINTS, PLAYABLE } from './config/blueprints.js';
import { WEAPONS } from './config/weapons.js';
import { MODULES } from './config/modules.js';
import { SectorWorld } from './world/sectorWorld.js';
import { CombatManager } from './combat/combat.js';
import { WaveDirector } from './combat/waveDirector.js';
import { Ship } from './ship/ship.js';
import { SYS_NAME } from './ship/powerSystem.js';
import { FACING_NAME } from './ship/shields.js';
import { MODULE_KEYS } from './ship/modules.js';
import { AIController } from './ai/aiController.js';
import { HUD } from './ui/hud.js';

/* ---------------- renderer / scene ---------------- */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const RES_STEPS = [0.75, 1, 1.25, 1.5, 2];
let resScale = isTouch ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(resScale);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(GAME.camera.fov, innerWidth / innerHeight, 1, 200000);
initAssets(renderer);

/* ---------------- systems ---------------- */
const params = new URLSearchParams(location.search);
const world = new SectorWorld(scene, renderer);
const fx = new ParticlePool(4000); scene.add(fx.points);
const combat = new CombatManager(scene, fx);
const input = new InputManager(canvas);
const rig = new CameraRig(camera);
const hud = new HUD();
const btn = (id) => document.getElementById(id);

const G = {
  player: null, combat, director: null, renderer, input, fx, hud, rig,
  score: 0, kills: 0, frameMs: 16, time: 0, lock: null, lockHold: 0, lead: new THREE.Vector3(), assisted: false, incoming: 0,
  cmd: { thrust: 0, yaw: 0, lift: 0, fire: false, broadside: false, launch: false, aimPoint: rig.aimPoint, aimDir: rig.aimDir, target: null },
};
const IDLE = { thrust: 0, yaw: 0, lift: 0, fire: false, broadside: false, launch: false, aimPoint: rig.aimPoint, aimDir: rig.aimDir, target: null };

/* ---------------- player ship (swappable class) ---------------- */
let lastNag = 0;
const nag = (msg) => { if (G.time - lastNag > 1.5) { lastNag = G.time; hud.toast(msg, 1.2); } };

function createPlayer(bpId) {
  if (G.player) {
    const old = G.player; old.dispose();
    combat.ships.splice(combat.ships.indexOf(old), 1);
  }
  const p = new Ship({ blueprint: bpId, faction: 'aegis', team: 0, name: 'AEGIS-01', scene, combat, isPlayer: true });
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
  return p;
}

/* ---------------- enemies & waves ---------------- */
let enemySerial = 0;
function spawnEnemy(id, pos, yaw) {
  const s = combat.addShip(new Ship({ blueprint: id, faction: 'talon', team: 1, name: `TALON-${String(++enemySerial).padStart(2, '0')}`, scene, combat }));
  s.reset(pos, yaw);
  s.physics.vel.copy(s.physics.fwd).multiplyScalar(s.bp.flight.maxSpeed * 2.5); // drop out of jump fast, then brake
  s.ai = new AIController(s, combat);
  fx.burst(pos, 40, 160, 0.8, 20, 70, 1, 0.6, 0.3, null, 1.5);
  fx.burst(pos, 20, 40, 1.2, 40, 120, 0.9, 0.5, 1, null, 1);
  return s;
}

let selected = PLAYABLE.includes(params.get('ship')) ? params.get('ship') : 'dreadnought';
createPlayer(selected);
G.director = new WaveDirector({ combat, player: G.player, spawn: spawnEnemy, hud });

/* ---------------- buttons ---------------- */
input.bindHold(btn('btnFire'), 'fire');
input.bindHold(btn('btnBrd'), 'broadside');
input.bindHold(btn('btnTorp'), 'launch');
input.bindHold(btn('btnUp'), 'up');
input.bindHold(btn('btnDn'), 'down');
input.bindTap(btn('btnZoom'), 'zoom');
input.bindTap(btn('btnLock'), 'lock');
input.bindTap(btn('dbgBtn'), 'debug');
input.bindTap(btn('alignBtn'), 'align');
input.bindTap(btn('resBtn'), 'res');
input.bindTap(btn('helpBtn'), 'help');
document.querySelectorAll('.pbtn').forEach((b) => input.bindTap(b, 'route:' + b.dataset.sys));
document.querySelectorAll('.mbtn').forEach((b) => input.bindTap(b, 'module:' + b.dataset.slot));
if (isTouch) document.body.classList.add('touch');

/* ---------------- combat feedback ---------------- */
combat.on((type, e) => {
  const player = G.player;
  if (type === 'hit') {
    if (e.ship === player) {
      hud.damageFlash(e.res.facing, e.res.hullDmg > 0);
      rig.shake = Math.max(rig.shake, e.res.hullDmg > 0 ? 2.5 : 0.8);
      if (e.res.broke) hud.toast(`${FACING_NAME[e.res.facing]} SHIELDS DOWN`, 1.2);
    } else if (e.owner === player) hud.hitMarker(false);
  }
  if (type === 'kill') {
    if (e.ship === player) { onPlayerDeath(); return; }
    if (e.ship.team !== player.team) {
      G.kills++; G.score += e.ship.bp.bounty;
      hud.hitMarker(true);
      hud.toast(`${e.ship.bp.short} DESTROYED  +${e.ship.bp.bounty}`, 1.6);
    }
    if (G.lock === e.ship) G.lock = null;
  }
  if (type === 'removed') rig.shake = Math.max(rig.shake, Math.min(6, 2000 / Math.max(200, e.ship.pos.distanceTo(player.pos))));
});

/* ---------------- class picker ---------------- */
const STAT_KEYS = [['hull', 'HULL'], ['shields', 'SHLD'], ['speed', 'SPD'], ['firepower', 'FIRE'], ['range', 'RNG']];
function buildClassPicker() {
  const grid = btn('classGrid');
  grid.innerHTML = PLAYABLE.map((id) => {
    const b = BLUEPRINTS[id];
    const stats = STAT_KEYS.map(([k, l]) => `<div class="stat"><span>${l}</span><div class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= b.card[k] ? 'on' : ''}"></i>`).join('')}</div></div>`).join('');
    return `<button class="ccard" data-id="${id}"><b>${b.className.toUpperCase()}</b>${stats}</button>`;
  }).join('');
  grid.querySelectorAll('.ccard').forEach((c) => c.addEventListener('click', () => selectClass(c.dataset.id)));
  selectClass(selected);
}
function selectClass(id) {
  selected = id;
  const b = BLUEPRINTS[id], w = b.weapons;
  btn('classGrid').querySelectorAll('.ccard').forEach((c) => c.classList.toggle('sel', c.dataset.id === id));
  const arms = [w.primary && WEAPONS[w.primary].name, w.broadside && WEAPONS[w.broadside].name, w.launcher && WEAPONS[w.launcher].name, w.pointDefense && 'Point Defense']
    .filter(Boolean).join(' · ');
  const mods = b.modules.map((m, i) => `<div><span>${MODULE_KEYS[i]} ${MODULES[m].name}</span>: ${MODULES[m].desc}</div>`).join('');
  btn('classInfo').innerHTML = `<b>${b.className}</b>: ${b.role}. ${b.desc}<br><b>Armament:</b> ${arms}<div class="mods">${mods}</div>`;
}

/* ---------------- game state ---------------- */
let state = 'menu';
const overlay = btn('overlay'), gameover = btn('gameover');
function onPlayerDeath() {
  hud.banner('AEGIS-01 LOST', 'REACTOR BREACH', 3);
  setTimeout(() => {
    state = 'dead';
    btn('goStats').innerHTML = `${G.player.bp.className} · reached wave <b>${G.director.wave}</b> · <b>${G.kills}</b> kills · score <b>${G.score}</b>`;
    gameover.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
  }, 2600);
}
function startRun(bpId) {
  for (const s of combat.ships) if (s !== G.player) { s.removed = true; s.alive = false; }
  combat.sweep(); combat.clearProjectiles(); fx.clear();
  if (bpId !== G.player.bp.id) createPlayer(bpId);
  else { G.player.reset(new THREE.Vector3(0, 0, 0), 0); rig.snapTo(G.player.pos); }
  G.director.reset(); G.score = 0; G.kills = 0; G.lock = null;
  gameover.style.display = 'none'; overlay.style.display = 'none'; state = 'play';
  hud.toast(`${G.player.name} · ${G.player.bp.className.toUpperCase()} READY`, 2);
  canvas.focus();
}
btn('engage').addEventListener('click', () => {
  if (state === 'menu' || state === 'dead' || selected !== G.player.bp.id) startRun(selected);
  else { overlay.style.display = 'none'; canvas.focus(); } // resumed from the help screen
});
btn('relaunch').addEventListener('click', () => startRun(G.player.bp.id));
btn('changeShip').addEventListener('click', () => { gameover.style.display = 'none'; overlay.style.display = 'flex'; selectClass(G.player.bp.id); });

function useModule(i) {
  const p = G.player; if (!p.alive || state !== 'play') return;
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
    if (e.startsWith('route:')) { if (player.alive) player.power.route(e.slice(6)); }
    else if (e.startsWith('module:')) useModule(+e.slice(7));
    else if (e === 'zoom') { rig.zoom = !rig.zoom; document.body.classList.toggle('zoom', rig.zoom); btn('btnZoom').classList.toggle('on', rig.zoom); }
    else if (e === 'debug') { document.body.classList.toggle('dbg'); btn('dbgBtn').classList.toggle('on'); }
    else if (e === 'align') {
      player.physics.align = !player.physics.align; const b = btn('alignBtn');
      b.textContent = player.physics.align ? 'PITCH:AIM' : 'PITCH:LVL'; b.classList.toggle('on', player.physics.align);
      hud.toast(player.physics.align ? 'PITCH FOLLOWS AIM' : 'AUTO-LEVEL', 1);
    }
    else if (e === 'lock') cycleLock();
    else if (e === 'res') {
      const i = RES_STEPS.findIndex((r) => r >= resScale - 0.01); resScale = RES_STEPS[(i + 1) % RES_STEPS.length];
      renderer.setPixelRatio(resScale); world.setPixelRatio(resScale); resize(); hud.toast(`RENDER SCALE ${resScale}×`, 1);
    }
    else if (e === 'help') { overlay.style.display = 'flex'; selectClass(player.bp.id); }
  }
}

/* ---------------- targeting ---------------- */
const _d = new THREE.Vector3();
function cycleLock() {
  const player = G.player;
  const list = combat.ships.filter((s) => s.alive && s.team !== player.team)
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
      if (!s.alive || s.team === player.team) continue;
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
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
if (window.visualViewport) visualViewport.addEventListener('resize', resize);

const clock = new THREE.Clock();
const station = { pos: world.station.position, name: 'SHIPYARD', cls: 'sta', offscreen: false };
const markerList = [];

function step(dt) {
  G.time += dt;
  const player = G.player;
  const raw = input.poll();
  handleEvents();
  const playing = state === 'play' && player.alive;
  const cmd = G.cmd;
  Object.assign(cmd, raw); cmd.target = G.lock;
  player.update(dt, playing ? cmd : IDLE);
  rig.update(dt, input.consumeLook(), player);
  updateLock(dt);
  rig.computeAim(player.team, combat.ships, G.lock, G.lock ? G.lead : null);
  G.assisted = rig.assisted;
  if (state !== 'menu') {
    for (const s of combat.ships) if (s.ai && s.alive) s.update(dt, s.ai.update(dt));
    combat.update(dt);
    combat.sweep();
    G.director.update(dt);
  }
  G.incoming = combat.incomingMissiles(player, 2500);
}

function frame() {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  const dt = Math.min(clock.getDelta(), 0.05);
  step(dt);
  cloakMaterial().uniforms.uTime.value = G.time;
  world.update(dt, camera, G.player.vel);
  fx.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  fx.update(dt);
  markerList.length = 0; markerList.push(station);
  for (const s of combat.ships) if (s.alive && s.team !== G.player.team) markerList.push({ pos: s.pos, name: s.bp.short, cls: 'tgt', offscreen: true, lock: s === G.lock, ship: s });
  hud.updateMarkers(camera, markerList);
  hud.updateLead(camera, G.lead, !!G.lock && G.player.alive);
  hud.update(dt, G);
  renderer.render(scene, camera);
  G.frameMs = performance.now() - t0;
}

buildClassPicker();
window.__aegisBooted = true;
window.__aegis = G;
G.useModule = useModule; G.startRun = startRun;
/** Test hook: advance the simulation without rendering. */
window.__aegisSim = (seconds, dt = 1 / 30) => { for (let t = 0; t < seconds; t += dt) { step(dt); fx.update(dt); } };
const engage = btn('engage');
engage.disabled = false; engage.textContent = 'ENGAGE';
frame();
