import * as THREE from 'three';
import { clamp, lerp, mulberry32, canvasTex } from '../core/utils.js';
import { makeNoise } from '../core/noise.js';
import { QUALITY_ID } from '../core/quality.js';

/*
 * Planet surfaces: a seeded heightfield per planet, rendered as a detailed inner grid plus a
 * coarse outer skirt that fades into fog, with oceans / lava seas / ice sheets and a sky dome.
 * The same height grid drives ship and projectile collisions, so what you see is what you hit.
 */
export const SURF = { half: 20000, play: 12500, outer: 120000 };

const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const hex = (h) => new THREE.Color(h);

/** Look-and-feel for each kind of world. */
export function surfaceProfile(p) {
  const warm = p.atmo && p.atmo[0] > p.atmo[2];
  if (p.type === 'terran') return { kind: 'terran', sea: 0, amp: 1, atmo: true, zenith: '#2c66b4', horizon: '#a9c7e6', haze: '#b9d0e6', fog: [2600, 26000], hemiG: 0x4a5a3a };
  if (p.type === 'ice') return { kind: 'ice', sea: -140, amp: 1, atmo: true, zenith: '#3e6fa2', horizon: '#d2e4f2', haze: '#dbe8f3', fog: [2200, 22000], hemiG: 0x9aaabb };
  if (p.type === 'lava') return { kind: 'lava', sea: -180, amp: 1, atmo: true, zenith: '#1e0906', horizon: '#93391a', haze: '#5c2412', fog: [1400, 17000], hemiG: 0x3a1408 };
  if (p.atmo) return warm
    ? { kind: 'dust', sea: null, amp: 1, atmo: true, zenith: '#7a5236', horizon: '#d9ae84', haze: '#cfa47c', fog: [2400, 24000], hemiG: 0x6a4630 }
    : { kind: 'rock', sea: null, amp: 1, atmo: true, zenith: '#2c4466', horizon: '#93a9c2', haze: '#9db0c4', fog: [2600, 26000], hemiG: 0x4a4a4c };
  return { kind: 'airless', sea: null, amp: 1, atmo: false, zenith: '#000000', horizon: '#05060a', haze: '#020306', fog: [9000, 42000], hemiG: 0x2a2826 };
}

/** Height function for a planet; `sites` are flattened pads for colonies { x, z, r }. */
export function makeHeight(p, seed, sites = []) {
  const N = makeNoise(seed), R = mulberry32(seed ^ 0x7e11), kind = surfaceProfile(p).kind;
  const craters = kind === 'airless' || kind === 'dust' || kind === 'rock'
    ? Array.from({ length: 18 }, () => ({ x: (R() - 0.5) * 50000, z: (R() - 0.5) * 50000, r: 400 + Math.pow(R(), 2) * 2600, d: 0.25 + R() * 0.2 })) : [];
  const base = (x, z) => {
    let h;
    if (kind === 'terran') {
      const c = N.fbm2(x / 17000, z / 17000, 4) + 0.18;
      const mount = N.ridge2(x / 6500, z / 6500, 5) * 1300 * smooth(0.08, 0.45, c);
      h = c * 850 + mount + N.fbm2(x / 1400, z / 1400, 3) * 50;
    } else if (kind === 'ice') {
      h = N.fbm2(x / 9000, z / 9000, 4) * 420 + N.ridge2(x / 7000, z / 7000, 4) * 1100 + Math.sin(x / 700 + N.n2(x / 3000, z / 3000) * 3) * 25;
    } else if (kind === 'lava') {
      h = N.fbm2(x / 8000, z / 8000, 4) * 560 + N.ridge2(x / 5000, z / 5000, 5) * 1200 - 380;
    } else {
      // canyons on dusty worlds, rolling highlands elsewhere
      h = N.fbm2(x / 8000, z / 8000, 5) * 650 + N.ridge2(x / 9500, z / 9500, 4) * 800 - 260;
      if (kind === 'dust') h -= Math.pow(1 - Math.abs(N.n2(x / 11000, z / 11000)), 10) * 700;
    }
    for (const c of craters) {
      const dx = x - c.x, dz = z - c.z; if (Math.abs(dx) > c.r * 1.5 || Math.abs(dz) > c.r * 1.5) continue;
      const d = Math.hypot(dx, dz) / c.r;
      if (d < 1) h += (d * d - 1) * c.r * c.d;
      h += Math.exp(-((d - 1) ** 2) / 0.025) * c.r * c.d * 0.35;
    }
    return h;
  };
  const sea = surfaceProfile(p).sea;
  // settlements sit on a plateau at (at least) the surrounding ground level, so the rim never hides them
  for (const s of sites) {
    let ring = 0; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; ring += base(s.x + Math.cos(a) * s.r * 2, s.z + Math.sin(a) * s.r * 2); }
    s.h = Math.max(base(s.x, s.z), ring / 12 + 40, (sea ?? -1e9) + 60);
  }
  return (x, z) => {
    let h = base(x, z);
    for (const s of sites) {
      const dx = x - s.x, dz = z - s.z; if (Math.abs(dx) > s.r * 2.6 || Math.abs(dz) > s.r * 2.6) continue;
      const t = smooth(s.r * 2.6, s.r * 1.65, Math.hypot(dx, dz));
      if (t > 0) h = lerp(h, s.h, t);
    }
    return h;
  };
}

