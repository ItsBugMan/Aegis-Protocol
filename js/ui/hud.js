import * as THREE from 'three';
import { lerp } from '../core/utils.js';
import { GAME } from '../config/game.js';
import { SYS, SYS_NAME } from '../ship/powerSystem.js';
import { FACINGS } from '../ship/shields.js';
import { EFFECTS } from '../config/modules.js';
import { MODULE_KEYS } from '../ship/modules.js';

/** Distance in metres → '840 m' / '12.4 km' / '3.20 AU'. */
export function fmtDist(m) {
  if (m < 2000) return `${Math.round(m)} m`;
  const km = m / 1000;
  if (km < 1e6) return `${km < 100 ? km.toFixed(1) : Math.round(km).toLocaleString()} km`;
  return `${(km / 1.496e8).toFixed(km < 1.5e8 ? 3 : 2)} AU`;
}
/** Speed in m/s → '230 m/s' / '41.2 km/s' / '312 c'. */
export function fmtSpeed(ms) {
  if (ms < 1e4) return `${Math.round(ms).toLocaleString()} m/s`;
  if (ms < 1e7) return `${(ms / 1000).toFixed(ms < 1e5 ? 1 : 0)} km/s`;
  const c = ms / 2.998e8; return `${c < 10 ? c.toFixed(2) : Math.round(c).toLocaleString()} c`;
}

const _v = new THREE.Vector3();
const FACING_ANGLE = { fore: 0, stbd: Math.PI / 2, aft: Math.PI, port: Math.PI * 1.5 };
const EDGE = { fore: 'T', aft: 'B', port: 'L', stbd: 'R' };
const $ = (id) => document.getElementById(id);

