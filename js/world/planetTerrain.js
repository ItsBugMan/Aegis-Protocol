import * as THREE from 'three';
import { makeTileNoise } from '../core/noise.js';
import { Q } from '../core/quality.js';
import { groundTextures } from './groundTextures.js';
import { ATMO, GLSL_NOISE, applyAtmo } from './atmosphere.js';
import { surfaceProfile } from './terrain.js';

/*
 * True-scale planets.
 *
 * The whole globe is one seeded height function on the sphere, evaluated identically in JavaScript
 * (collision, AI, placement) and in GLSL (rendering). Rendering uses geometry clipmaps: concentric rings of
 * grid around the camera, each twice as coarse as the last, out past the true horizon, with heights and
 * normals computed in the vertex shader and morphing between rings.
 *
 * Gameplay runs in a local tangent frame: +Y is "up" at the frame origin, the planet's centre sits at
 * (0, -R, 0). `F` rotates local directions into the planet frame. When the player travels far from the
 * origin, the world re-centres (rebase): everything is rotated about the planet's centre so the frame
 * origin is under the player again. Precision stays high anywhere on the globe.
 *
 * Units: 1 world unit = 8 m.
 */
export const KM = 125;
const LEVELS = 10, CELLS = 64, S0 = 25;     // finest ring: 25 u (200 m) spacing, ±800 u; coarsest reaches ±205 000 u

/* ---------- hashing / value noise, bit-identical in JS and GLSL ---------- */
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function makeH(seed) {
  const s = seed | 0;
  return (x, y, z) => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ s;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
}
const GLSL_HASH = `
uniform uint uSeed;
float pHash(int x, int y, int z) {
  uint h = (uint(x) * 374761393u) ^ (uint(y) * 668265263u) ^ (uint(z) * 1274126177u) ^ uSeed;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967295.0;
}
float pFade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float pN3(vec3 p) {
  vec3 fl = floor(p); ivec3 i = ivec3(fl); vec3 f = p - fl;
  float u = pFade(f.x), v = pFade(f.y), w = pFade(f.z);
  float x00 = mix(pHash(i.x, i.y, i.z), pHash(i.x + 1, i.y, i.z), u), x10 = mix(pHash(i.x, i.y + 1, i.z), pHash(i.x + 1, i.y + 1, i.z), u);
  float x01 = mix(pHash(i.x, i.y, i.z + 1), pHash(i.x + 1, i.y, i.z + 1), u), x11 = mix(pHash(i.x, i.y + 1, i.z + 1), pHash(i.x + 1, i.y + 1, i.z + 1), u);
  return mix(mix(x00, x10, v), mix(x01, x11, v), w) * 2.0 - 1.0;
}
float pFbm(vec3 p, int oct) { float s = 0.0, a = 1.0, f = 1.0, n = 0.0; for (int i = 0; i < 6; i++) { if (i >= oct) break; s += pN3(p * f) * a; n += a; a *= 0.5; f *= 2.02; } return s / n; }
float pRidge(vec3 p, int oct) { float s = 0.0, a = 0.5, f = 1.0, prev = 1.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; float fi = float(i); float r = 1.0 - abs(pN3(vec3(p.x * f + fi * 31.7, p.y * f + fi * 5.3, p.z * f + fi * 11.1))); r *= r; s += r * a * prev; prev = r; a *= 0.5; f *= 2.1; } return s; }
float pSmooth(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float pCraters(vec3 p, float cell) {
  vec3 x = p / cell, fl = floor(x); ivec3 c0 = ivec3(fl); float h = 0.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 c = c0 + ivec3(i, j, k);
    if (pHash(c.x, c.y, c.z + 7000) > 0.55) continue;
    vec3 ctr = vec3(c) + vec3(pHash(c.x, c.y, c.z + 1013), pHash(c.x, c.y, c.z + 2026), pHash(c.x, c.y, c.z + 3039));
    float r = 0.12 + 0.3 * pHash(c.x, c.y, c.z + 4052), d = length(x - ctr) / r, dep = r * cell * 0.22;
    if (d < 1.0) h += (d * d - 1.0) * dep;
    if (d < 1.6) h += exp(-((d - 1.0) * (d - 1.0)) / 0.025) * dep * 0.35;
  }
  return h;
}`;