/** Vertex colour by height, slope and a little noise. */
function colorFn(kind, sea, N) {
  const c = new THREE.Color(), a = new THREE.Color(), b = new THREE.Color();
  const P = {
    terran: { sand: hex(0xc8b58a), grass: hex(0x4e7a34), forest: hex(0x2f4f24), rock: hex(0x6e675e), snow: hex(0xf2f5f8) },
    ice: { lo: hex(0xdde9f2), hi: hex(0xf7fbff), rock: hex(0x6d7f92), blue: hex(0x9cc3e2) },
    lava: { lo: hex(0x2a1712), hi: hex(0x1a1414), rock: hex(0x3d2a22), hot: hex(0x8a2a0e) },
    dust: { lo: hex(0xa0603c), hi: hex(0xc9905e), rock: hex(0x6e4430), pale: hex(0xd8b48a) },
    rock: { lo: hex(0x5c5a56), hi: hex(0x8a8781), rock: hex(0x44423f), pale: hex(0xa8a49c) },
    airless: { lo: hex(0x4e4b48), hi: hex(0x8d8984), rock: hex(0x3a3836), pale: hex(0xb0aca6) },
  }[kind];
  return (h, slope, x, z) => {
    const n = N.n2(x / 900, z / 900) * 0.5 + N.n2(x / 210, z / 210) * 0.25;
    if (kind === 'terran') {
      if (h < sea + 35) c.copy(P.sand);
      else { a.copy(P.grass).lerp(P.forest, clamp(0.5 + n, 0, 1)); c.copy(a).lerp(P.rock, smooth(500, 1000, h + n * 200)); }
      c.lerp(P.rock, smooth(0.35, 0.7, slope)); c.lerp(P.snow, smooth(1250, 1500, h + n * 150) * (1 - smooth(0.6, 0.9, slope)));
    } else if (kind === 'ice') {
      c.copy(P.lo).lerp(P.hi, smooth(-100, 900, h)); c.lerp(P.blue, clamp(0.3 + n, 0, 0.6)); c.lerp(P.rock, smooth(0.45, 0.8, slope));
    } else if (kind === 'lava') {
      c.copy(P.lo).lerp(P.hi, smooth(0, 800, h)); c.lerp(P.rock, smooth(0.3, 0.7, slope)); c.lerp(P.hot, smooth(sea + 160, sea + 10, h));
    } else {
      c.copy(P.lo).lerp(P.hi, clamp(smooth(-500, 900, h) + n * 0.4, 0, 1)); c.lerp(P.rock, smooth(0.4, 0.8, slope)); c.lerp(P.pale, clamp(n - 0.15, 0, 0.4));
    }
    b.setRGB(1 + n * 0.12, 1 + n * 0.12, 1 + n * 0.12); return c.multiply(b);
  };
}

