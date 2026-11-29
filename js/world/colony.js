import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, mulberry32 } from '../core/utils.js';
import { TEX } from '../core/assets.js';
import { FACTIONS } from '../config/factions.js';
import { applyAtmo, ATMO } from './atmosphere.js';

/*
 * Future cities. A planned layout around a central arcology spire: concentric ring boulevards and
 * radial avenues glowing in the plaza, districts that step down from megatowers to hab blocks,
 * skybridges, an elevated maglev loop, rooftop pads, flying traffic and a multi-pad spaceport.
 * Worlds without a breathable sky enclose the districts under geodesic domes.
 * Geometry is merged per material (a handful of draw calls for the whole city); every structure
 * registers collision spheres.
 */

/* ---------------- shared textures ---------------- */
let FAC = null, FAC_EM = null, beaconMat = null;
function facadeTextures() {
  if (FAC) return;
  const W = 512, H = 1024, R = mulberry32(31337);
  const rows = [];
  for (let y = 0; y < H; y += 32) rows.push({ y, lit: R(), band: R() < 0.12 });
  const draw = (lit) => (g) => {
    g.fillStyle = lit ? '#000' : '#c9ced4'; g.fillRect(0, 0, W, H);
    for (const r of rows) {
      if (r.band) { g.fillStyle = lit ? '#000' : '#8e959d'; g.fillRect(0, r.y, W, 32); continue; }   // service floor
      // continuous ribbon glazing with slim mullions
      if (!lit) { g.fillStyle = '#26303a'; g.fillRect(0, r.y + 8, W, 18); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, r.y + 8, W, 3); }
      for (let x = 0; x < W; x += 32) {
        if (lit) {
          const on = R() < 0.3 + r.lit * 0.45;
          if (on) { const b = 160 + R() * 95; g.fillStyle = `rgb(${b},${b * (0.85 + R() * 0.12) | 0},${b * (0.6 + R() * 0.3) | 0})`; g.fillRect(x + 2, r.y + 9, 28, 16); }
        } else { g.fillStyle = '#9aa2aa'; g.fillRect(x, r.y + 8, 2, 18); }
      }
      if (!lit) { g.fillStyle = 'rgba(40,44,50,.35)'; g.fillRect(0, r.y + 30, W, 2); }
    }
    if (!lit) for (let x = 0; x < W; x += 128) { g.fillStyle = 'rgba(70,76,84,.5)'; g.fillRect(x, 0, 4, H); }   // structural fins
  };
  FAC = canvasTex(W, H, draw(false)); FAC_EM = canvasTex(W, H, draw(true));
  for (const t of [FAC, FAC_EM]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.userData.shared = true; }
  beaconMat = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  beaconMat.userData.shared = true;
}