function arcPath(r, a0, a1) {
  const p = (a) => [Math.sin(a) * r, -Math.cos(a) * r];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** Top-down shield quadrant display (fore at top). */
function makeShieldDiag(container, size) {
  const R = 30, span = 0.62, L = R * span * 2;
  let svg = `<svg viewBox="-40 -40 80 80" width="${size}" height="${size}">`;
  for (const f of FACINGS) {
    const a = FACING_ANGLE[f], d = arcPath(R, a - span, a + span);
    svg += `<path d="${d}" class="sbg"/><path d="${d}" class="sfg" data-f="${f}"/>`;
  }
  svg += '<path class="sship" d="M0 -18 L6 -6 L6 13 L3 18 L-3 18 L-6 13 L-6 -6 Z"/></svg>';
  container.innerHTML = svg;
  const fg = {}; const flashT = {};
  container.querySelectorAll('.sfg').forEach((p) => { fg[p.dataset.f] = p; p.style.strokeDasharray = `${L} ${L}`; flashT[p.dataset.f] = 0; });
  const ship = container.querySelector('.sship');
  return {
    set(shields, hullFrac, dt) {
      for (const f of FACINGS) {
        const fr = shields.frac(f), p = fg[f];
        p.style.strokeDashoffset = (L * (1 - fr)).toFixed(1);
        p.style.stroke = fr > 0.5 ? '#5fd2ff' : fr > 0.2 ? '#ffcf4a' : '#ff4a5a';
        flashT[f] = Math.max(0, flashT[f] - dt);
        p.style.strokeWidth = flashT[f] > 0 ? 9 : 5;
      }
      ship.style.fill = hullFrac > 0.6 ? 'rgba(143,233,255,.35)' : hullFrac > 0.3 ? 'rgba(255,207,74,.5)' : 'rgba(255,74,90,.6)';
    },
    flash(f) { flashT[f] = 0.15; },
  };
}

/** All DOM HUD: power, ship status, target lock, markers, banners, damage feedback, debug. */
export class HUD {
  constructor() {
    this.el = {
      spd: $('spd'), thr: $('thr'), heatTxt: $('heatTxt'), heatBar: $('heatBar'), heatI: $('heatBar').firstElementChild,
      brdTxt: $('brdTxt'), brdI: $('brdBar').firstElementChild, torpTxt: $('torpTxt'), torpI: $('torpBar').firstElementChild,
      oc: $('ocLine'), wave: $('waveTxt'), score: $('scoreTxt'), debug: $('debug'), guns: $('guns'),
      toast: $('toast'), hitmark: $('hitmark'), markers: $('markers'), banner: $('banner'), bTitle: $('bannerTitle'), bSub: $('bannerSub'),
      hullTxt: $('hullTxt'), hullI: $('hullBar').firstElementChild,
      tgt: $('tgtPanel'), tName: $('tgtName'), tDist: $('tgtDist'), tHullI: $('tgtHull').firstElementChild,
      lead: $('lead'), msl: $('mslWarn'), reticle: $('reticle'),
    };
    this.pw = {};
    for (const s of SYS) { const r = $('pw-' + s); this.pw[s] = { row: r, i: r.querySelector('i'), val: r.querySelector('.val') }; }
    this.pbtn = {}; document.querySelectorAll('.pbtn').forEach((b) => (this.pbtn[b.dataset.sys] = b));
    this.edges = {}; for (const k of ['T', 'B', 'L', 'R']) this.edges[k] = { el: $('dmg' + k), a: 0 };
    this.playerDiag = makeShieldDiag($('shieldDiag'), 84);
    this.targetDiag = makeShieldDiag($('tgtDiag'), 46);
    this.timer = 0; this.dbgTimer = 0; this.toastT = 0; this.bannerT = 0; this.fps = 60; this.frameMs = 16;
    this.markerEls = [];
    this.el.title = $('shipTitle'); this.el.fxLine = $('fxLine');
    this.el.rowBrd = $('rowBrd'); this.el.rowTorp = $('rowTorp'); this.el.torpLbl = $('torpLbl');
    this.el.fireRing = document.querySelector('#btnFire .ring'); this.el.brdRing = document.querySelector('#btnBrd .ring'); this.el.torpRing = document.querySelector('#btnTorp .ring');
    this.el.mis = $('misTxt'); this.el.wing = $('wingTxt'); this.el.cruise = $('cruiseInd'); this.el.nav = $('navTxt'); this.el.act = $('btnAct'); this.el.actLbl = $('actLbl');
    this.mods = [...document.querySelectorAll('.mbtn')].map((b) => ({ b, n: b.querySelector('.n'), cd: b.querySelector('.cdv') }));
  }
  /** Configure class-specific HUD parts for a (new) player ship. */
  setPlayer(player) {
    this.el.title.textContent = `${player.name} · ${player.bp.className.toUpperCase()}`;
    const w = player.weapons;
    this.el.rowBrd.style.display = w.broadside ? '' : 'none';
    this.el.rowTorp.style.display = w.launcher ? '' : 'none';
    if (w.launcher) this.el.torpLbl.textContent = w.launcher.name.toUpperCase();
    document.getElementById('btnBrd').classList.toggle('na', !w.broadside);
    document.getElementById('btnTorp').classList.toggle('na', !w.launcher);
    this.mods.forEach((m, i) => {
      const slot = player.modules.slots[i];
      m.b.style.visibility = slot ? 'visible' : 'hidden';
      if (slot) { m.n.textContent = slot.def.short; m.b.title = `${MODULE_KEYS[i]} · ${slot.def.name}: ${slot.def.desc}`; }
    });
  }
  ring(el, frac, hot = false) {
    const v = Math.round(Math.max(0, Math.min(1, frac)) * 100);
    if (el._v !== v) { el._v = v; el.style.setProperty('--p', v + '%'); }
    if (el._hot !== hot) { el._hot = hot; el.classList.toggle('hot', hot); }
  }
  updateModules(player) {
    player.modules.slots.forEach((slot, i) => {
      const m = this.mods[i]; if (!m) return;
      const frac = slot.on ? 0 : slot.cd / slot.def.cd;
      m.cd.style.setProperty('--p', (frac * 100).toFixed(1) + '%');
      m.b.classList.toggle('active', player.modules.isActive(slot));
      m.b.classList.toggle('cooling', frac > 0);
    });
  }
  toast(msg, t = 1.8) { this.el.toast.textContent = msg; this.el.toast.classList.add('on'); this.toastT = t; }
  banner(title, sub, t = 3) {
    this.el.bTitle.textContent = title; this.el.bSub.textContent = sub;
    this.el.banner.classList.add('on'); this.bannerT = t;
  }
  hitMarker(kill = false) {
    const h = this.el.hitmark; h.classList.toggle('kill', kill); h.classList.add('on');
    clearTimeout(this._hm); this._hm = setTimeout(() => h.classList.remove('on'), kill ? 300 : 90);
  }
  damageFlash(facing, hull) {
    const e = this.edges[EDGE[facing]]; e.a = Math.min(1, e.a + (hull ? 0.8 : 0.45));
    e.el.classList.toggle('hull', hull);
    this.playerDiag.flash(facing);
  }
  marker(i) {
    if (!this.markerEls[i]) {
      const d = document.createElement('div');
      d.innerHTML = '<div class="box"></div><div class="arr"></div><div class="txt"></div><div class="hp"><i></i></div>';
      this.el.markers.appendChild(d);
      this.markerEls[i] = { d, txt: d.querySelector('.txt'), hp: d.querySelector('.hp i'), arr: d.querySelector('.arr'), cls: '', shown: false };
    }
    return this.markerEls[i];
  }
  updateMarkers(cam, items) {
    const W = innerWidth, H = innerHeight, mpu = GAME.metersPerUnit;
    let i = 0;
    for (; i < items.length; i++) {
      const it = items[i], m = this.marker(i);
      _v.copy(it.pos).project(cam);
      let x = _v.x, y = _v.y; const behind = _v.z > 1;
      if (behind) { x = -x; y = -y; }
      const on = !behind && Math.abs(x) < 0.96 && Math.abs(y) < 0.94;
      if (!on && !it.offscreen) { if (m.shown) { m.d.style.display = 'none'; m.shown = false; } continue; }
      let sx, sy;
      if (on) { sx = (x + 1) / 2 * W; sy = (1 - y) / 2 * H; }
      else {
        const a = Math.atan2(y * H, x * W), ex = W * 0.5 - 34, ey = H * 0.5 - 34;
        const k = Math.min(ex / Math.max(Math.abs(Math.cos(a)), 1e-4), ey / Math.max(Math.abs(Math.sin(a)), 1e-4));
        sx = W / 2 + Math.cos(a) * k; sy = H / 2 - Math.sin(a) * k;
        m.arr.style.transform = `rotate(${(-a).toFixed(3)}rad)`;
      }
      const cls = `marker ${it.cls}${on ? '' : ' off'}${it.lock ? ' lock' : ''}${it.nav ? ' nav' : ''}${it.ship && it.ship.elite ? ' elite' : ''}${it.ship && it.ship.mods.marked ? ' marked' : ''}${it.ship && it.ship.mods.disrupted ? ' jammed' : ''}`;
      if (cls !== m.cls) { m.d.className = cls; m.cls = cls; }
      if (!m.shown) { m.d.style.display = 'block'; m.shown = true; }
      m.d.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
      if (this.timer <= 0 || m.name !== it.name) {
        m.name = it.name;
        m.txt.textContent = on ? `${it.name} ${fmtDist(cam.position.distanceTo(it.pos) * mpu)}` : '';
        if (it.ship) m.hp.style.transform = `scaleX(${it.ship.hullFrac.toFixed(3)})`;
      }
    }
    for (; i < this.markerEls.length; i++) { const m = this.markerEls[i]; if (m.shown) { m.d.style.display = 'none'; m.shown = false; } }
  }
  updateLead(cam, lead, show) {
    let vis = false;
    if (show && lead) {
      _v.copy(lead).project(cam);
      if (_v.z < 1 && Math.abs(_v.x) < 1 && Math.abs(_v.y) < 1) {
        vis = true;
        this.el.lead.style.transform = `translate(${((_v.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - _v.y) / 2 * innerHeight).toFixed(1)}px) rotate(45deg)`;
      }
    }
    this.el.lead.style.display = vis ? 'block' : 'none';
  }
  update(dt, G) {
    const { player, director } = G, power = player.power, weapons = player.weapons;
    this.fps = lerp(this.fps, 1 / Math.max(dt, 1e-4), 0.05); this.frameMs = lerp(this.frameMs, G.frameMs, 0.1);
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.el.toast.classList.remove('on'); }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.el.banner.classList.remove('on'); }
    for (const k in this.edges) { const e = this.edges[k]; if (e.a > 0) { e.a = Math.max(0, e.a - dt * 1.8); e.el.style.opacity = e.a.toFixed(2); } }
    this.el.reticle.classList.toggle('assist', G.assisted);
    // bars every frame
    for (const s of SYS) this.pw[s].i.style.transform = `scaleX(${(power.level[s] / 100).toFixed(3)})`;
    this.el.heatI.style.transform = `scaleX(${(weapons.heat / 100).toFixed(3)})`;
    // cooldown rings on the touch weapon buttons
    this.ring(this.el.fireRing, weapons.heat / 100, weapons.overheated);
    if (weapons.broadside) this.ring(this.el.brdRing, weapons.brdReload / weapons.broadside.reload);
    if (weapons.launcher) this.ring(this.el.torpRing, weapons.launchReload / weapons.launcher.reload);
    if (weapons.broadside) this.el.brdI.style.transform = `scaleX(${(1 - weapons.brdReload / weapons.broadside.reload).toFixed(3)})`;
    if (weapons.launcher) this.el.torpI.style.transform = `scaleX(${(1 - weapons.launchReload / weapons.launcher.reload).toFixed(3)})`;
    this.el.hullI.style.transform = `scaleX(${player.hullFrac.toFixed(3)})`;
    this.playerDiag.set(player.shields, player.hullFrac, dt);
    const lock = G.lock;
    this.updateModules(player);
    // context action (dock / salvage)
    const act = this.el.act;
    if (G.action) {
      act.style.display = 'flex';
      if (this.actLbl !== G.action.label) { this.actLbl = G.action.label; this.el.actLbl.textContent = G.action.label; }
      act.style.setProperty('--p', ((G.action.progress || 0) * 100).toFixed(0) + '%');
    } else if (act.style.display !== 'none') { act.style.display = 'none'; this.actLbl = null; }
    this.el.tgt.style.display = lock ? 'block' : 'none';
    if (lock) { this.targetDiag.set(lock.shields, lock.hullFrac, dt); this.el.tHullI.style.transform = `scaleX(${lock.hullFrac.toFixed(3)})`; }

    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1 / 15;
    for (const s of SYS) {
      this.pw[s].val.textContent = Math.round(power.level[s]);
      this.pw[s].row.classList.toggle('oc', power.oc === s);
      const b = this.pbtn[s];
      b.classList.toggle('focus', power.focus === s);
      b.classList.toggle('oc', power.oc === s);
      b.classList.toggle('ready', power.focus === s && power.ocReady && !power.pendingOC);
      b.querySelector('.cd').style.width = power.cd > 0 ? (power.cd / GAME.power.ocCooldown * 100).toFixed(0) + '%' : '0';
    }
    const oc = this.el.oc;
    if (power.oc) { oc.textContent = `${SYS_NAME[power.oc]} OVERCHARGE ${power.ocT.toFixed(1)}s`; oc.classList.add('on'); }
    else if (power.pendingOC) { oc.textContent = `CHARGING ${SYS_NAME[power.pendingOC]}… ${Math.round(power.level[power.pendingOC])}%`; oc.classList.add('on'); }
    else if (power.cd > 0) { oc.textContent = `OVERCHARGE COOLDOWN ${power.cd.toFixed(0)}s`; oc.classList.remove('on'); }
    else { oc.textContent = power.focus ? `ROUTE ${power.focus.toUpperCase()} AGAIN → OVERCHARGE` : 'ROUTE TWICE → OVERCHARGE'; oc.classList.remove('on'); }
    const mpu = GAME.metersPerUnit, ph = player.physics;
    this.el.spd.textContent = `${fmtSpeed(ph.speed * mpu)}${ph.burning ? ' BURN' : ''}`;
    this.el.thr.textContent = `${Math.round(ph.throttle * 100)}% · ${Math.round((G.agl ?? ph.pos.y) * mpu)} m${G.agl !== null && G.agl !== undefined ? " AGL" : ""}`;
    this.el.heatTxt.textContent = weapons.overheated ? 'OVERHEAT' : power.oc === 'wep' ? 'RAILGUN' : `${Math.round(weapons.heat)}%`;
    this.el.heatBar.classList.toggle('hot', weapons.overheated);
    this.el.brdTxt.textContent = weapons.brdReload > 0 ? `${weapons.brdReload.toFixed(1)}s` : 'READY';
    this.el.torpTxt.textContent = weapons.launchReload > 0 ? `${weapons.launchReload.toFixed(1)}s` : lock ? 'READY' : 'NO LOCK';
    const labels = []; for (const id of player.effects.keys()) labels.push(EFFECTS[id].label);
    this.el.fxLine.textContent = labels.join(' · ');
    this.el.hullTxt.textContent = `${Math.round(player.hullFrac * 100)}%`;
    this.el.wave.textContent = G.modeText;
    this.el.mis.textContent = G.missionText || ''; this.el.wing.textContent = G.wingText || '';
    this.el.score.textContent = G.mode === 'open' ? `${G.credits.toLocaleString()} CR` : `${G.score} · ${G.kills} kills`;
    // cruise drive
    const cr = player.cruise, ce = this.el.cruise;
    let ctext = '', ccls = '';
    if (cr.state === 'spool') { ctext = `CRUISE SPOOLING ${cr.t.toFixed(1)}s`; ccls = 'spool'; }
    else if (cr.state === 'on') { ctext = `CRUISE ${fmtSpeed(ph.speed * mpu)}${G.autopilot ? ' · AUTOPILOT' : ''}`; ccls = 'on'; }
    else if (cr.state === 'cooldown') { ctext = `CRUISE COOLING ${cr.t.toFixed(0)}s`; ccls = 'cool'; }
    ce.textContent = ctext; ce.className = ccls;
    // nav
    if (G.nav) {
      const d = player.pos.distanceTo(G.nav.pos), sp = Math.max(ph.speed, 1);
      const eta = G.navEta ?? d / sp, etaTxt = !isFinite(eta) || eta > 35999 ? '—' : eta >= 3600 ? `${Math.floor(eta / 3600)}h${String(Math.floor((eta % 3600) / 60)).padStart(2, '0')}m` : eta >= 60 ? `${Math.floor(eta / 60)}m${String(Math.round(eta % 60)).padStart(2, '0')}s` : `${Math.round(eta)}s`;
      this.el.nav.textContent = `▸ ${G.nav.name} · ${fmtDist(d * mpu)} · ETA ${G.navEta != null && etaTxt !== '—' ? '~' : ''}${etaTxt}`;
    } else this.el.nav.textContent = G.mode === 'open' ? '▸ NO COURSE · OPEN MAP TO SET ONE' : '';
    this.el.guns.textContent = power.oc === 'wep' ? 'RAILGUN ONLINE' : `GUNS ${weapons.bearingCount}/${player.model.primary.length}${G.assisted ? ' · LEAD' : ''}`;
    this.el.msl.style.display = G.incoming > 0 ? 'block' : 'none';
    if (G.incoming > 0) this.el.msl.textContent = `⚠ MISSILE WARNING ×${G.incoming}`;
    if (lock) {
      const st = []; if (lock.mods.marked) st.push('MARKED'); if (lock.mods.disrupted) st.push('JAMMED');
      this.el.tName.textContent = `${lock.name} · ${lock.bp.short}${st.length ? ' · ' + st.join(' ') : ''}`;
      this.el.tDist.textContent = `${fmtDist(lock.pos.distanceTo(player.pos) * mpu)} · ${Math.round(lock.hull)} HP`;
    }
    if (document.body.classList.contains('dbg')) {
      this.dbgTimer -= 1 / 15;
      if (this.dbgTimer <= 0) { this.dbgTimer = 0.2; this.el.debug.textContent = this.debugText(G); }
    }
  }
  debugText(G) {
    const { player, renderer, combat, input, cmd } = G, ph = player.physics, p = ph.pos, v = ph.vel, m = player.power.m, pw = player.power;
    let bolts = 0; for (const t of [0, 1]) bolts += combat.pools[t].light.active + combat.pools[t].heavy.active;
    const sh = player.shields;
    return `FPS ${this.fps.toFixed(0)}  frame ${this.frameMs.toFixed(1)}ms
draws ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1000).toFixed(1)}k
px ratio ${renderer.getPixelRatio().toFixed(2)}  ${innerWidth}x${innerHeight}
pos ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}
vel ${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)}  spd ${ph.speed.toFixed(1)}
yaw ${(ph.yaw * 57.3 % 360).toFixed(1)}°  pitch ${(ph.pitch * 57.3).toFixed(1)}°  roll ${(ph.roll * 57.3).toFixed(1)}°
throttle ${ph.throttle.toFixed(2)}  lift ${ph.lift.toFixed(2)}
PWR W${pw.level.wep.toFixed(0)} S${pw.level.shd.toFixed(0)} E${pw.level.eng.toFixed(0)}  OC ${pw.oc || '-'}
mult W×${m.wep.toFixed(2)} S×${m.shd.toFixed(2)} E×${m.eng.toFixed(2)} mitig ${(m.mitigation * 100).toFixed(0)}%
shields F${sh.val.fore.toFixed(0)} S${sh.val.stbd.toFixed(0)} A${sh.val.aft.toFixed(0)} P${sh.val.port.toFixed(0)}
hull ${player.hull.toFixed(0)}/${player.hullMax}
in thr ${cmd.thrust.toFixed(2)} yaw ${cmd.yaw.toFixed(2)} lift ${cmd.lift}
fire ${cmd.fire ? 1 : 0} brd ${cmd.broadside ? 1 : 0} torp ${cmd.launch ? 1 : 0} touches ${input.activeTouches}
ships ${combat.ships.length}  bolts ${bolts}  missiles ${combat.missiles.mesh.count}  fx ${G.fx.n}`;
  }
}
