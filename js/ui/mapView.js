import { fmtDist } from './hud.js';
import * as THREE from 'three';
import { SYSTEMS, SYS, SECTORS, LY_PER_PC, route } from '../galaxy/galaxy.js';
import { POWERS, POWER_IDS, isPirate, RANKS } from '../config/powers.js';
import { STATUS_TEXT } from '../galaxy/politics.js';
import { GAME } from '../config/game.js';

const COLORS = { station: '#9fffc8', gate: '#8fe9ff', planet: '#e8c79a', field: 'rgba(200,190,170,.5)', enc: '#ffcf4a', player: '#ffffff', hostile: '#ff6a6a', ally: '#5dffa8' };
const STATUS_ICON = { war: '⚔', ceasefire: '⏸', peace: '·', treaty: '🤝', alliance: '★' };
const STANCE_TXT = { member: 'MEMBER', ally: 'ALLIED', friendly: 'FRIENDLY', neutral: 'NEUTRAL', hostile: 'HOSTILE' };
const isCatalogName = (n) => /^(Gliese|GJ|HD|HIP|LHS|LP|Wo|G |Ross|Wolf|Luyten|Lacaille|Kruger|Struve|Groombridge|LTT|NLTT|HYG|VHS|2MASS)/.test(n);
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/**
 * Full-screen map with three tabs:
 *   SECTOR  top-down view of the current system (tap a station / gate / signal to set course)
 *   GALAXY  real star chart (pan, pinch/wheel zoom) coloured by owner; plot multi-jump routes
 *   POWERS  factions, your standing, diplomacy and the galactic news feed
 */
