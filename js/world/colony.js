import * as THREE from 'three';
import { canvasTex, mulberry32 } from '../core/utils.js';
import { TEX, factionMaterials } from '../core/assets.js';
import { FACTIONS } from '../config/factions.js';
import { applyAtmo } from './atmosphere.js';

/*
 * Surface settlements: an instanced skyline with lit windows, glass domes on worlds without a
 * breathable sky, a spaceport you can dock at, beacon lights and battery emplacements around it.
 * Every tower and dome is registered with the collision world.
 */
let winTex = null, winEm = null, beaconMat = null;
function windowTextures() {
  if (winTex) return;
  const draw = (lit) => (g, w, h) => {
    g.fillStyle = lit ? '#000' : '#8b9096'; g.fillRect(0, 0, w, h);
    const R = mulberry32(77);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 8; x++) {
      const on = R() < 0.42;
      g.fillStyle = lit ? (on ? `rgba(255,${200 + R() * 40},${130 + R() * 60},1)` : '#000') : (on ? '#2a3038' : '#3a4048');
      g.fillRect(x * 16 + 3, y * 16 + 4, 10, 8);
    }
    if (!lit) { g.fillStyle = 'rgba(0,0,0,.25)'; for (let y = 0; y < 32; y += 6) g.fillRect(0, y * 16, w, 3); }
  };
  winTex = canvasTex(128, 512, draw(false)); winEm = canvasTex(128, 512, draw(true));
  for (const t of [winTex, winEm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.shared = true; }
  beaconMat = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff2a20, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  beaconMat.userData.shared = true;
}

/**
 * @param o { colony, prof, site {x,z,r,h}, heightAt(x,z), collision, seed }
 * @returns { group, pois[], batterySpots[], update(dt,t) }
 */
