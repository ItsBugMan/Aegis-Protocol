import * as THREE from 'three';
import { clamp, lerp, mulberry32, canvasTex } from '../core/utils.js';
import { makeNoise, makeTileNoise } from '../core/noise.js';
import { groundTextures } from './groundTextures.js';
import { ATMO, GLSL_NOISE, applyAtmo } from './atmosphere.js';
import { Q, QUALITY_ID } from '../core/quality.js';

/*
 * Planet surfaces: a seeded heightfield per planet, rendered as a detailed inner grid plus a
 * coarse outer skirt that fades into fog, with oceans / lava seas / ice sheets and a sky dome.
 * The same height grid drives ship and projectile collisions, so what you see is what you hit.
 */
export const SURF = { half: 20000, play: 12500, outer: 360000 };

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

/**
 * Per-vertex splat weights: r = secondary layer (sand / ice / hot crust / gravel), g = high layer
 * (snow / packed snow / dust), b = macro brightness. Cliff rock is chosen per pixel from the slope.
 */
function weightFn(kind, sea, N) {
  const c = new THREE.Color();
  return (h, slope, x, z) => {
    const n = N.n2(x / 900, z / 900) * 0.5 + N.n2(x / 210, z / 210) * 0.25, m = N.n2(x / 4000, z / 4000);
    let w1 = 0, w3 = 0;
    if (kind === 'terran') { w1 = Math.max(smooth(sea + 70, sea + 20, h), clamp((n - 0.3) * 2, 0, 0.5)); w3 = smooth(1250, 1500, h + n * 150) * (1 - smooth(0.6, 0.9, slope)); }
    else if (kind === 'ice') { w1 = Math.max(clamp(0.15 + n, 0, 0.7), smooth(sea + 120, sea + 20, h)); w3 = smooth(300, 900, h + n * 200); }
    else if (kind === 'lava') { w1 = smooth(sea + 170, sea + 15, h); w3 = clamp((n - 0.15) * 1.5, 0, 0.6) * smooth(200, 700, h); }
    else if (kind === 'dust') { w1 = clamp(0.5 + n * 1.5 - 0.3, 0, 0.8); w3 = smooth(300, 900, h + n * 300) * 0.8; }
    else { w1 = clamp(0.4 + n * 1.4, 0, 0.8); w3 = clamp(n - 0.1, 0, 0.5) + smooth(400, 1000, h) * 0.3; }
    return c.setRGB(clamp(w1, 0, 1), clamp(w3, 0, 1), clamp(0.5 + m * 0.6 + n * 0.25, 0, 1));
  };
}
const SPLAT = {   // slope band for cliffs, roughness [flat, secondary, high, rock], emissive glow of the secondary layer
  terran: { slope: [0.33, 0.58], rough: [0.92, 0.95, 0.55, 0.85], hot: 0 },
  ice: { slope: [0.42, 0.72], rough: [0.6, 0.18, 0.5, 0.8], hot: 0 },
  lava: { slope: [0.3, 0.6], rough: [0.8, 0.7, 0.9, 0.9], hot: 1 },
  dust: { slope: [0.38, 0.66], rough: [0.95, 0.95, 0.95, 0.88], hot: 0 },
  rock: { slope: [0.4, 0.72], rough: [0.95, 0.95, 0.95, 0.88], hot: 0 },
  airless: { slope: [0.4, 0.72], rough: [0.97, 0.97, 0.97, 0.9], hot: 0 },
};
/** Layered ground material: two-scale anti-tiling, triplanar cliffs, detail normals, cloud shadows. */
function splatMaterial(kind, T) {
  const cfg = SPLAT[kind] || SPLAT.rock, hq = Q.splat > 1;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const uni = {
    tL0: { value: T.layers[0] }, tL1: { value: T.layers[1] }, tL2: { value: T.layers[2] }, tL3: { value: T.layers[3] }, tNF: { value: T.nFlat }, tNR: { value: T.nRock },
    uSlope: { value: new THREE.Vector2(...cfg.slope) }, uRough: { value: new THREE.Vector4(...cfg.rough) }, uHot: { value: cfg.hot },
    uCloudShadow: { value: kind === 'airless' ? 0 : 0.42 }, uTime: ATMO.time, uWind: ATMO.wind, uCover: ATMO.cover,
  };
  mat.userData.splat = uni;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = 'varying vec3 vTerrW; varying vec3 vTerrN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nvTerrW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTerrN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = `uniform sampler2D tL0, tL1, tL2, tL3, tNF, tNR; uniform vec2 uSlope, uWind; uniform vec4 uRough; uniform float uHot, uCloudShadow, uTime, uCover;
      varying vec3 vTerrW; varying vec3 vTerrN;
      ${GLSL_NOISE}
      vec3 tri(sampler2D t, vec3 p, vec3 bw, float s) { return texture2D(t, p.zy / s).rgb * bw.x + texture2D(t, p.xz / s).rgb * bw.y + texture2D(t, p.xy / s).rgb * bw.z; }
      ` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 wp = vTerrW, wn = normalize(vTerrN);
        vec3 bw = pow(abs(wn), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        vec2 uvA = wp.xz / 110.0, uvB = wp.xz / 820.0;
        ${hq ? `vec3 c0 = mix(texture2D(tL0, uvA).rgb, texture2D(tL0, uvB).rgb, 0.4);
        vec3 c1 = mix(texture2D(tL1, uvA * 1.3).rgb, texture2D(tL1, uvB).rgb, 0.4);
        vec3 c3 = mix(texture2D(tL3, uvA).rgb, texture2D(tL3, uvB * 0.8).rgb, 0.4);
        vec3 c2 = mix(tri(tL2, wp, bw, 260.0), tri(tL2, wp, bw, 1500.0), 0.35);` : `vec3 c0 = texture2D(tL0, uvA).rgb, c1 = texture2D(tL1, uvA).rgb, c3 = texture2D(tL3, uvA).rgb, c2 = texture2D(tL2, wp.xz / 260.0).rgb;`}
        float macro = texture2D(tL0, wp.xz / 9000.0).g;
        float w1 = vColor.r, w3 = vColor.g;
        float w2 = smoothstep(uSlope.x, uSlope.y, 1.0 - wn.y + (macro - 0.4) * 0.12);
        vec3 col = mix(mix(c0, c1, w1), c3, w3);
        col = mix(col, c2, w2);
        col *= mix(0.72, 1.18, vColor.b);
        float cs = uCloudShadow * smoothstep(1.0 - uCover - 0.05, 1.0 - uCover + 0.3, aFbm(wp.xz / 7000.0 + uWind * uTime * 0.00014, 4));
        col *= 1.0 - cs;
        diffuseColor.rgb *= col;
        vec3 tW = vec3(w1, w2, w3);
        vec3 hotCol = c1;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(mix(uRough.x, uRough.y, tW.x), uRough.z, tW.z), uRough.w, tW.y);')
      .replace('#include <normal_fragment_maps>', `
        vec3 nf = texture2D(tNF, uvA).xyz * 2.0 - 1.0;
        ${hq ? `vec3 nx = texture2D(tNR, wp.zy / 260.0).xyz * 2.0 - 1.0, ny = texture2D(tNR, wp.xz / 260.0).xyz * 2.0 - 1.0, nz = texture2D(tNR, wp.xy / 260.0).xyz * 2.0 - 1.0;
        vec3 rockP = vec3(0.0, nx.y, nx.x) * bw.x + vec3(ny.x, 0.0, ny.y) * bw.y + vec3(nz.x, nz.y, 0.0) * bw.z;` : 'vec3 ny = texture2D(tNR, wp.xz / 260.0).xyz * 2.0 - 1.0; vec3 rockP = vec3(ny.x, 0.0, ny.y);'}
        vec3 nW = normalize(wn + vec3(nf.x, 0.0, nf.y) * 0.9 * (1.0 - tW.y) + rockP * 1.3 * tW.y);
        normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += hotCol * tW.x * uHot * max(hotCol.r - hotCol.g * 1.25, 0.0) * 9.0 * (0.85 + 0.15 * sin(uTime * 2.0 + wp.x * 0.01));`);
  };
  mat.customProgramCacheKey = () => 'splat' + (hq ? 2 : 1);
  return applyAtmo(mat);
}

/** Scrolling ripple normal map for water. */
function waterNormals() {
  const N = 256, T = makeTileNoise(4321), hgt = new Float32Array(N * N), data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) hgt[y * N + x] = T.fbm(x / N, y / N, 8, 4) + T.ridge(x / N, y / N, 4, 3) * 0.5;
  const H = (x, y) => hgt[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 5, dy = (H(x, y + 1) - H(x, y - 1)) * 5, l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    data[i] = (-dx / l * 0.5 + 0.5) * 255; data[i + 1] = (dy / l * 0.5 + 0.5) * 255; data[i + 2] = (1 / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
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
    const N = makeNoise(seed ^ 0x99), color = weightFn(this.prof.kind, this.prof.sea ?? -1e9, N);
    this.group = new THREE.Group();
    const seg = this.seg = { low: 110, med: 160, high: 240, ultra: 320 }[QUALITY_ID] || 150;
    const H = SURF.half, cell = this.cell = (2 * H) / seg;
    this.grid = new Float32Array((seg + 1) * (seg + 1));
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) this.grid[j * (seg + 1) + i] = this.height(-H + i * cell, -H + j * cell);
    const mat = this.mat = splatMaterial(this.prof.kind, groundTextures(this.prof.kind));
    const inner = this.mesh(2 * H, seg, (x, z, i, j) => this.grid[j * (seg + 1) + i], color);
    inner.receiveShadow = true;
    const os = 180, oc = SURF.outer / os;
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
      const em = canvasTex(512, 512, (g, w, h) => {
        const T = makeTileNoise(77), img = g.createImageData(w, h), d = img.data;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const v = T.fbm(x / w, y / h, 6, 5), r = T.ridge(x / w, y / h, 5, 4), crust = Math.max(0, (v - 0.05) * 3), i = (y * w + x) * 4;
          const heat = Math.max(0, 1 - crust) * (0.6 + r * 0.6);
          d[i] = 255 * Math.min(1, heat * 1.2); d[i + 1] = 255 * Math.min(1, heat * heat * 0.75); d[i + 2] = 255 * heat * heat * heat * 0.25; d[i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
      });
      em.wrapS = em.wrapT = THREE.RepeatWrapping; em.repeat.set(60, 60);
      mat = new THREE.MeshStandardMaterial({ color: 0x1a0602, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 2.2, roughness: 0.85 });
      this.lava = mat; this.flow = em;
    } else {
      this.waterN = waterNormals(); this.waterN.repeat.set(200, 200);
      mat = k === 'ice'
        ? new THREE.MeshStandardMaterial({ color: 0xbcd8ec, roughness: 0.12, metalness: 0.05, normalMap: this.waterN, normalScale: new THREE.Vector2(0.15, 0.15) })
        : new THREE.MeshStandardMaterial({ color: 0x0d3150, roughness: 0.04, metalness: 0.15, transparent: true, opacity: 0.9, normalMap: this.waterN, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 1.6 });
      this.water = k !== 'ice' ? mat : null;
    }
    applyAtmo(mat);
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
  update(dt, t) {
    if (this.lava) { this.lava.emissiveIntensity = 2.0 + Math.sin(t * 1.3) * 0.25; this.flow.offset.set(t * 0.002, t * 0.0013); }
    if (this.water) this.waterN.offset.set(t * 0.004, t * 0.0025);
  }
  dispose() {
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { for (const k of ['emissiveMap', 'normalMap']) if (o.material[k]) o.material[k].dispose(); o.material.dispose(); } });
  }
}