/** JS mirror of the GLSL height function. kind ∈ terran|ice|lava|dust|rock|airless. */
function heightJS(kind, seed) {
  const h = makeH(seed);
  const n3 = (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = fade(x - xi), v = fade(y - yi), w = fade(z - zi), l = (a, b, t) => a + (b - a) * t;
    const x00 = l(h(xi, yi, zi), h(xi + 1, yi, zi), u), x10 = l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u);
    const x01 = l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), x11 = l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u);
    return l(l(x00, x10, v), l(x01, x11, v), w) * 2 - 1;
  };
  const fbm = (x, y, z, oct) => { let s = 0, a = 1, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += n3(x * f, y * f, z * f) * a; n += a; a *= 0.5; f *= 2.02; } return s / n; };
  const ridge = (x, y, z, oct) => { let s = 0, a = 0.5, f = 1, prev = 1; for (let i = 0; i < oct; i++) { let r = 1 - Math.abs(n3(x * f + i * 31.7, y * f + i * 5.3, z * f + i * 11.1)); r *= r; s += r * a * prev; prev = r; a *= 0.5; f *= 2.1; } return s; };
  const sm = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const craters = (x, y, z, cell) => {
    const X = x / cell, Y = y / cell, Z = z / cell, cx = Math.floor(X), cy = Math.floor(Y), cz = Math.floor(Z); let out = 0;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const a = cx + i, b = cy + j, c = cz + k;
      if (h(a, b, c + 7000) > 0.55) continue;
      const ox = a + h(a, b, c + 1013), oy = b + h(a, b, c + 2026), oz = c + h(a, b, c + 3039);
      const r = 0.12 + 0.3 * h(a, b, c + 4052), d = Math.hypot(X - ox, Y - oy, Z - oz) / r, dep = r * cell * 0.22;
      if (d < 1) out += (d * d - 1) * dep;
      if (d < 1.6) out += Math.exp(-((d - 1) * (d - 1)) / 0.025) * dep * 0.35;
    }
    return out;
  };
  switch (kind) {
    case 'terran': return (x, y, z) => {
      const c = fbm(x / 17000, y / 17000, z / 17000, 4) + fbm(x / 260000, y / 260000, z / 260000, 3) * 0.7 + 0.12;
      return c * 850 + ridge(x / 6500, y / 6500, z / 6500, 5) * 1300 * sm(0.08, 0.45, c) + fbm(x / 1400, y / 1400, z / 1400, 3) * 50;
    };
    case 'ice': return (x, y, z) => fbm(x / 9000, y / 9000, z / 9000, 4) * 420 + ridge(x / 7000, y / 7000, z / 7000, 4) * 1100 + Math.sin(x / 700 + n3(x / 3000, y / 3000, z / 3000) * 3) * 25;
    case 'lava': return (x, y, z) => fbm(x / 8000, y / 8000, z / 8000, 4) * 560 + ridge(x / 5000, y / 5000, z / 5000, 5) * 1200 - 380;
    default: {
      const dust = kind === 'dust';
      return (x, y, z) => {
        let v = fbm(x / 8000, y / 8000, z / 8000, 5) * 650 + ridge(x / 9500, y / 9500, z / 9500, 4) * 800 - 260 + craters(x, y, z, 7000) + craters(x, y, z, 1600) * 0.6;
        if (dust) v -= Math.pow(1 - Math.abs(n3(x / 11000, y / 11000, z / 11000)), 10) * 700;
        return v;
      };
    }
  }
}
const GLSL_BASE = {
  terran: `float c = pFbm(p / 17000.0, 4) + pFbm(p / 260000.0, 3) * 0.7 + 0.12;
    return c * 850.0 + pRidge(p / 6500.0, 5) * 1300.0 * pSmooth(0.08, 0.45, c) + pFbm(p / 1400.0, 3) * 50.0;`,
  ice: `return pFbm(p / 9000.0, 4) * 420.0 + pRidge(p / 7000.0, 4) * 1100.0 + sin(p.x / 700.0 + pN3(p / 3000.0) * 3.0) * 25.0;`,
  lava: `return pFbm(p / 8000.0, 4) * 560.0 + pRidge(p / 5000.0, 5) * 1200.0 - 380.0;`,
  rock: `return pFbm(p / 8000.0, 5) * 650.0 + pRidge(p / 9500.0, 4) * 800.0 - 260.0 + pCraters(p, 7000.0) + pCraters(p, 1600.0) * 0.6;`,
  dust: `float v = pFbm(p / 8000.0, 5) * 650.0 + pRidge(p / 9500.0, 4) * 800.0 - 260.0 + pCraters(p, 7000.0) + pCraters(p, 1600.0) * 0.6;
    return v - pow(1.0 - abs(pN3(p / 11000.0)), 10.0) * 700.0;`,
};
GLSL_BASE.airless = GLSL_BASE.rock;