/** Plaza texture: paving, ring boulevards and spokes (albedo) + glowing lane lines (emissive). */
function plazaTextures(rings, spokes, accent, R) {
  const N = 2048, c = N / 2;
  const draw = (lit) => (g) => {
    g.fillStyle = lit ? '#000' : '#3b3f45'; g.fillRect(0, 0, N, N);
    if (!lit) for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '20,22,26' : '90,96,104'},${0.08 + R() * 0.1})`; g.fillRect(R() * N, R() * N, 8 + R() * 40, 8 + R() * 40); }
    // tiled blocks
    if (!lit) { g.strokeStyle = 'rgba(25,27,31,.6)'; g.lineWidth = 2; for (let x = 0; x < N; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, N); g.stroke(); g.beginPath(); g.moveTo(0, x); g.lineTo(N, x); g.stroke(); } }
    const road = (wide) => { g.lineWidth = wide; };
    // boulevards: dark asphalt with glowing edge lanes
    for (const rr of rings) {
      const r = rr * c;
      g.strokeStyle = lit ? '#000' : '#202328'; road(46); g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke();
      g.strokeStyle = lit ? accent : '#d8dde2'; road(lit ? 5 : 3);
      for (const o of [-20, 20]) { g.beginPath(); g.arc(c, c, r + o, 0, 7); g.stroke(); }
    }
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      g.strokeStyle = lit ? '#000' : '#202328'; road(40); g.beginPath(); g.moveTo(c + dx * c * 0.12, c + dy * c * 0.12); g.lineTo(c + dx * c, c + dy * c); g.stroke();
      g.strokeStyle = lit ? accent : '#d8dde2'; road(lit ? 4 : 2.5);
      for (const o of [-17, 17]) { g.beginPath(); g.moveTo(c + dx * c * 0.12 - dy * o, c + dy * c * 0.12 + dx * o); g.lineTo(c + dx * c - dy * o, c + dy * c + dx * o); g.stroke(); }
    }
    // central plaza rosette
    g.strokeStyle = lit ? accent : '#e8ecf0'; road(lit ? 6 : 4);
    for (const r of [0.08, 0.1, 0.12]) { g.beginPath(); g.arc(c, c, r * c, 0, 7); g.stroke(); }
  };
  const map = canvasTex(N, N, draw(false)), em = canvasTex(N, N, draw(true));
  for (const t of [map, em]) t.anisotropy = 8;
  return { map, em };
}

/* ---------------- geometry kit ---------------- */
const mergeAny = (list) => {
  const out = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
  for (const g of list) g.dispose();
  return out;
};
/** Cylindrical facade UVs (window density stays even whatever the radius). */
function cylUV(geo, scale) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    uv.setXY(i, (Math.atan2(z, x) + Math.PI) * Math.max(r, 1) / scale, y / scale);
  }
  return geo;
}
/** Box facade UVs: each side mapped by its own extent. */
function boxUV(geo, scale) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv.setXY(i, nx > 0.5 ? z / scale : x / scale, ny > 0.5 ? z / scale : y / scale);
  }
  return geo;
}

class Kit {
  constructor() { this.parts = { facade: [], facade2: [], glass: [], metal: [], glow: [], accent: [], green: [] }; this.colliders = []; this.tops = []; this.alt = false; }
  add(k, g, x, y, z, ry = 0) { if (ry) g.rotateY(ry); g.translate(x, y, z); this.parts[k === 'facade' && this.alt ? 'facade2' : k].push(g); return g; }
  col(x, y, z, r) { this.colliders.push([x, y, z, r]); }
  /** Collision spheres up a vertical shaft. */
  shaft(x, y0, z, r, h) { const n = Math.max(1, Math.ceil(h / (r * 1.4))); for (let i = 0; i < n; i++) this.col(x, y0 + r * 0.7 + (i / Math.max(1, n - 1)) * Math.max(0, h - r * 1.4), z, r); }
}

/* ---------------- building archetypes (y0 = ground) ---------------- */
/** Arcology spire: stacked tapering drums, glowing joint rings, glass crowns, needle and beacon. */
function spire(K, x, y0, z, h, r0, R) {
  let y = y0, r = r0;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const sh = h * (i === 0 ? 0.3 : 0.7 / (segs - 1)) * (i === segs - 1 ? 0.8 : 1), r1 = r * (0.78 + R() * 0.08);
    K.add('facade', cylUV(new THREE.CylinderGeometry(r1, r, sh, 24, 1, true), 60), x, y + sh / 2, z);
    K.add('glow', new THREE.TorusGeometry(r * 1.03, Math.max(1.5, r * 0.035), 6, 32).rotateX(Math.PI / 2), x, y + 2, z);
    K.add('glass', new THREE.CylinderGeometry(r1 * 1.02, r1 * 1.05, sh * 0.12, 24), x, y + sh * 0.94, z);
    if (i < 2) for (let k = 0; k < 6; k++) {             // buttress fins
      const a = (k / 6) * Math.PI * 2, f = new THREE.BoxGeometry(r * 0.12, sh * 0.9, r * 0.55);
      K.add('metal', f, x + Math.cos(a) * r * 0.95, y + sh * 0.45, z + Math.sin(a) * r * 0.95, -a);
    }
    K.shaft(x, y, z, r * 0.95, sh);
    y += sh; r = r1;
  }
  K.add('metal', new THREE.CylinderGeometry(r * 0.9, r, 10, 24), x, y + 5, z);
  K.add('metal', new THREE.ConeGeometry(r * 0.35, h * 0.22, 8), x, y + 10 + h * 0.11, z);
  K.add('glow', new THREE.CylinderGeometry(1.2, 1.2, h * 0.2, 6), x, y + 10 + h * 0.12, z);
  K.tops.push([x, y + 10 + h * 0.22, z]);
}
/** Setback tower: stacked blocks that step in, vertical light strips on the corners, a roof pad or mast. */
function setback(K, x, y0, z, w, d, h, R, roof = true) {
  let y = y0; const tiers = 2 + ((R() * 3) | 0);
  for (let t = 0; t < tiers; t++) {
    const th = h / tiers * (t === 0 ? 1.3 : 0.85), tw = w * (1 - t * 0.16), td = d * (1 - t * 0.16);
    K.add('facade', boxUV(new THREE.BoxGeometry(tw, th, td), 60), x, y + th / 2, z);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.add('glow', new THREE.BoxGeometry(1.4, th * 0.96, 1.4), x + sx * tw / 2, y + th / 2, z + sz * td / 2);
    K.add('metal', new THREE.BoxGeometry(tw + 4, 4, td + 4), x, y + th, z);
    K.shaft(x, y, z, Math.max(tw, td) * 0.55, th);
    y += th;
  }
  if (roof && R() < 0.5) { K.add('metal', new THREE.CylinderGeometry(w * 0.32, w * 0.32, 3, 16), x, y + 2, z); K.add('glow', new THREE.TorusGeometry(w * 0.3, 0.9, 4, 20).rotateX(Math.PI / 2), x, y + 4, z); }
  else if (roof) { K.add('metal', new THREE.CylinderGeometry(0.8, 1.5, h * 0.18, 6), x, y + h * 0.09, z); K.tops.push([x, y + h * 0.18, z]); }
  return y;
}
/** Round tower with balcony rings and a glass crown. */
function rotunda(K, x, y0, z, r, h, R) {
  K.add('facade', cylUV(new THREE.CylinderGeometry(r * 0.92, r, h, 20, 1, true), 60), x, y0 + h / 2, z);
  for (let yy = y0 + 28; yy < y0 + h - 10; yy += 34 + R() * 20) K.add('metal', new THREE.CylinderGeometry(r * 1.12, r * 1.12, 2.5, 20), x, yy, z);
  K.add('glass', new THREE.SphereGeometry(r * 0.95, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), x, y0 + h, z);
  K.add('glow', new THREE.TorusGeometry(r * 0.96, 1.2, 4, 24).rotateX(Math.PI / 2), x, y0 + h + 1, z);
  K.shaft(x, y0, z, r * 1.05, h + r * 0.6);
  K.tops.push([x, y0 + h + r * 0.95, z]);
}
/** Low hab block with a roof garden or solar array. */
function hab(K, x, y0, z, w, d, h, ry, garden) {
  K.add('facade', boxUV(new THREE.BoxGeometry(w, h, d), 60), x, y0 + h / 2, z, ry);
  K.add(garden ? 'green' : 'metal', new THREE.BoxGeometry(w * 0.86, 2, d * 0.86), x, y0 + h + 1, z, ry);
  K.add('glow', new THREE.BoxGeometry(w + 0.6, 1.2, d + 0.6), x, y0 + h * 0.5, z, ry);
  K.shaft(x, y0, z, Math.max(w, d) * 0.55, h);
}
function skybridge(K, a, b, y, R) {
  const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
  const g = new THREE.BoxGeometry(8, 6, L); g.rotateY(ang); g.translate((a[0] + b[0]) / 2, y, (a[2] + b[2]) / 2); K.parts.glass.push(g);
  const s = new THREE.BoxGeometry(9, 1, L); s.rotateY(ang); s.translate((a[0] + b[0]) / 2, y - 3.5, (a[2] + b[2]) / 2); K.parts.glow.push(s);
}

/* ---------------- the city ---------------- */
/**
 * @param o { colony, prof, site {x,z,r,h}, heightAt(x,z), collision, seed }
 * @returns { group, pois[], batterySpots[], update(dt,t) }
 */
export function buildColony(o) {
  facadeTextures();
  const { colony, prof, site, heightAt, collision } = o;
  const R = mulberry32(o.seed ^ 0xc17), group = new THREE.Group(), pois = [], spots = [];
  const f = FACTIONS[colony.faction] || FACTIONS.civil, pirate = colony.pirate;
  const ground = site.h, cx = site.x, cz = site.z, rad = site.r;
  const domed = !pirate && (!prof.atmo || prof.kind === 'lava' || prof.kind === 'ice');
  const accent = new THREE.Color(f.glow);
  const accentCss = `#${accent.clone().lerp(new THREE.Color(0xffffff), 0.25).getHexString()}`;
  const K = new Kit();
  const size = colony.size;
  // ---- materials
  const M = {
    facade: applyAtmo(new THREE.MeshStandardMaterial({ color: pirate ? 0x7a6e64 : new THREE.Color(f.hull).lerp(new THREE.Color(0xe8ecf0), 0.6), map: FAC, emissiveMap: FAC_EM, emissive: f.window, emissiveIntensity: pirate ? 0.7 : 0.95, metalness: 0.55, roughness: 0.38, envMapIntensity: 1.3 })),
    facade2: applyAtmo(new THREE.MeshStandardMaterial({ color: 0x4a5a6e, map: FAC, emissiveMap: FAC_EM, emissive: f.window, emissiveIntensity: 1.35, metalness: 0.9, roughness: 0.14, envMapIntensity: 1.8 })),
    glass: applyAtmo(new THREE.MeshStandardMaterial({ color: 0x1b2a3a, metalness: 0.95, roughness: 0.06, envMapIntensity: 1.8, emissive: accent, emissiveIntensity: 0.06 })),
    metal: applyAtmo(new THREE.MeshStandardMaterial({ color: pirate ? 0x4a3e36 : 0x6d747c, metalness: 0.85, roughness: 0.35, envMapIntensity: 1.2 })),
    glow: applyAtmo(new THREE.MeshBasicMaterial({ color: accent.clone().multiplyScalar(pirate ? 1.6 : 3.2) })),
    accent: applyAtmo(new THREE.MeshStandardMaterial({ color: f.accent, metalness: 0.4, roughness: 0.4, emissive: f.accentEmissive })),
    green: applyAtmo(new THREE.MeshStandardMaterial({ color: prof.kind === 'terran' ? 0x3f7a2e : 0x4a5a3a, roughness: 0.9 })),
  };
  // ---- plaza: the paved city footprint with its avenues
  const rings = pirate ? [0.55] : size >= 3 ? [0.3, 0.52, 0.74, 0.94] : size === 2 ? [0.36, 0.64, 0.92] : [0.45, 0.85];
  const spokes = pirate ? 3 : 6 + size * 2;
  if (!pirate) {
    const P = plazaTextures(rings, spokes, accentCss, R);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(rad * 1.12, 96).rotateX(-Math.PI / 2), applyAtmo(new THREE.MeshStandardMaterial({ map: P.map, emissiveMap: P.em, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: 0.6, metalness: 0.2 })));
    plaza.position.set(cx, ground + 1.5, cz); plaza.receiveShadow = true; plaza.renderOrder = 1;
    group.add(plaza);
  }
  const polar = (a, d) => [cx + Math.cos(a) * d, cz + Math.sin(a) * d];
  const onRoad = (a, d) => {        // keep buildings off the boulevards
    for (const r of rings) if (Math.abs(d - r * rad) < rad * 0.06) return true;
    const sp = (Math.PI * 2) / spokes, k = ((a % sp) + sp) % sp;
    return Math.min(k, sp - k) * d < rad * 0.05;
  };
  // ---- domes (built first so towers can respect their height)
  const domes = domed ? [{ x: cx, z: cz, r: rad * 0.62 }, ...Array.from({ length: size + 1 }, (_, i) => { const a = (i / (size + 1)) * Math.PI * 2 + 0.4; const [x, z] = polar(a, rad * 0.88); return { x, z, r: rad * 0.32 }; })] : [];
  const capAt = (x, z) => {
    if (!domed) return Infinity;
    let cap = 0; for (const d of domes) { const q = d.r * d.r - ((x - d.x) ** 2 + (z - d.z) ** 2); if (q > 0) cap = Math.max(cap, Math.sqrt(q) * 0.82); }
    return cap;
  };
  // ---- core
  let loop = null;
  if (pirate) {
    for (let i = 0; i < 16; i++) {
      const a = R() * 6.28, d = Math.sqrt(R()) * rad * 0.8, [x, z] = polar(a, d);
      hab(K, x, heightAt(x, z) - 2, z, 30 + R() * 40, 30 + R() * 50, 14 + R() * 30, R() * 3, false);
    }
    for (let i = 0; i < 3; i++) {   // cranes and scaffold towers
      const [x, z] = polar(R() * 6.28, rad * (0.3 + R() * 0.4)), y = heightAt(x, z), h = 90 + R() * 60;
      K.add('metal', new THREE.BoxGeometry(6, h, 6), x, y + h / 2, z); K.add('metal', new THREE.BoxGeometry(80, 4, 4), x + 30, y + h, z); K.shaft(x, y, z, 8, h);
      K.tops.push([x, y + h + 4, z]);
    }
  } else {
    const coreH = domed ? Math.min(capAt(cx, cz) * 0.95, 200 + size * 90) : 480 + size * 220;
    spire(K, cx, ground, cz, coreH, 50 + size * 18, R);
    if (!domed) for (let k = 0; k < 3; k++) {        // three satellite spires around the core plaza
      const [x, z] = polar((k / 3) * Math.PI * 2 + 0.5, rad * 0.2);
      spire(K, x, heightAt(x, z) - 2, z, coreH * (0.45 + R() * 0.15), 26 + size * 6, R);
    }
    // districts ring by ring: megatowers inside, mid-rise, then habs at the edge
    const bands = [];
    for (let i = 0; i < rings.length; i++) bands.push([i ? rings[i - 1] : 0.16, rings[i]]);
    bands.push([rings[rings.length - 1], 1.08]);
    const placed = [];
    bands.forEach(([r0, r1], bi) => {
      const out = bi / (bands.length - 1), rowsN = Math.max(1, Math.round((r1 - r0) * rad / 140));
      for (let row = 0; row < rowsN; row++) {
      const mid = (r0 + (r1 - r0) * (row + 0.5) / rowsN) * rad, circ = Math.PI * 2 * mid, n = Math.floor(circ / (out < 0.5 ? 105 : 85));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (row % 2) * (Math.PI / n) + R() * 0.03, d = mid + (R() - 0.5) * 20;
        if (onRoad(a, d) || R() < 0.12) continue;
        const [x, z] = polar(a, d), y = heightAt(x, z) - 2, cap = capAt(x, z);
        if (domed && cap < 30) continue;
        let hgt = (60 + Math.pow(R(), 1.5) * 420) * (1.25 - out * 0.95) * (0.7 + size * 0.15);
        hgt = Math.min(hgt, cap);
        const pick = R(); K.alt = !pirate && R() < 0.42;
        if (out > 0.8 || hgt < 60) hab(K, x, y, z, 50 + R() * 30, 36 + R() * 26, Math.max(16, Math.min(hgt, 55)), -a, true);
        else if (pick < 0.45) { const top = setback(K, x, y, z, 48 + R() * 34, 48 + R() * 34, hgt, R); placed.push([x, top, z, y]); }
        else if (pick < 0.8) { rotunda(K, x, y, z, 22 + R() * 16, hgt, R); placed.push([x, y + hgt, z, y]); }
        else {                                  // twin towers joined by skybridges
          const t = new THREE.Vector2(-Math.sin(a), Math.cos(a)).multiplyScalar(38);
          const A = [x + t.x, y, z + t.y], B = [x - t.x, y, z - t.y];
          setback(K, A[0], y, A[2], 34, 34, hgt, R, false); setback(K, B[0], y, B[2], 34, 34, hgt * 0.92, R, false);
          for (const k of [0.45, 0.75]) skybridge(K, A, B, y + hgt * k, R);
          placed.push([x, y + hgt, z, y]);
        }
      }
      }
    });
    K.alt = false;
    // skybridges between neighbouring tall towers in the inner districts
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j], dd = Math.hypot(a[0] - b[0], a[2] - b[2]);
      if (dd > 80 && dd < 170 && Math.min(a[1] - a[3], b[1] - b[3]) > 160 && R() < 0.35) skybridge(K, a, b, Math.min(a[1], b[1]) * 0.6 + Math.max(a[3], b[3]) * 0.4, R);
    }
    // elevated maglev loop on pylons
    if (!domed) {
      const lr = rings[Math.min(1, rings.length - 1)] * rad, ly = ground + 70;
      K.add('metal', new THREE.TorusGeometry(lr, 4, 6, 128).rotateX(Math.PI / 2), cx, ly, cz);
      K.add('glow', new THREE.TorusGeometry(lr, 1, 4, 128).rotateX(Math.PI / 2), cx, ly + 4.5, cz);
      for (let i = 0; i < 28; i++) { const [x, z] = polar((i / 28) * Math.PI * 2, lr); K.add('metal', new THREE.CylinderGeometry(3, 5, 70, 8), x, ground + 35, z); }
      loop = { r: lr, y: ly + 7 };
    }
  }
  // ---- merge into a few meshes
  for (const [k, list] of Object.entries(K.parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeAny(list), M[k]);
    mesh.castShadow = k !== 'glow'; mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const [x, y, z, r] of K.colliders) collision.addRock(new THREE.Vector3(x, y, z), r, 'struct');
  // ---- domes: glass shell + geodesic frame
  for (const d of domes) {
    const y = heightAt(d.x, d.z) - 6;
    const glass = new THREE.Mesh(new THREE.SphereGeometry(d.r, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2), applyAtmo(new THREE.MeshStandardMaterial({
      color: 0xa8d0ee, transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0.9, envMapIntensity: 2, depthWrite: false, side: THREE.DoubleSide })));
    glass.position.set(d.x, y, d.z); glass.renderOrder = 2;
    const geo = new THREE.IcosahedronGeometry(d.r * 1.003, 3), edges = new THREE.EdgesGeometry(geo); geo.dispose();
    const P = edges.attributes.position, keep = [];
    for (let i = 0; i < P.count; i += 2) if (P.getY(i) >= -1 && P.getY(i + 1) >= -1) keep.push(P.getX(i), P.getY(i), P.getZ(i), P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1));
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); edges.dispose();
    const frame = new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ color: new THREE.Color(0x9aa6b2) }));
    frame.position.copy(glass.position);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(d.r * 1.01, d.r * 1.04, 16, 64, 1, true), M.metal);
    ring.position.set(d.x, y + 6, d.z);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(d.r * 1.02, 1.6, 4, 64).rotateX(Math.PI / 2), M.glow); lip.position.set(d.x, y + 14, d.z);
    group.add(glass, frame, ring, lip);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; collision.addRock(new THREE.Vector3(d.x + Math.cos(a) * d.r * 0.55, y + d.r * 0.25, d.z + Math.sin(a) * d.r * 0.55), d.r * 0.48, 'struct'); }
    collision.addRock(new THREE.Vector3(d.x, y + d.r * 0.4, d.z), d.r * 0.6, 'struct');
  }
  // ---- spaceport: main hex pad, three satellite pads, a hangar and a control tower
  const pa = R() * Math.PI * 2, [px, pz] = polar(pa, rad * 1.3), py = heightAt(px, pz);
  if (!pirate) {
    const S = new Kit(), pad = (x, z, r) => {
      S.add('metal', new THREE.CylinderGeometry(r, r * 1.05, 10, 6), x, py + 4, z);
      S.add('glow', new THREE.TorusGeometry(r * 0.92, 1.4, 4, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 6), x, py + 10, z);
      S.add('accent', new THREE.RingGeometry(r * 0.38, r * 0.44, 6).rotateX(-Math.PI / 2), x, py + 9.6, z);
    };
    pad(px, pz, 220);
    for (let i = 0; i < 3; i++) { const a = pa + Math.PI + (i - 1) * 0.9; pad(px + Math.cos(a) * 330, pz + Math.sin(a) * 330, 80); }
    const ha = pa + Math.PI / 2, hx = px + Math.cos(ha) * 320, hz = pz + Math.sin(ha) * 320;
    S.add('facade', boxUV(new THREE.CylinderGeometry(70, 70, 160, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(ha), 60), hx, py, hz);
    S.col(hx, py + 30, hz, 70);
    const tx = px - Math.cos(ha) * 300, tz = pz - Math.sin(ha) * 300;
    rotunda(S, tx, py, tz, 14, 150, R);
    S.add('glass', new THREE.CylinderGeometry(34, 22, 22, 16), tx, py + 120, tz);
    for (const [k, list] of Object.entries(S.parts)) if (list.length) { const m = new THREE.Mesh(mergeAny(list), M[k]); m.castShadow = k !== 'glow'; m.receiveShadow = true; group.add(m); }
    for (const [x, y, z, r] of S.colliders) collision.addRock(new THREE.Vector3(x, y, z), r, 'struct');
    K.tops.push(...S.tops);
    const name = `${colony.name} Spaceport`.toUpperCase();
    pois.push({ id: 'port:' + colony.name, kind: 'station', name, pos: new THREE.Vector3(px, py + 120, pz), radius: 320, dockable: true, faction: colony.faction, station: { name, faction: colony.faction, dockable: true } });
  }
  pois.push({ id: 'city:' + colony.name, kind: 'city', name: colony.name.toUpperCase(), pos: new THREE.Vector3(cx, ground + 200, cz), radius: rad, faction: colony.faction });
  // ---- beacons
  for (const [x, y, z] of K.tops.slice(0, 24)) { const s = new THREE.Sprite(beaconMat); s.scale.setScalar(36); s.position.set(x, y + 4, z); group.add(s); }
  // ---- flying traffic: lanes circling the districts at several altitudes
  const traffic = trafficLayer(cx, cz, ground, rad, pirate ? 40 : 160 + size * 120, accent, R);
  group.add(traffic.obj);
  // ---- maglev trains
  let train = null;
  if (loop) { train = trains(cx, cz, loop.r, loop.y, M, f); group.add(train.obj); }
  // ---- battery emplacements ringing the city
  const n = pirate ? 3 : 2 + size * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.4, d = rad * (1.2 + R() * 0.25), [x, z] = polar(a, d);
    spots.push(new THREE.Vector3(x, heightAt(x, z), z));
  }
  return {
    group, pois, batterySpots: spots,
    update: (dt, t) => { beaconMat.opacity = (t % 1.4) < 0.2 ? 1 : 0.15; traffic.u.uTime.value = t; if (train) train.update(t); },
  };
}