export class MapView {
  constructor({ onSelect, onRoute, politics }) {
    this.el = document.getElementById('mapOverlay');
    this.canvas = document.getElementById('mapCanvas');
    this.g = this.canvas.getContext('2d');
    this.info = document.getElementById('mapInfo');
    this.side = document.getElementById('mapSide');
    this.powers = document.getElementById('powersView');
    this.onSelect = onSelect; this.onRoute = onRoute; this.P = politics;
    this.open = false; this.hits = []; this.tab = 'sector';
    this.view = { cx: 0, cy: 0, zoom: 26 }; this.sel = null; this.ptrs = new Map(); this.moved = 0;
    document.getElementById('mapClose').addEventListener('click', () => this.hide());
    document.querySelectorAll('#mapTabs button').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab)));
    this.side.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'route') { this.onRoute(this.sel); this.draw(); }
      if (b.dataset.a === 'clear') { this.onRoute(null); this.draw(); }
      if (b.dataset.a === 'center') { const s = SYS[this.sel]; this.view.cx = s.x; this.view.cy = s.y; this.draw(); }
    });
    this.powers.addEventListener('click', (e) => { const r = e.target.closest('[data-power]'); if (r) { this.selPower = r.dataset.power; this.draw(); } });
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.moved = 0; this.pinch = this.pinchDist(); });
    c.addEventListener('pointermove', (e) => {
      const p = this.ptrs.get(e.pointerId); if (!p || this.tab !== 'galaxy') return;
      if (this.ptrs.size >= 2) { p.x = e.clientX; p.y = e.clientY; const d = this.pinchDist(); if (this.pinch) this.zoomBy(d / this.pinch); this.pinch = d; this.moved += 10; }
      else { const dx = e.clientX - p.x, dy = e.clientY - p.y; this.moved += Math.abs(dx) + Math.abs(dy); this.view.cx -= dx / this.view.zoom; this.view.cy += dy / this.view.zoom; p.x = e.clientX; p.y = e.clientY; }
      this.draw();
    });
    const up = (e) => { if (this.ptrs.delete(e.pointerId) && this.moved < 8) this.tap(e); this.pinch = this.pinchDist(); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', (e) => this.ptrs.delete(e.pointerId));
    c.addEventListener('wheel', (e) => { e.preventDefault(); if (this.tab === 'galaxy') { this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); this.draw(); } }, { passive: false });
  }
  pinchDist() { if (this.ptrs.size < 2) return 0; const [a, b] = [...this.ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }
  zoomBy(k) { this.view.zoom = Math.max(4, Math.min(260, this.view.zoom * k)); }
  setTab(t) {
    this.tab = t;
    document.querySelectorAll('#mapTabs button').forEach((b) => b.classList.toggle('sel', b.dataset.tab === t));
    this.canvas.style.display = t === 'powers' ? 'none' : 'block';
    this.side.style.display = t === 'galaxy' ? 'block' : 'none';
    this.powers.style.display = t === 'powers' ? 'block' : 'none';
    if (t === 'galaxy' && this.stateFn) { const cur = SYS[this.stateFn().world.def.id]; if (!this.centered) { this.view.cx = cur.x; this.view.cy = cur.y; this.centered = true; } if (!this.sel) this.sel = cur.id; }
    this.draw();
  }
  show(stateFn, tab) { this.stateFn = stateFn; this.open = true; this.el.style.display = 'flex'; this.centered = false; this.setTab(tab || this.tab); }
  hide() { this.open = false; this.el.style.display = 'none'; }
  toggle(stateFn) { if (this.open) this.hide(); else this.show(stateFn); }
  tap(e) {
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 26;
    for (const h of this.hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
    if (!best) return;
    if (this.tab === 'galaxy') this.sel = best.target;
    else this.onSelect(best.target);
    this.draw();
  }
  draw() {
    if (!this.open) return;
    const st = this.stateFn();
    if (this.tab === 'powers') return this.drawPowers(st);
    const c = this.canvas, dpr = Math.min(devicePixelRatio, 2), W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = this.g; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    this.hits = [];
    g.font = '10px ui-monospace,monospace'; g.textBaseline = 'middle';
    if (this.tab === 'galaxy') this.drawGalaxy(g, W, H, st); else this.drawSector(g, W, H, st);
  }

  /* ---------------- SECTOR ---------------- */
  drawSector(g, W, H, { world, player, encounters, ships, nav, combat }) {
    const S = Math.min(W, H) - 8, ox = (W - S) / 2, oy = (H - S) / 2;
    // true-scale systems span tens of AU: radial log scale around the star keeps the hub, planets and gates readable
    const star = world.terrain ? new THREE.Vector3() : world.O.clone().negate();
    let rMax = 1e5; for (const p of world.pois) rMax = Math.max(rMax, Math.hypot(p.pos.x - star.x, p.pos.z - star.z));
    const L = (r) => Math.log10(1 + r / 2e5) / Math.log10(1 + rMax * 1.08 / 2e5) * (S / 2);
    const proj = (p) => { const dx = p.x - star.x, dz = p.z - star.z, r = Math.hypot(dx, dz) || 1, q = L(r) / r; return [ox + S / 2 + dx * q, oy + S / 2 + dz * q]; };
    const tx = (p) => proj(p)[0], ty = (p) => proj(p)[1], k = 0;
    if (!world.terrain) { g.fillStyle = '#ffd890'; g.beginPath(); g.arc(ox + S / 2, oy + S / 2, 6, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(143,233,255,.12)'; g.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); g.moveTo(ox + (S * i) / 8, oy); g.lineTo(ox + (S * i) / 8, oy + S); g.stroke();
      g.beginPath(); g.moveTo(ox, oy + (S * i) / 8); g.lineTo(ox + S, oy + (S * i) / 8); g.stroke();
    }
    const label = (txt, x, y, col) => { g.fillStyle = col; g.fillText(txt, x + 9, y); };
    for (const p of world.pois) {
      const x = tx(p.pos), y = ty(p.pos);
      if (p.kind === 'planet') { g.fillStyle = 'rgba(232,199,154,.25)'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); label(p.colony ? `${p.name} ◉ ${p.colony.name}` : p.landable ? `${p.name} ▾` : p.name, x, y, COLORS.planet); }
      else if (p.kind === 'city') { g.fillStyle = COLORS.planet; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); label(`◉ ${p.name}`, x + 8, y, COLORS.planet); }
      else if (p.kind === 'field') { g.setLineDash([3, 3]); g.strokeStyle = COLORS.field; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); g.setLineDash([]); }
      else if (p.kind === 'station') {
        const col = POWERS[p.faction]?.color || COLORS.station;
        g.fillStyle = col; g.fillRect(x - 4, y - 4, 8, 8); label(p.name + (p.dockable ? ' ⚓' : ''), x, y, col);
        this.hits.push({ x, y, target: { type: 'poi', id: p.id } });
      } else if (p.kind === 'gate') {
        const own = this.P.owner(p.to), col = own ? POWERS[own].color : COLORS.gate;
        g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.stroke(); g.lineWidth = 1;
        label(p.name, x, y, col); this.hits.push({ x, y, target: { type: 'poi', id: p.id } });
      }
    }
    for (const e of encounters) {
      if (e.state === 'done' || e.kind === 'ambush') continue;
      const x = tx(e.pos), y = ty(e.pos);
      g.fillStyle = COLORS.enc; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
      label(`${e.icon} ${e.name.toUpperCase()}`, x, y, COLORS.enc);
      this.hits.push({ x, y, target: { type: 'enc', id: e.id } });
    }
    for (const s of ships) {
      if (!s.alive || s === player) continue;
      g.fillStyle = combat.hostile(s, player) ? COLORS.hostile : s.side === 'player' ? COLORS.ally : (POWERS[s.side]?.color || '#9aa4b0');
      g.fillRect(tx(s.pos) - 2, ty(s.pos) - 2, 4, 4);
    }
    if (nav) {
      g.strokeStyle = 'rgba(255,207,74,.7)'; g.setLineDash([6, 4]); g.beginPath();
      g.moveTo(tx(player.pos), ty(player.pos)); g.lineTo(tx(nav.pos), ty(nav.pos)); g.stroke(); g.setLineDash([]);
      g.strokeStyle = '#ffcf4a'; g.beginPath(); g.arc(tx(nav.pos), ty(nav.pos), 10, 0, 7); g.stroke();
    }
    const px = tx(player.pos), py = ty(player.pos);
    g.save(); g.translate(px, py); g.rotate(-player.physics.yaw); g.fillStyle = COLORS.player;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore();
    const owner = this.P.owner(world.def.id);
    const navTxt = nav ? `COURSE: ${nav.name} · ${fmtDist(player.pos.distanceTo(nav.pos) * GAME.metersPerUnit)}` : 'Tap a station, gate or signal to set course.';
    this.info.textContent = `${world.def.name.toUpperCase()} · ${owner ? POWERS[owner].name.toUpperCase() : 'UNCLAIMED'} · ${navTxt}`;
  }

  /* ---------------- GALAXY ---------------- */
  drawGalaxy(g, W, H, { world, routePath }) {
    const P = this.P, v = this.view, cur = world.def.id;
    const sx = (s) => W / 2 + (s.x - v.cx) * v.zoom, sy = (s) => H / 2 - (s.y - v.cy) * v.zoom;
    const inView = (x, y) => x > -40 && y > -40 && x < W + 40 && y < H + 40;
    g.lineWidth = 1;
    for (const s of SYSTEMS) {
      const x1 = sx(s), y1 = sy(s);
      for (const id of s.lanes) {
        if (id < s.id) continue;
        const o = SYS[id], x2 = sx(o), y2 = sy(o);
        if (!inView(x1, y1) && !inView(x2, y2)) continue;
        const a = P.owner(s.id), b = P.owner(id);
        g.strokeStyle = a && a === b ? POWERS[a].color + '55' : 'rgba(150,170,190,.16)';
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    }
    if (routePath && routePath.length > 1) {
      g.strokeStyle = '#ffcf4a'; g.lineWidth = 3; g.beginPath();
      routePath.forEach((id, i) => { const s = SYS[id]; if (i) g.lineTo(sx(s), sy(s)); else g.moveTo(sx(s), sy(s)); });
      g.stroke(); g.lineWidth = 1;
    }
    const t = performance.now() / 1000, capitals = new Set(POWER_IDS.map((f) => POWERS[f].capital));
    for (const s of SYSTEMS) {
      const x = sx(s), y = sy(s); if (!inView(x, y)) continue;
      const f = P.owner(s.id), r = Math.max(1.6, Math.min(5, 2.2 + Math.log10((s.lum || 0.01) + 0.01) * 0.9)) * (v.zoom > 40 ? 1.3 : 1);
      g.fillStyle = f ? POWERS[f].color : '#6b7380';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (capitals.has(s.starId)) { g.strokeStyle = g.fillStyle; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.stroke(); g.lineWidth = 1; }
      if (P.frontAt(s.id)) { g.strokeStyle = `rgba(255,70,70,${0.5 + 0.5 * Math.sin(t * 5)})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 7, 0, 7); g.stroke(); g.lineWidth = 1; }
      if (s.id === cur) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 9, 0, 7); g.stroke(); g.lineWidth = 1; }
      if (s.id === this.sel) { g.strokeStyle = '#ffcf4a'; g.lineWidth = 2; g.strokeRect(x - r - 6, y - r - 6, (r + 6) * 2, (r + 6) * 2); g.lineWidth = 1; }
      const showName = s.id === cur || s.id === this.sel || capitals.has(s.starId) || (v.zoom > 34 && !isCatalogName(s.name)) || v.zoom > 90;
      if (showName) { g.fillStyle = s.id === cur ? '#fff' : f ? POWERS[f].color : '#9aa4b0'; g.fillText(s.name, x + r + 4, y); }
      this.hits.push({ x, y, target: s.id });
    }
    this.info.textContent = 'GALAXY · drag to pan · pinch / wheel to zoom · tap a star · red rings = active battles';
    this.drawSide(cur, routePath);
  }
  drawSide(cur, routePath) {
    const s = SYS[this.sel || cur], P = this.P, f = P.owner(s.id), def = SECTORS[s.id];
    const path = route(cur, s.id), jumps = path ? path.length - 1 : '—';
    const fromCur = Math.hypot(s.x - SYS[cur].x, s.y - SYS[cur].y, s.z - SYS[cur].z) * LY_PER_PC;
    const front = P.frontAt(s.id);
    const planets = s.starId === 'sol' ? 'Earth, Mars, Jupiter, Saturn, Neptune' : s.planets.length ? s.planets.map((p) => `${p[0]} (${p[1]})`).join(', ') : 'none confirmed';
    const routing = routePath && routePath[routePath.length - 1] === s.id;
    this.side.innerHTML = `<b>${esc(s.name)}</b>${s.alias ? `<div class="dim">${esc(s.alias)}</div>` : ''}
      ${def && def.name !== s.name ? `<div class="hand">${esc(def.name)}</div>` : ''}
      <div class="row"><span>Star</span><span>${esc(s.sp)}</span></div>
      <div class="row"><span>From Sol</span><span>${(Math.hypot(s.x, s.y, s.z) * LY_PER_PC).toFixed(1)} ly</span></div>
      <div class="row"><span>From here</span><span>${fromCur.toFixed(1)} ly · ${jumps} jumps</span></div>
      <div class="row"><span>Owner</span><span style="color:${f ? POWERS[f].color : '#9aa4b0'}">${f ? esc(POWERS[f].name) : 'Unclaimed'}</span></div>
      ${f ? `<div class="row"><span>Stance</span><span>${STANCE_TXT[P.stance(f)]}</span></div>` : ''}
      ${front ? `<div class="warn">⚔ ${esc(POWERS[front.a].short)} attacking ${esc(POWERS[front.d].short)}</div>` : ''}
      <div class="planets">Planets: ${esc(planets)}</div>
      <div class="btns">${s.id === cur ? '<span class="dim">You are here</span>' : `<button data-a="route">${routing ? 'ROUTE SET ✓' : 'PLOT ROUTE'}</button>`}
      ${routePath ? '<button data-a="clear">CLEAR ROUTE</button>' : ''}<button data-a="center">CENTER</button></div>`;
  }

  /* ---------------- POWERS ---------------- */
  drawPowers() {
    const P = this.P, p = P.player, sel = this.selPower || p.f || 'aegis';
    this.info.textContent = `GALACTIC DAY ${P.day} · ${p.f ? `${POWERS[p.f].short} ${RANKS[P.rank()][0].toUpperCase()} (MERIT ${p.merit})` : 'FREELANCE MERCENARY'} · tap a power for its relations`;
    const rows = POWER_IDS.map((f) => {
      const W = POWERS[f], rep = P.rep(f), stance = P.stance(f);
      return `<tr data-power="${f}" class="${f === sel ? 'sel' : ''}"><td><i style="background:${W.color}"></i>${esc(W.name)}${W.pirate ? ' <span class="dim">(pirates)</span>' : ''}</td>
        <td>${P.count[f]}</td><td>${Math.round(P.s.str[f] || 0)}</td>
        <td><div class="rep"><b style="width:${Math.abs(rep) / 2}%;${rep < 0 ? 'right:50%;background:#ff6a6a' : 'left:50%;background:#5dffa8'}"></b></div></td>
        <td class="st-${stance}">${STANCE_TXT[stance]}</td></tr>`;
    }).join('');
    const S = POWERS[sel];
    const rel = POWER_IDS.filter((o) => o !== sel).map((o) => {
      const stt = P.status(sel, o);
      return `<div class="rel st-${stt}"><i style="background:${POWERS[o].color}"></i>${esc(POWERS[o].short)} <span>${STATUS_ICON[stt]} ${STATUS_TEXT[stt]}${P.trading(sel, o) ? ' · ⇄ TRADE' : ''}</span><em>${P.rel(sel, o)}</em></div>`;
    }).join('');
    const news = P.s.news.slice(0, 30).map(([d, txt, kind]) => `<div class="news k-${kind}"><span>D${d}</span>${esc(txt)}</div>`).join('');
    this.powers.innerHTML = `<div class="pwCols"><div><table class="pwTable"><tr><th>POWER</th><th>SYS</th><th>STR</th><th>YOUR REP</th><th>STANCE</th></tr>${rows}</table>
      <div class="pwSel"><b style="color:${S.color}">${esc(S.name)}</b> <span class="dim">${esc(S.blurb)}</span>${isPirate(sel) ? '<div class="dim">Pirates are at war with everyone and never negotiate.</div>' : `<div class="rels">${rel}</div>`}</div></div>
      <div><div class="pwHead">GALACTIC NEWS</div>${news}</div></div>`;
  }
}