/** Real planet radius in km: catalogued or estimated from mass and type. */
export function planetRadiusKm(p) {
  const KNOWN = { Earth: 6371, Mars: 3390 };
  if (KNOWN[p.name]) return KNOWN[p.name];
  const r = Math.abs(Math.sin(p.radius * 12.9898 + p.name.length * 78.233)) % 1;   // stable per planet
  if (p.mass) { const rr = Math.pow(Math.max(0.05, p.mass), 0.28) * 6371; return Math.min(14000, Math.max(1800, rr)); }
  return { terran: 5200 + r * 2600, ice: 1800 + r * 3600, lava: 3600 + r * 3800, rock: 2400 + r * 4200 }[p.type] || 4000;
}

/* ---------- clipmap geometry ---------- */
function clipmapGeometry() {
  const pos = [], lvl = [], idx = [], H = CELLS / 2, Q4 = CELLS / 4;
  for (let L = 0; L < LEVELS; L++) {
    const base = pos.length / 3, row = CELLS + 1;
    for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) { pos.push(i - H, 0, j - H); lvl.push(L); }
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
      const gx = i - H, gz = j - H;
      // cells always covered by the finer ring are left out; the band the finer ring may or may not cover
      // (it snaps on a grid half as coarse) is trimmed exactly per pixel in the fragment shader
      if (L > 0 && gx >= -Q4 + 1 && gx + 1 <= Q4 - 1 && gz >= -Q4 + 1 && gz + 1 <= Q4 - 1) continue;
      const a = base + j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLevel', new THREE.Float32BufferAttribute(lvl, 1));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  return g;
}

/** Vertex code computing the clipmap point on the sphere. Defines cmPos, cmNormal, cmP (planet frame), cmH. */
function clipVertex(heightExpr, withNormal) {
  return `
    float sL = uS0 * exp2(aLevel);
    vec2 snapC = floor(uCam / (2.0 * sL)) * 2.0 * sL;
    vec2 g = position.xz;
    vec2 wxz = snapC + g * sL;
    // geomorph: odd vertices slide onto their even neighbours as they near this ring's edge, so the edge
    // matches the next coarser ring vertex-for-vertex (no cracks, no overlap)
    float morphK = smoothstep(0.72, 1.0, max(abs(g.x), abs(g.y)) / (uN * 0.5));
    g -= mod(g, 2.0) * morphK;
    wxz = snapC + g * sL;
    float cmH; vec3 cmP;
    vec3 cmPos = cmPoint(wxz, cmH, cmP);
    vCmXZ = wxz; vLvl = aLevel;
    ${withNormal ? `float h1, h2; vec3 q1, q2;
    float eps = sL * (1.0 + morphK);    // matches the coarser ring's sampling step at the seam: no lighting line
    vec3 pa = cmPoint(wxz + vec2(eps, 0.0), h1, q1), pb = cmPoint(wxz + vec2(0.0, eps), h2, q2);
    vec3 cmNormal = normalize(cross(pb - cmPos, pa - cmPos));` : `vec3 cmNormal = normalize(cmPos + vec3(0.0, uR, 0.0));`}`;
}
function clipPars(heightBody, sea = false) {
  return `
    attribute float aLevel;
    varying vec2 vCmXZ; varying float vLvl;
    uniform vec2 uCam; uniform float uS0, uN, uR, uSea; uniform mat3 uF; uniform vec4 uSite; uniform float uSiteH;
    ${GLSL_HASH}
    float surfH(vec3 p) {
      ${heightBody}
    }
    float groundH(vec3 p) {
      float h = surfH(p);
      if (uSite.w > 0.0) { float d = length(p - uSite.xyz); h = mix(h, uSiteH, pSmooth(uSite.w * 2.6, uSite.w * 1.65, d)); }
      return h;
    }
    // point on the sphere (local frame) above local horizontal position xz; h = height, P = planet-frame direction * R
    vec3 cmPoint(vec2 xz, out float h, out vec3 P) {
      float r2 = dot(xz, xz), len = sqrt(r2 + uR * uR);
      vec3 dl = vec3(xz.x, uR, xz.y) / len;
      P = uF * dl * uR;
      h = ${sea ? 'uSea' : 'max(groundH(P), uSea - 600.0)'};   // the ground keeps its seabed under the water (no shared surface to flicker)
      float A = uR + h;
      float y = h - r2 / (A + sqrt(max(A * A - r2, 0.0)));
      return vec3(xz.x * A / len, y, xz.y * A / len);
    }`;
}