/** Air traffic: glowing craft on circular lanes (white headlights one way, red tail lights the other). */
function trafficLayer(cx, cz, ground, rad, n, accent, R) {
  const lane = new Float32Array(n * 4), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const dir = R() < 0.5 ? 1 : -1, alt = 40 + Math.floor(R() * 5) * 35;
    lane.set([rad * (0.25 + R() * 0.85), ground + alt, (0.04 + R() * 0.05) * dir * (300 / (rad * 0.6)), R() * 6.283], i * 4);
    const c = dir > 0 ? [3, 2.8, 2.4] : [3, 0.35, 0.25]; col.set(R() < 0.15 ? [accent.r * 3, accent.g * 3, accent.b * 3] : c, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aLane', new THREE.BufferAttribute(lane, 4)); geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const u = { uTime: { value: 0 }, uC: { value: new THREE.Vector2(cx, cz) }, uPR: { value: Math.min(devicePixelRatio, 2) }, uFog: ATMO.fog, uDensity: ATMO.density, uOn: ATMO.on };
  const obj = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `attribute vec4 aLane; attribute vec3 aCol; uniform float uTime, uPR; uniform vec2 uC; varying vec3 vC; varying float vD;
      void main(){ float a = aLane.w + uTime * aLane.z; vec3 p = vec3(uC.x + cos(a) * aLane.x, aLane.y + sin(uTime * 0.7 + aLane.w * 5.0) * 4.0, uC.y + sin(a) * aLane.x);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); vD = -mv.z; vC = aCol; gl_Position = projectionMatrix * mv; gl_PointSize = clamp(2600.0 / vD, 1.5, 9.0) * uPR; }`,
    fragmentShader: `uniform vec3 uFog; uniform float uDensity, uOn; varying vec3 vC; varying float vD;
      void main(){ vec2 q = gl_PointCoord - 0.5; float m = 1.0 - smoothstep(0.1, 0.5, length(q)); float f = exp(-uDensity * vD * uOn);
        gl_FragColor = vec4(vC * f, m * f); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  obj.frustumCulled = false;
  return { obj, u };
}

/** Two maglev trains running around the elevated loop. */
function trains(cx, cz, r, y, M, f) {
  const g = new THREE.Group(), cars = [];
  for (let t = 0; t < 2; t++) for (let c = 0; c < 6; c++) {
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(4.5, 22, 4, 10).rotateZ(Math.PI / 2), M.facade);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(24, 1.4, 9.4), M.glow);
    car.add(body, strip); g.add(car); cars.push({ car, t, c });
  }
  return {
    obj: g,
    update: (time) => {
      for (const { car, t, c } of cars) {
        const a = time * 0.05 * (t ? -1 : 1) + t * Math.PI - c * (32 / r) * (t ? -1 : 1);
        car.position.set(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r); car.rotation.y = -a;
      }
    },
  };
}