function detailTexture(R) {
  const t = canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h), d = img.data;
    for (let i = 0; i < w * h; i++) { const v = 200 + R() * 55; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '60,60,60' : '255,255,255'},${0.05 + R() * 0.08})`; g.beginPath(); g.arc(R() * w, R() * h, 2 + R() * 14, 0, 7); g.fill(); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 70); t.anisotropy = 8;
  return t;
}

/** Equirect sky: zenith → horizon gradient with a haze band below the horizon. */
export function skyTexture(prof) {
  const tex = canvasTex(512, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, prof.zenith); gr.addColorStop(0.42, prof.horizon); gr.addColorStop(0.5, prof.haze); gr.addColorStop(1, prof.haze);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export class Terrain {
  constructor(planet, seed, sites) {
    this.planet = planet; this.prof = surfaceProfile(planet);
    this.height = makeHeight(planet, seed, sites);
    const N = makeNoise(seed ^ 0x99), color = colorFn(this.prof.kind, this.prof.sea ?? -1e9, N), R = mulberry32(seed ^ 0x3a);
    this.group = new THREE.Group();
    const seg = this.seg = { low: 110, med: 150, high: 190, ultra: 230 }[QUALITY_ID] || 150;
    const H = SURF.half, cell = this.cell = (2 * H) / seg;
    this.grid = new Float32Array((seg + 1) * (seg + 1));
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) this.grid[j * (seg + 1) + i] = this.height(-H + i * cell, -H + j * cell);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, map: detailTexture(R) });
    this.detail = mat.map;
    const inner = this.mesh(2 * H, seg, (x, z, i, j) => this.grid[j * (seg + 1) + i], color);
    inner.receiveShadow = true;
    const os = 72, oc = SURF.outer / os;
    const outer = this.mesh(SURF.outer, os, (x, z) => (Math.abs(x) < H - oc && Math.abs(z) < H - oc ? this.height(x, z) - 500 : this.height(x, z) - 30), color);
    inner.material = outer.material = mat;
    this.group.add(inner, outer);
    if (this.prof.sea !== null) this.group.add(this.seaMesh());
  }
  mesh(size, seg, hAt, color) {
    const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    const P = geo.attributes.position, col = new Float32Array(P.count * 3), cell = size / seg;
    for (let k = 0; k < P.count; k++) {
      const x = P.getX(k), z = P.getZ(k), i = Math.round((x + size / 2) / cell), j = Math.round((z + size / 2) / cell);
      P.setY(k, hAt(x, z, i, j));
    }
    geo.computeVertexNormals();
    const Nn = geo.attributes.normal;
    for (let k = 0; k < P.count; k++) { const c = color(P.getY(k), 1 - Nn.getY(k), P.getX(k), P.getZ(k)); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Mesh(geo);
  }
  seaMesh() {
    const k = this.prof.kind, geo = new THREE.PlaneGeometry(SURF.outer, SURF.outer, 1, 1); geo.rotateX(-Math.PI / 2);
    let mat;
    if (k === 'lava') {
      const em = canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#ff5a10'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,8,0' : '255,200,80'},${0.15 + Math.random() * 0.3})`; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 3 + Math.random() * 22, 0, 7); g.fill(); }
      });
      em.wrapS = em.wrapT = THREE.RepeatWrapping; em.repeat.set(120, 120);
      mat = new THREE.MeshStandardMaterial({ color: 0x3a0c02, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 1.5, roughness: 0.8 });
      this.lava = mat;
    } else if (k === 'ice') mat = new THREE.MeshStandardMaterial({ color: 0xc6dff0, roughness: 0.2, metalness: 0.1 });
    else mat = new THREE.MeshStandardMaterial({ color: 0x163f62, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.93 });
    const m = new THREE.Mesh(geo, mat); m.position.y = this.prof.sea; m.receiveShadow = true; m.renderOrder = 1;
    return m;
  }
  /** Ground height (sea surface included) at a world point. */
  heightAt(x, z) {
    const H = SURF.half, seg = this.seg;
    let h;
    const fx = (x + H) / this.cell, fz = (z + H) / this.cell;
    if (fx < 0 || fz < 0 || fx >= seg || fz >= seg) h = this.height(x, z);
    else {
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, w = seg + 1, G = this.grid;
      const a = G[j * w + i], b = G[j * w + i + 1], c = G[(j + 1) * w + i], d = G[(j + 1) * w + i + 1];
      // match the triangle split PlaneGeometry uses
      h = u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    }
    return this.prof.sea !== null ? Math.max(h, this.prof.sea) : h;
  }
  normalAt(x, z, out) {
    const e = this.cell * 0.5;
    return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }
  update(dt, t) { if (this.lava) this.lava.emissiveIntensity = 1.35 + Math.sin(t * 1.3) * 0.15; }
  dispose() {
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); if (o.material.emissiveMap) o.material.emissiveMap.dispose(); o.material.dispose(); } });
  }
}