export class PlanetTerrain {
  /**
   * @param planet sector planet def; @param seed; @param site { x, z, r } local (flattened plateau) or null
   */
  constructor(planet, seed, site, renderer) {
    this.planet = planet; this.prof = surfaceProfile(planet); this.kind = this.prof.kind;
    this.R = Math.round(planetRadiusKm(planet) * KM);
    this.seed = seed | 0;
    this.sea = this.prof.sea;
    // initial frame: local origin at a land site of the planet
    this.F = new THREE.Matrix3();
    this.raw = heightJS(this.kind, this.seed);
    this.siteP = null; this.siteH = 0; this.siteR = 0;
    const dir = this.pickSite();
    this.F.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)));
    if (site) {
      const P = this.toPlanet(site.x, site.z);
      this.siteP = P; this.siteR = site.r;
      let ring = 0; for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; ring += this.rawAtLocal(site.x + Math.cos(a) * site.r * 2, site.z + Math.sin(a) * site.r * 2); }
      this.siteH = site.h = Math.max(this.raw(P.x, P.y, P.z), ring / 12 + 40, (this.sea ?? -1e9) + 60);
    }
    this.group = new THREE.Group(); this.group.name = 'planet-terrain';
    this.uniforms = {
      uCam: { value: new THREE.Vector2() }, uS0: { value: S0 }, uN: { value: CELLS }, uR: { value: this.R }, uSea: { value: this.sea ?? -1e9 },
      uF: { value: this.F }, uSeed: { value: this.seed >>> 0 }, uSite: { value: new THREE.Vector4(0, 0, 0, 0) }, uSiteH: { value: this.siteH },
    };
    if (this.siteP) this.uniforms.uSite.value.set(this.siteP.x, this.siteP.y, this.siteP.z, this.siteR);
    const geo = clipmapGeometry();
    this.ground = new THREE.Mesh(geo, this.groundMaterial());
    this.ground.frustumCulled = false; this.ground.receiveShadow = true;
    this.group.add(this.ground);
    if (this.sea !== null) { this.water = new THREE.Mesh(geo, this.seaMaterial()); this.water.frustumCulled = false; this.water.renderOrder = 1; this.group.add(this.water); }
  }
  /** A land site (above sea level) for the settlement / landing zone, deterministic per planet. */
  pickSite() {
    let best = null, bestH = -Infinity; const rnd = makeH(this.seed ^ 0x51e);
    for (let i = 0; i < 24; i++) {
      const lat = (rnd(i, 1, 0) - 0.5) * 1.6, lon = rnd(i, 2, 0) * Math.PI * 2;
      const d = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
      const h = this.raw(d.x * this.R, d.y * this.R, d.z * this.R);
      const score = this.sea === null ? -Math.abs(h - 150) : (h > this.sea + 80 ? 1000 - Math.abs(h - 260) : h);
      if (score > bestH) { bestH = score; best = d; }
    }
    return best;
  }
  /** Planet-frame point (direction × R) under local horizontal position (x, z). */
  toPlanet(x, z, out = new THREE.Vector3()) {
    const len = Math.sqrt(x * x + z * z + this.R * this.R);
    return out.set(x / len, this.R / len, z / len).applyMatrix3(this.F).multiplyScalar(this.R);
  }
  rawAtLocal(x, z) { const P = this.toPlanet(x, z, _p); return this.raw(P.x, P.y, P.z); }
  surfaceHeight(P) {
    let h = this.raw(P.x, P.y, P.z);
    if (this.siteP) { const d = P.distanceTo(this.siteP), t = smooth(this.siteR * 2.6, this.siteR * 1.65, d); if (t > 0) h += (this.siteH - h) * t; }
    return this.sea !== null ? Math.max(h, this.sea) : h;
  }
  /** Ground height h (above the sphere radius) at local (x, z). */
  heightAboveSphere(x, z) { return this.surfaceHeight(this.toPlanet(x, z, _p)); }
  /** Local-frame Y of the ground under (x, z), curvature included. */
  heightAt(x, z) {
    const h = this.heightAboveSphere(x, z), A = this.R + h, r2 = x * x + z * z;
    return h - r2 / (A + Math.sqrt(Math.max(A * A - r2, 0)));
  }
  /** Local-frame Y of a point at altitude `alt` above the sphere radius, at (x, z). */
  sphereY(x, z, alt) { const A = this.R + alt, r2 = x * x + z * z; return alt - r2 / (A + Math.sqrt(Math.max(A * A - r2, 0))); }
  normalAt(x, z, out) {
    const e = 12;
    return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }
  /**
   * Re-centre the frame under local point (x, z). Returns the rotation (Matrix3) and the planet-centre
   * offset C, so callers can move their own objects: p' = Rq * (p + C) - C, v' = Rq * v.
   */
  rebase(x, z) {
    const C = new THREE.Vector3(0, this.R, 0);
    const up = new THREE.Vector3(x, this.R, z).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(0, 1, 0));
    const Rq = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    // P = F (L + C) and L' + C = Rq (L + C)  ⇒  F' = F Rq⁻¹
    const inv = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q.clone().invert()));
    this.F.multiply(inv);
    return { q, Rq, C };
  }
  update(camera, t) {
    this.uniforms.uCam.value.set(camera.position.x, camera.position.z);
    if (this.lava) { this.lava.emissiveIntensity = 2.0 + Math.sin(t * 1.3) * 0.25; }
    if (this.waterN) this.waterN.offset.set(t * 0.004, t * 0.0025);
    if (this.flow) this.flow.offset.set(t * 0.002, t * 0.0013);
  }
  /* ---------- materials ---------- */
  groundMaterial() {
    const cfg = SPLAT[this.kind] || SPLAT.rock, T = groundTextures(this.kind), hq = Q.splat > 1;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    const uni = {
      tL0: { value: T.layers[0] }, tL1: { value: T.layers[1] }, tL2: { value: T.layers[2] }, tL3: { value: T.layers[3] }, tNF: { value: T.nFlat }, tNR: { value: T.nRock },
      uSlope: { value: new THREE.Vector2(...cfg.slope) }, uRough: { value: new THREE.Vector4(...cfg.rough) }, uHot: { value: cfg.hot },
      uCloudShadow: { value: this.kind === 'airless' ? 0 : 0.42 }, uTime: ATMO.time, uWind: ATMO.wind, uCover: ATMO.cover,
    };
    const body = GLSL_BASE[this.kind] || GLSL_BASE.rock, kind = this.kind;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uni, this.uniforms);
      sh.vertexShader = clipPars(body) + `
        varying vec3 vTerrW; varying vec3 vTerrN; varying vec3 vUp;
        float wMix(float a, float b, float t) { return a + (b - a) * clamp(t, 0.0, 1.0); }
        ` + sh.vertexShader
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + clipVertex(body, true))
        .replace('#include <color_vertex>', `#include <color_vertex>
          {
            float slope = 1.0 - dot(cmNormal, normalize(cmPos + vec3(0.0, uR, 0.0)));
            float n = pN3(cmP / 900.0) * 0.5 + pN3(cmP / 210.0) * 0.25, m = pN3(cmP / 4000.0), sea = uSea, hh = cmH, w1 = 0.0, w3 = 0.0;
            ${kind === 'terran' ? 'w1 = max(pSmooth(sea + 70.0, sea + 20.0, hh), clamp((n - 0.3) * 2.0, 0.0, 0.5)); w3 = pSmooth(1250.0, 1500.0, hh + n * 150.0) * (1.0 - pSmooth(0.6, 0.9, slope));'
            : kind === 'ice' ? 'w1 = max(clamp(0.15 + n, 0.0, 0.7), pSmooth(sea + 120.0, sea + 20.0, hh)); w3 = pSmooth(300.0, 900.0, hh + n * 200.0);'
            : kind === 'lava' ? 'w1 = pSmooth(sea + 170.0, sea + 15.0, hh); w3 = clamp((n - 0.15) * 1.5, 0.0, 0.6) * pSmooth(200.0, 700.0, hh);'
            : kind === 'dust' ? 'w1 = clamp(0.5 + n * 1.5 - 0.3, 0.0, 0.8); w3 = pSmooth(300.0, 900.0, hh + n * 300.0) * 0.8;'
            : 'w1 = clamp(0.4 + n * 1.4, 0.0, 0.8); w3 = clamp(n - 0.1, 0.0, 0.5) + pSmooth(400.0, 1000.0, hh) * 0.3;'}
            vColor = vec3(clamp(w1, 0.0, 1.0), clamp(w3, 0.0, 1.0), clamp(0.5 + m * 0.6 + n * 0.25, 0.0, 1.0));
          }`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = cmNormal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = cmPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTerrW = (modelMatrix * vec4(cmPos, 1.0)).xyz; vTerrN = cmNormal; vUp = normalize(cmPos + vec3(0.0, uR, 0.0));');
      sh.fragmentShader = TRIM_PARS + `uniform sampler2D tL0, tL1, tL2, tL3, tNF, tNR; uniform vec2 uSlope, uWind; uniform vec4 uRough; uniform float uHot, uCloudShadow, uTime, uCover;
        varying vec3 vTerrW; varying vec3 vTerrN; varying vec3 vUp;
        ${GLSL_NOISE}
        vec3 tri(sampler2D t, vec3 p, vec3 bw, float s) { return texture2D(t, p.zy / s).rgb * bw.x + texture2D(t, p.xz / s).rgb * bw.y + texture2D(t, p.xy / s).rgb * bw.z; }
        ` + sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>' + TRIM)
        .replace('#include <map_fragment>', `
          vec3 wp = vTerrW, wn = normalize(vTerrN), up = normalize(vUp);
          vec3 bw = pow(abs(wn), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
          vec2 uvA = wp.xz / 110.0, uvB = wp.xz / 820.0;
          ${hq ? `vec3 c0 = mix(texture2D(tL0, uvA).rgb, texture2D(tL0, uvB).rgb, 0.4);
          vec3 c1 = mix(texture2D(tL1, uvA * 1.3).rgb, texture2D(tL1, uvB).rgb, 0.4);
          vec3 c3 = mix(texture2D(tL3, uvA).rgb, texture2D(tL3, uvB * 0.8).rgb, 0.4);
          vec3 c2 = mix(tri(tL2, wp, bw, 260.0), tri(tL2, wp, bw, 1500.0), 0.35);` : 'vec3 c0 = texture2D(tL0, uvA).rgb, c1 = texture2D(tL1, uvA).rgb, c3 = texture2D(tL3, uvA).rgb, c2 = texture2D(tL2, wp.xz / 260.0).rgb;'}
          float macro = texture2D(tL0, wp.xz / 9000.0).g;
          float w1 = vColor.r, w3 = vColor.g;
          float w2 = smoothstep(uSlope.x, uSlope.y, 1.0 - dot(wn, up) + (macro - 0.4) * 0.12);
          vec3 col = mix(mix(c0, c1, w1), c3, w3);
          col = mix(col, c2, w2);
          col *= mix(0.72, 1.18, vColor.b);
          col *= 1.0 - uCloudShadow * smoothstep(1.0 - uCover - 0.05, 1.0 - uCover + 0.3, aFbm(wp.xz / 7000.0 + uWind * uTime * 0.00014, 4));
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
    mat.customProgramCacheKey = () => `planet-${kind}-${hq}`;
    return applyAtmo(mat);
  }
  seaMaterial() {
    const k = this.kind;
    let mat;
    if (k === 'lava') {
      const em = lavaFlowTexture(); em.wrapS = em.wrapT = THREE.RepeatWrapping;
      mat = new THREE.MeshStandardMaterial({ color: 0x1a0602, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 2.2, roughness: 0.85 });
      this.lava = mat; this.flow = em;
    } else {
      this.waterN = waterNormals();
      mat = k === 'ice'
        ? new THREE.MeshStandardMaterial({ color: 0xbcd8ec, roughness: 0.12, metalness: 0.05, normalMap: this.waterN, normalScale: new THREE.Vector2(0.15, 0.15) })
        : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0.12, transparent: true, opacity: 1, depthWrite: false, normalMap: this.waterN, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 1.6 });
    }
    const body = GLSL_BASE[k] || GLSL_BASE.rock, tile = k === 'lava' ? 60.0 : 40.0, ocean = k !== 'lava' && k !== 'ice';
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms, { uTimeW: ATMO.time });
      sh.vertexShader = clipPars(body, true) + '\nvarying float vSeaDepth;\n' + sh.vertexShader
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n${clipVertex(body, false)}
          vSeaDepth = uSea - groundH(cmP);
          #ifdef USE_NORMALMAP
            vNormalMapUv = (normalMapTransform * vec3(wxz / ${tile.toFixed(1)}, 1.0)).xy;
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = (emissiveMapTransform * vec3(wxz / ${tile.toFixed(1)}, 1.0)).xy;
          #endif`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = cmNormal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = cmPos;');
      let fs = trimFragment(sh.fragmentShader);
      if (ocean) fs = `uniform float uTimeW; varying float vSeaDepth;\n${GLSL_NOISE}\n` + fs
        .replace('#include <map_fragment>', `#include <map_fragment>
          // depth-tinted water: clear turquoise shallows over the seabed, deep blue offshore, surf on every shore
          float dep = max(vSeaDepth, 0.0);
          diffuseColor.rgb = mix(vec3(0.04, 0.36, 0.40), vec3(0.02, 0.10, 0.22), smoothstep(0.0, 320.0, dep));
          diffuseColor.a = mix(0.42, 0.95, smoothstep(0.0, 170.0, dep));
          float sn = aFbm(vCmXZ / 55.0 + vec2(uTimeW * 0.04, -uTimeW * 0.03), 3);
          float band = sin(dep * 0.32 - uTimeW * 1.7 + sn * 7.0) * 0.5 + 0.5;
          float foam = smoothstep(16.0, 0.0, dep) * (0.55 + 0.45 * band) + smoothstep(48.0, 8.0, dep) * pow(band, 6.0) * 0.55;
          foam = clamp(foam * smoothstep(0.25, 0.6, sn + 0.3), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.97), foam);
          diffuseColor.a = max(diffuseColor.a, foam);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n          roughnessFactor = mix(roughnessFactor, 0.75, foam);');
      sh.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => `planet-sea-${k}`;
    return applyAtmo(mat);
  }
  dispose() {
    this.ground.geometry.dispose();
    for (const m of [this.ground.material, this.water && this.water.material]) if (m) { if (m.normalMap) m.normalMap.dispose(); if (m.emissiveMap) m.emissiveMap.dispose(); m.dispose(); }
  }
}
/** Fragment code: drop pixels of a ring that lie inside the next finer ring's footprint (exact, per pixel). */
const TRIM_PARS = `uniform vec2 uCam; uniform float uS0, uN; varying vec2 vCmXZ; varying float vLvl;\n`;
const TRIM = `
  {
    float lv = floor(vLvl + 0.5);
    if (lv > 0.5) {
      float sI = uS0 * exp2(lv - 1.0);
      vec2 dI = abs(vCmXZ - floor(uCam / (2.0 * sI)) * 2.0 * sI);
      if (max(dI.x, dI.y) < (uN * 0.5 - 0.25) * sI) discard;   // a quarter-cell lip under the finer ring hides rasterisation hairlines
    }
  }`;
const trimFragment = (fs) => TRIM_PARS + fs.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>' + TRIM);
const _p = new THREE.Vector3();
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const SPLAT = {
  terran: { slope: [0.33, 0.58], rough: [0.92, 0.95, 0.55, 0.85], hot: 0 },
  ice: { slope: [0.42, 0.72], rough: [0.6, 0.18, 0.5, 0.8], hot: 0 },
  lava: { slope: [0.3, 0.6], rough: [0.8, 0.7, 0.9, 0.9], hot: 1 },
  dust: { slope: [0.38, 0.66], rough: [0.95, 0.95, 0.95, 0.88], hot: 0 },
  rock: { slope: [0.4, 0.72], rough: [0.95, 0.95, 0.95, 0.88], hot: 0 },
  airless: { slope: [0.4, 0.72], rough: [0.97, 0.97, 0.97, 0.9], hot: 0 },
};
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
function lavaFlowTexture() {
  const N = 512, T = makeTileNoise(77), data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = T.fbm(x / N, y / N, 6, 5), r = T.ridge(x / N, y / N, 5, 4), crust = Math.max(0, (v - 0.05) * 3), i = (y * N + x) * 4;
    const heat = Math.max(0, 1 - crust) * (0.6 + r * 0.6);
    data[i] = 255 * Math.min(1, heat * 1.2); data[i + 1] = 255 * Math.min(1, heat * heat * 0.75); data[i + 2] = 255 * heat * heat * heat * 0.25; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
  return t;
}