export function buildColony(o) {
  windowTextures();
  const { colony, prof, site, heightAt, collision } = o;
  const R = mulberry32(o.seed ^ 0xc17), group = new THREE.Group(), pois = [], spots = [];
  const ground = site.h, f = FACTIONS[colony.faction] || FACTIONS.civil, mats = factionMaterials(colony.faction);
  const domed = !prof.atmo || prof.kind === 'lava' || prof.kind === 'ice';
  const pirate = colony.pirate;
  // ---- skyline
  const domes = domed && !pirate ? Array.from({ length: 1 + colony.size }, (_, i) => {
    const a = (i / (1 + colony.size)) * Math.PI * 2 + R(), d = i ? site.r * 0.55 : 0;
    return { x: site.x + Math.cos(a) * d, z: site.z + Math.sin(a) * d, r: (i ? 280 : 420) + colony.size * 40 };
  }) : [];
  const count = pirate ? 14 : Math.round(26 * Math.pow(colony.size, 1.5));
  const towerMat = applyAtmo(new THREE.MeshStandardMaterial({ color: pirate ? 0x6a625a : 0xb6bcc4, map: winTex, emissiveMap: winEm, emissive: f.window, emissiveIntensity: pirate ? 0.8 : 1.3, roughness: 0.55, metalness: 0.45 }));
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  const towers = new THREE.InstancedMesh(box, towerMat, count);
  towers.castShadow = towers.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const placed = [], tall = [];
  for (let i = 0; i < count; i++) {
    let x, z, cap = Infinity, tries = 0;
    do {
      const dome = domes.length ? domes[i % domes.length] : null, rad = dome ? dome.r * 0.75 : site.r * 0.95;
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rad;
      x = Math.round(((dome ? dome.x : site.x) + Math.cos(a) * d) / 90) * 90; z = Math.round(((dome ? dome.z : site.z) + Math.sin(a) * d) / 90) * 90;
      cap = dome ? Math.sqrt(Math.max(0, dome.r * dome.r - ((x - dome.x) ** 2 + (z - dome.z) ** 2))) * 0.85 : Infinity;
    } while (++tries < 8 && placed.some((t) => Math.abs(t.x - x) < 70 && Math.abs(t.z - z) < 70));
    const centre = 1 - Math.min(1, Math.hypot(x - site.x, z - site.z) / (site.r * 1.1));
    const w = pirate ? 40 + R() * 50 : 34 + R() * 52, dd = pirate ? 40 + R() * 60 : 34 + R() * 52;
    const h = Math.min(cap, pirate ? 20 + R() * 50 : (40 + Math.pow(R(), 2.2) * 250) * (0.45 + centre * 0.8) * (0.7 + colony.size * 0.15));
    const y = heightAt(x, z) - 4;
    q.setFromAxisAngle(up, pirate ? R() * 3 : 0); sc.set(w, Math.max(14, h), dd); p.set(x, y, z);
    towers.setMatrixAt(i, m.compose(p, q, sc));
    placed.push({ x, z }); if (h > 130) tall.push([x, y + h, z]);
    const r = Math.max(w, dd) * 0.6, n = Math.max(1, Math.ceil(h / (r * 1.5)));
    for (let k = 0; k < n; k++) collision.addRock(new THREE.Vector3(x, y + r * 0.8 + k * Math.max(0, h - r * 1.6) / Math.max(1, n - 1), z), r, 'struct');
  }
  group.add(towers);
  // ---- domes
  for (const d of domes) {
    const y = heightAt(d.x, d.z) - 10;
    const glass = new THREE.Mesh(new THREE.SphereGeometry(d.r, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), applyAtmo(new THREE.MeshStandardMaterial({
      color: 0x9fc6e6, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.6, emissive: 0x2a4a66, emissiveIntensity: 0.25, depthWrite: false, side: THREE.DoubleSide })));
    glass.position.set(d.x, y, d.z); glass.renderOrder = 2;
    const frame = new THREE.Mesh(new THREE.SphereGeometry(d.r * 1.002, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), applyAtmo(new THREE.MeshStandardMaterial({ color: 0x7c848c, wireframe: true, metalness: 0.7, roughness: 0.4 })));
    frame.position.copy(glass.position);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(d.r * 1.02, d.r * 1.05, 24, 48, 1, true), mats.armor);
    ring.position.set(d.x, y + 8, d.z);
    group.add(glass, frame, ring);
    for (let k = 0; k < 6; k++) {   // dome collision shell: a few big spheres hugging the cap
      const a = (k / 6) * Math.PI * 2;
      collision.addRock(new THREE.Vector3(d.x + Math.cos(a) * d.r * 0.55, y + d.r * 0.25, d.z + Math.sin(a) * d.r * 0.55), d.r * 0.48, 'struct');
    }
    collision.addRock(new THREE.Vector3(d.x, y + d.r * 0.4, d.z), d.r * 0.6, 'struct');
  }
  // ---- spaceport (dockable) — pirates run a scrapyard with no berth for outsiders
  const pa = R() * Math.PI * 2, px = site.x + Math.cos(pa) * site.r * 1.3, pz = site.z + Math.sin(pa) * site.r * 1.3, py = heightAt(px, pz);
  if (!pirate) {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(300, 320, 14, 48), mats.armor); pad.position.set(px, py + 4, pz); pad.receiveShadow = true;
    const lights = new THREE.Mesh(new THREE.TorusGeometry(290, 3, 6, 64), mats.glow); lights.rotation.x = Math.PI / 2; lights.position.set(px, py + 12, pz);
    const mark = new THREE.Mesh(new THREE.RingGeometry(120, 135, 48), mats.accent); mark.rotation.x = -Math.PI / 2; mark.position.set(px, py + 11.6, pz);
    const tw = new THREE.Mesh(new THREE.BoxGeometry(46, 170, 46), mats.hull); tw.position.set(px + 360, py + 85, pz); tw.castShadow = true;
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(42, 30, 26, 12), mats.window); cab.position.set(px + 360, py + 182, pz);
    group.add(pad, lights, mark, tw, cab);
    collision.addRock(new THREE.Vector3(px + 360, py + 60, pz), 34, 'struct'); collision.addRock(new THREE.Vector3(px + 360, py + 150, pz), 40, 'struct');
    const name = `${colony.name} Spaceport`.toUpperCase();
    pois.push({ id: 'port:' + colony.name, kind: 'station', name, pos: new THREE.Vector3(px, py + 120, pz), radius: 320, dockable: true, faction: colony.faction, station: { name, faction: colony.faction, dockable: true } });
  }
  pois.push({ id: 'city:' + colony.name, kind: 'city', name: colony.name.toUpperCase(), pos: new THREE.Vector3(site.x, ground + 200, site.z), radius: site.r, faction: colony.faction });
  // ---- beacons on the tallest towers
  const beacons = tall.slice(0, 10).map(([x, y, z]) => { const s = new THREE.Sprite(beaconMat); s.scale.setScalar(40); s.position.set(x, y + 8, z); group.add(s); return s; });
  // ---- battery emplacements ringing the city
  const n = pirate ? 3 : 2 + colony.size * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.4, d = site.r * (1.05 + R() * 0.45);
    const x = site.x + Math.cos(a) * d, z = site.z + Math.sin(a) * d;
    spots.push(new THREE.Vector3(x, heightAt(x, z), z));
  }
  return {
    group, pois, batterySpots: spots,
    update: (dt, t) => { beaconMat.opacity = (t % 1.4) < 0.2 ? 1 : 0.15; },
  };
}
