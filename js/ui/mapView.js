import { SECTORS, GALAXY_POS } from '../config/sectors.js';
import { GAME } from '../config/game.js';

const COLORS = { station: '#9fffc8', gate: '#8fe9ff', planet: '#e8c79a', field: 'rgba(200,190,170,.5)', enc: '#ffcf4a', player: '#ffffff', hostile: '#ff6a6a', ally: '#5dffa8' };

/**
 * Full-screen sector map: top-down view of the current sector plus the galaxy graph.
 * Tap a station, gate or encounter to set it as the nav target.
 */
export class MapView {
  constructor({ onSelect }) {
    this.el = document.getElementById('mapOverlay');
    this.canvas = document.getElementById('mapCanvas');
    this.g = this.canvas.getContext('2d');
    this.info = document.getElementById('mapInfo');
    this.onSelect = onSelect; this.open = false; this.hits = [];
    this.canvas.addEventListener('pointerdown', (e) => this.tap(e));
    document.getElementById('mapClose').addEventListener('click', () => this.hide());
  }
  show(state) { this.state = state; this.open = true; this.el.style.display = 'flex'; this.draw(); }
  hide() { this.open = false; this.el.style.display = 'none'; }
  toggle(state) { if (this.open) this.hide(); else this.show(state); }
  tap(e) {
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * (this.canvas.width / r.width), y = (e.clientY - r.top) * (this.canvas.height / r.height);
    let best = null, bd = 34 * (this.canvas.width / r.width);
    for (const h of this.hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
    if (best) { this.onSelect(best.target); this.draw(); }
  }
  draw() {
    if (!this.open) return;
    const { world, player, encounters, ships, nav } = this.state();
    const c = this.canvas, dpr = Math.min(devicePixelRatio, 2);
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = this.g; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    this.hits = [];
    // layout: sector map on the left (square), galaxy graph on the right
    const galW = Math.min(W * 0.3, 220), S = Math.min(W - galW - 16, H) - 8, ox = 8, oy = (H - S) / 2;
    const extent = 42000, k = S / (extent * 2);
    const tx = (p) => ox + S / 2 + p.x * k, ty = (p) => oy + S / 2 + p.z * k;
    g.strokeStyle = 'rgba(143,233,255,.15)'; g.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); g.moveTo(ox + (S * i) / 8, oy); g.lineTo(ox + (S * i) / 8, oy + S); g.stroke();
      g.beginPath(); g.moveTo(ox, oy + (S * i) / 8); g.lineTo(ox + S, oy + (S * i) / 8); g.stroke();
    }
    g.font = '10px ui-monospace,monospace'; g.textBaseline = 'middle';
    const label = (txt, x, y, col) => { g.fillStyle = col; g.fillText(txt, x + 9, y); };
    for (const p of world.pois) {
      const x = tx(p.pos), y = ty(p.pos);
      if (p.kind === 'planet') { g.fillStyle = 'rgba(232,199,154,.25)'; g.beginPath(); g.arc(x, y, Math.max(4, p.radius * k), 0, 7); g.fill(); label(p.name, x + p.radius * k - 6, y, COLORS.planet); }
      else if (p.kind === 'field') { g.setLineDash([3, 3]); g.strokeStyle = COLORS.field; g.beginPath(); g.arc(x, y, p.radius * k, 0, 7); g.stroke(); g.setLineDash([]); }
      else if (p.kind === 'station') { g.fillStyle = COLORS.station; g.fillRect(x - 4, y - 4, 8, 8); label(p.name + (p.dockable ? ' ⚓' : ''), x, y, COLORS.station); this.hits.push({ x: x * dpr, y: y * dpr, target: { type: 'poi', id: p.id } }); }
      else if (p.kind === 'gate') {
        g.strokeStyle = COLORS.gate; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.stroke(); g.lineWidth = 1;
        label(p.name, x, y, COLORS.gate); this.hits.push({ x: x * dpr, y: y * dpr, target: { type: 'poi', id: p.id } });
      }
    }
    for (const e of encounters) {
      if (e.state === 'done' || e.kind === 'ambush') continue;
      const x = tx(e.pos), y = ty(e.pos);
      g.fillStyle = COLORS.enc; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
      label(`${e.icon} ${e.name.toUpperCase()}`, x, y, COLORS.enc);
      this.hits.push({ x: x * dpr, y: y * dpr, target: { type: 'enc', id: e.id } });
    }
    for (const s of ships) {
      if (!s.alive || s === player) continue;
      g.fillStyle = s.team === player.team ? COLORS.ally : COLORS.hostile;
      g.fillRect(tx(s.pos) - 2, ty(s.pos) - 2, 4, 4);
    }
    if (nav) {
      g.strokeStyle = 'rgba(255,207,74,.7)'; g.setLineDash([6, 4]); g.beginPath();
      g.moveTo(tx(player.pos), ty(player.pos)); g.lineTo(tx(nav.pos), ty(nav.pos)); g.stroke(); g.setLineDash([]);
      g.strokeStyle = '#ffcf4a'; g.beginPath(); g.arc(tx(nav.pos), ty(nav.pos), 10, 0, 7); g.stroke();
    }
    // player arrow (heading)
    const px = tx(player.pos), py = ty(player.pos), yaw = player.physics.yaw;
    g.save(); g.translate(px, py); g.rotate(-yaw); g.fillStyle = COLORS.player;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore();
    // galaxy graph
    const gx = ox + S + 16, gw = W - gx - 8, gh = Math.min(H - 16, gw * 1.2), gy = (H - gh) / 2;
    const gp = (id) => [gx + GALAXY_POS[id][0] * gw, gy + GALAXY_POS[id][1] * gh];
    g.strokeStyle = 'rgba(143,233,255,.35)';
    for (const id in SECTORS) for (const gate of SECTORS[id].gates) {
      const [x1, y1] = gp(id), [x2, y2] = gp(gate.to); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    for (const id in SECTORS) {
      const [x, y] = gp(id), cur = id === world.def.id, s = SECTORS[id];
      g.fillStyle = cur ? '#ffcf4a' : '#8fe9ff'; g.beginPath(); g.arc(x, y, cur ? 7 : 5, 0, 7); g.fill();
      g.fillStyle = cur ? '#ffcf4a' : '#b5dbe6'; g.textAlign = 'center';
      g.fillText(s.name.toUpperCase(), x, y + 15); g.fillText('⚠'.repeat(s.danger), x, y + 27); g.textAlign = 'left';
    }
    const navTxt = nav ? `COURSE: ${nav.name} · ${(player.pos.distanceTo(nav.pos) * GAME.metersPerUnit / 1000).toFixed(1)} km` : 'Tap a station, gate or signal to set course.';
    this.info.textContent = `${world.def.name.toUpperCase()} · ${'⚠'.repeat(world.def.danger)} · ${navTxt}`;
  }
}
