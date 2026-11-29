import * as THREE from 'three';
import { GAME } from '../config/game.js';
import { BLUEPRINTS } from '../config/blueprints.js';
import { rr } from '../core/utils.js';

const _dir = new THREE.Vector3(), _p = new THREE.Vector3();

/**
 * Combat loop: scripted waves from GAME.waves, then endless escalation.
 * States: 'pre' (countdown) → 'active' → 'intermission' (repair, countdown) → 'active' …
 */
export class WaveDirector {
  constructor({ combat, player, spawn, hud }) {
    this.combat = combat; this.player = player; this.spawn = spawn; this.hud = hud;
    this.reset();
  }
  reset() { this.wave = 0; this.state = 'pre'; this.timer = GAME.combat.firstWaveDelay; this.remaining = 0; }
  composition(n) {
    const W = GAME.waves;
    if (n <= W.length) return W[n - 1];
    const ships = [['corvette', 1 + Math.floor(n / 4)], ['raider', 1 + Math.floor(n / 4)], ['frigate', Math.floor(n / 3)], ['destroyer', 1 + Math.floor((n - 4) / 2)]];
    if (n % 3 === 0) ships.push([n % 6 === 0 ? 'npcCarrier' : 'talonDreadnought', 1 + Math.floor((n - 6) / 6)]);
    if (n >= 8) ships.push(['npcHeavyCruiser', Math.floor((n - 6) / 3)]);
    return { name: 'Escalation', ships };
  }
  describe(comp) {
    return comp.ships.map(([id, k]) => `${k}× ${BLUEPRINTS[id].short}`).join(' · ');
  }
  spawnWave() {
    this.wave++;
    const comp = this.composition(this.wave);
    const pl = this.player;
    // arrive from somewhere in front of the player, spread out
    const baseYaw = pl.physics.yaw + rr(-1.1, 1.1);
    let i = 0;
    for (const [id, count] of comp.ships) {
      for (let k = 0; k < count; k++, i++) {
        const yaw = baseYaw + (i - 1) * 0.22 + rr(-0.08, 0.08);
        _dir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        const d = GAME.combat.spawnDistance + rr(-200, 300) + (id === 'talonDreadnought' ? 600 : 0);
        _p.copy(pl.pos).addScaledVector(_dir, d); _p.y += rr(-150, 150);
        // face the player
        const faceYaw = Math.atan2(_dir.x, _dir.z);
        this.spawn(id, _p, faceYaw);
      }
    }
    this.hud.banner(`WAVE ${this.wave}`, `${comp.name.toUpperCase()} · ${this.describe(comp)}`, 3.2);
  }
  update(dt) {
    if (!this.player.alive) return;
    if (this.state === 'pre' || this.state === 'intermission') {
      this.timer -= dt;
      if (this.timer <= 0) { this.spawnWave(); this.state = 'active'; }
    } else if (this.state === 'active') {
      this.remaining = this.combat.hostileCount(this.player);
      if (this.remaining === 0) {
        this.state = 'intermission'; this.timer = GAME.combat.intermission;
        this.player.repair(GAME.combat.waveRepair);
        this.hud.banner('WAVE CLEARED', `HULL +${Math.round(GAME.combat.waveRepair * 100)}% · SHIELDS RESTORED`, 3);
      }
    }
  }
  get statusText() {
    if (this.state === 'active') return `WAVE ${this.wave} · ${this.remaining} HOSTILE`;
    return `WAVE ${this.wave + 1} IN ${Math.max(0, this.timer).toFixed(0)}s`;
  }
}
