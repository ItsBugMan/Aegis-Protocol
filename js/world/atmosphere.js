import * as THREE from 'three';
import { canvasTex, mulberry32 } from '../core/utils.js';
import { Q } from '../core/quality.js';

/*
 * Planetary atmosphere: one shared set of uniforms drives
 *   - aerial perspective (height-based fog with sun in-scattering) patched into every lit material
 *   - a scattering sky dome with a procedural cloud deck and sun glare
 *   - billboard cloud banks you can fly through, cloud shadows on the ground (terrain shader)
 *   - weather: rain, snow, blizzards, dust storms, volcanic ash and embers, lightning
 * Off in space (ATMO.on = 0), so ship materials pay almost nothing there.
 */
export const ATMO = {
  on: { value: 0 }, fog: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() },
  density: { value: 1e-4 }, fall: { value: 1 / 1800 }, base: { value: 0 }, time: { value: 0 }, cover: { value: 0.3 },
  wind: { value: new THREE.Vector2(30, 12) }, flash: { value: 0 },
  curve: { value: 0 },          // planet curvature drop per unit² of horizontal distance (1 / 2R); 0 in space
};
/** Meshes are placed on the true sphere now, so the old vertex curvature shortcut stays off. */
const MESH_CURVE = { value: 0 };
/** Visual planet radius for horizon curvature (stylised: the horizon drops away visibly from high altitude). */
export const CURVE_R = 300000;

/* ---------------- aerial perspective on built-in materials ---------------- */
const FOG_PARS = `
uniform float atmoOn; uniform vec3 atmoFog; uniform vec3 atmoSun; uniform vec3 atmoSunCol; uniform float atmoDensity; uniform float atmoFall; uniform float atmoBase; uniform float atmoFlash;
varying vec3 vAtmoW;
vec3 applyAtmo(vec3 col, vec3 wp) {
  vec3 V = wp - cameraPosition; float d = length(V); vec3 dir = V / max(d, 1e-3);
  float h0 = max(cameraPosition.y - atmoBase, 0.0), fy = dir.y * d * atmoFall;
  float integ = abs(fy) > 1e-4 ? (1.0 - exp(-fy)) / fy : 1.0;
  float f = 1.0 - exp(-atmoDensity * exp(-h0 * atmoFall) * d * max(integ, 0.0));
  float s = max(dot(dir, atmoSun), 0.0);
  vec3 fc = atmoFog * (1.0 + atmoFlash * 2.0) + atmoSunCol * (pow(s, 6.0) * 0.45 + pow(s, 40.0) * 0.7);
  return mix(col, fc, clamp(f, 0.0, 1.0) * atmoOn);
}`;
const VERT_W = `
#ifdef USE_INSTANCING
  vec4 atmoWP = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
#else
  vec4 atmoWP = modelMatrix * vec4(transformed, 1.0);
#endif
  vAtmoW = atmoWP.xyz;
  if (atmoCurve > 0.0) { vec2 atmoD = atmoWP.xz - cameraPosition.xz; atmoWP.y -= dot(atmoD, atmoD) * atmoCurve; gl_Position = projectionMatrix * viewMatrix * atmoWP; }`;

/** Patch a built-in material so it fades into the planet's atmosphere with distance. Chains with existing hooks. */
export function applyAtmo(mat) {
  if (mat.userData.atmo) return mat;
  mat.userData.atmo = true;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, { atmoCurve: MESH_CURVE, atmoOn: ATMO.on, atmoFog: ATMO.fog, atmoSun: ATMO.sun, atmoSunCol: ATMO.sunCol, atmoDensity: ATMO.density, atmoFall: ATMO.fall, atmoBase: ATMO.base, atmoFlash: ATMO.flash });
    sh.vertexShader = 'varying vec3 vAtmoW;\nuniform float atmoCurve;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_W);
    sh.fragmentShader = FOG_PARS + '\n' + sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = applyAtmo(gl_FragColor.rgb, vAtmoW);');
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|atmo';
  return mat;
}

/* ---------------- GLSL noise shared by sky, clouds and ground ---------------- */
export const GLSL_NOISE = `
float aHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float aNoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), u.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), u.x), u.y); }
float aFbm(vec2 p, int oct){ float s = 0.0, a = 0.5; for (int i = 0; i < 7; i++) { if (i >= oct) break; s += a * aNoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s; }`;

/* ---------------- palettes and weather ---------------- */
const lin = (h) => new THREE.Color(h);
const PAL = {
  terran: { zenith: 0x1d58b8, horizon: 0x9cc4ec, haze: 0xb7cfe6, sun: 0xfff1dc, cloudLit: 0xffffff, cloudShade: 0x8a98ac, fog: 0xa9c3df, density: 1.1e-4 },
  ice: { zenith: 0x3a6ea6, horizon: 0xcfe2f2, haze: 0xe0ebf5, sun: 0xf4f8ff, cloudLit: 0xffffff, cloudShade: 0xa4b4c6, fog: 0xd6e4f0, density: 1.4e-4 },
  dust: { zenith: 0x6a4a34, horizon: 0xd9aa7a, haze: 0xcf9f72, sun: 0xffe0b8, cloudLit: 0xf2d2b0, cloudShade: 0x9a6a4a, fog: 0xc9956a, density: 1.5e-4 },
  rock: { zenith: 0x2a4266, horizon: 0x93a9c2, haze: 0xa2b4c6, sun: 0xfff0e0, cloudLit: 0xf2f4f8, cloudShade: 0x7e8a9a, fog: 0x9fb2c6, density: 1.0e-4 },
  lava: { zenith: 0x1a0805, horizon: 0x8a3416, haze: 0x5e2412, sun: 0xffb080, cloudLit: 0x6a4a40, cloudShade: 0x1e1210, fog: 0x4a1e10, density: 2.4e-4 },
};
/** Weather presets: cover, fog multiplier, sun/sky light multipliers, particles, lightning. */
export const WEATHER = {
  clear: { name: 'CLEAR', cover: 0.22, fog: 0.8, sun: 1, sky: 1, banks: 0.5 },
  cloudy: { name: 'SCATTERED CLOUDS', cover: 0.45, fog: 1, sun: 0.95, sky: 1, banks: 1 },
  overcast: { name: 'OVERCAST', cover: 0.8, fog: 1.5, sun: 0.45, sky: 0.85, banks: 1.2, dim: 0.75 },
  rain: { name: 'RAIN', cover: 0.88, fog: 2.2, sun: 0.35, sky: 0.7, banks: 1.3, dim: 0.6, fx: 'rain' },
  storm: { name: 'THUNDERSTORM', cover: 0.96, fog: 3, sun: 0.22, sky: 0.55, banks: 1.4, dim: 0.42, fx: 'rain', heavy: true, lightning: true },
  snow: { name: 'SNOWFALL', cover: 0.85, fog: 2.4, sun: 0.45, sky: 0.85, banks: 1.2, dim: 0.8, fx: 'snow' },
  blizzard: { name: 'BLIZZARD', cover: 0.97, fog: 4.2, sun: 0.3, sky: 0.8, banks: 0.8, dim: 0.85, fx: 'snow', heavy: true },
  hazy: { name: 'HAZE', cover: 0.18, fog: 1.4, sun: 0.9, sky: 1, banks: 0.4 },
  duststorm: { name: 'DUST STORM', cover: 0.6, fog: 4.8, sun: 0.45, sky: 0.9, banks: 0.6, dim: 0.85, fx: 'dust', heavy: true },
  ash: { name: 'ASHFALL', cover: 0.75, fog: 1.3, sun: 0.5, sky: 0.8, banks: 1.2, dim: 0.7, fx: 'ash' },
  ashstorm: { name: 'VOLCANIC STORM', cover: 0.95, fog: 2, sun: 0.3, sky: 0.7, banks: 1.4, dim: 0.5, fx: 'ash', heavy: true, lightning: true },
  none: { name: 'NO ATMOSPHERE', cover: 0, fog: 0, sun: 1, sky: 1, banks: 0 },
};
const CHOICES = {
  terran: [['clear', 3], ['cloudy', 3], ['overcast', 2], ['rain', 2], ['storm', 2]],
  ice: [['clear', 2], ['cloudy', 2], ['snow', 3], ['blizzard', 2]],
  dust: [['hazy', 3], ['clear', 1], ['duststorm', 3]],
  rock: [['hazy', 3], ['cloudy', 2], ['overcast', 2]],
  lava: [['ash', 3], ['ashstorm', 2]],
  airless: [['none', 1]],
};
export function pickWeather(kind, R = Math.random) {
  const list = CHOICES[kind] || CHOICES.rock, tot = list.reduce((a, [, w]) => a + w, 0);
  let r = R() * tot; for (const [id, w] of list) { if ((r -= w) <= 0) return id; } return list[0][0];
}

/* ---------------- sky dome ---------------- */
function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSun: ATMO.sun, uSunCol: ATMO.sunCol, uTime: ATMO.time, uCover: ATMO.cover, uFlash: ATMO.flash, uWind: ATMO.wind,
      uCurve: ATMO.curve, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
      uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() }, uSkyMul: { value: 1 }, uClouds: { value: 1 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: GLSL_NOISE + `
      uniform vec3 uSun, uSunCol, uZenith, uHorizon, uHaze, uCloudLit, uCloudShade; uniform vec2 uWind;
      uniform float uTime, uCover, uFlash, uSkyMul, uClouds, uCurve; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float y = d.y, sd = max(dot(d, uSun), 0.0);
        vec3 sky = mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.45));
        sky = mix(sky, uHaze, smoothstep(0.03, -0.14, y));
        float glow = 0.4 + 0.6 * exp(-max(y, 0.0) * 5.0);
        sky += uSunCol * (pow(sd, 6.0) * 0.32 + pow(sd, 60.0) * 0.55) * glow * (1.0 - uCover * 0.5);
        sky += uSunCol * exp(-abs(y) * 16.0) * pow(sd, 2.0) * 0.22;
        sky *= uSkyMul;
        sky += uSunCol * smoothstep(0.99955, 0.99975, sd) * (1.0 - uCover * 0.9) * 24.0;
        if (uClouds > 0.5 && y > -0.02 && cameraPosition.y < 3200.0) {
          vec2 p = d.xz / (y + 0.08) * 0.8 + uWind * uTime * 0.00004;
          float n = aFbm(p * 1.4, 6), n2 = aFbm(p * 1.4 + uSun.xz * 0.08, 4);
          float c = smoothstep(1.0 - uCover - 0.1, 1.0 - uCover + 0.28, n);
          float lit = clamp(0.5 + (n - n2) * 6.0, 0.0, 1.0);
          vec3 cc = mix(uCloudShade, uCloudLit, lit) * uSkyMul + uSunCol * pow(sd, 5.0) * 0.6 * (1.0 - c * 0.6);
          sky = mix(sky, cc, c * smoothstep(-0.02, 0.16, y) * 0.96);
        }
        sky += vec3(0.75, 0.8, 1.0) * uFlash * 1.5;
        // high altitude: the sky goes black above a thin glowing limb that drops below the horizon
        float alt = cameraPosition.y, spaceK = smoothstep(2500.0, 11000.0, alt);
        if (spaceK > 0.0 && uCurve > 0.0) {
          float dip = -sqrt(4.0 * max(alt, 0.0) * uCurve);          // true horizon dip for the curved ground
          float band = exp(-abs(y - dip) * 22.0), line = exp(-abs(y - dip) * 140.0);
          vec3 space = uHorizon * band * 1.2 + mix(uHorizon, vec3(1.0), 0.5) * line * 0.8 + uZenith * 0.05 * exp(-max(y - dip, 0.0) * 6.0);
          space += uSunCol * (pow(sd, 400.0) * 3.0 + pow(sd, 30.0) * 0.08);
          space += uSunCol * smoothstep(0.99955, 0.99975, sd) * 24.0;
          sky = mix(sky, space, spaceK);
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true,
  });
}

/* ---------------- cloud banks ---------------- */
function puffTexture() {
  return canvasTex(256, 256, (g) => {
    const R = mulberry32(4242);
    g.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const a = R() * 6.28, d = Math.pow(R(), 0.7) * 70, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.7, r = 22 + R() * 44;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(255,255,255,${0.16 + R() * 0.14})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}
function cloudMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tPuff: { value: tex }, uCurve: ATMO.curve, uSun: ATMO.sun, uSunCol: ATMO.sunCol, uFog: ATMO.fog, uTime: ATMO.time, uWind: ATMO.wind, uFlash: ATMO.flash,
      uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uOpacity: { value: 0.8 }, uFar: { value: 30000 },
    },
    vertexShader: `uniform float uTime, uCurve; uniform vec2 uWind; varying vec2 vUv; varying float vDepth; varying float vSeed; varying vec3 vW;
      void main(){
        vec3 c = instanceMatrix[3].xyz; float sc = length(instanceMatrix[0].xyz); vSeed = instanceMatrix[1].x;
        c.xz = mod(c.xz + uWind * uTime * 0.6 - cameraPosition.xz + 21000.0, 42000.0) - 21000.0 + cameraPosition.xz;
        vec2 cd = c.xz - cameraPosition.xz; c.y -= dot(cd, cd) * uCurve;
        vW = c;
        vec4 mv = modelViewMatrix * vec4(c, 1.0);
        float rot = vSeed * 6.283; vec2 o = position.xy * sc; o = vec2(o.x * cos(rot) - o.y * sin(rot), o.x * sin(rot) + o.y * cos(rot));
        mv.xy += o * vec2(1.0, 0.62);
        vDepth = -mv.z; vUv = uv; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform sampler2D tPuff; uniform vec3 uSun, uSunCol, uFog, uLit, uShade; uniform float uOpacity, uFar, uFlash;
      varying vec2 vUv; varying float vDepth; varying float vSeed; varying vec3 vW;
      void main(){
        float a = texture2D(tPuff, vUv).a;
        vec3 V = normalize(vW - cameraPosition);
        float top = clamp(vUv.y * 1.2 - 0.1, 0.0, 1.0), back = pow(max(dot(V, uSun), 0.0), 4.0);
        vec3 col = mix(uShade, uLit, top * 0.8 + 0.2) + uSunCol * back * 0.6 * (1.0 - a);
        col += vec3(0.7, 0.75, 1.0) * uFlash * 1.5;
        float near = smoothstep(120.0, 900.0, vDepth), far = 1.0 - smoothstep(uFar * 0.55, uFar, vDepth);
        col = mix(col, uFog, smoothstep(uFar * 0.15, uFar, vDepth) * 0.8);
        gl_FragColor = vec4(col, a * uOpacity * near * far);
        if (gl_FragColor.a < 0.004) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
}

/* ---------------- weather particles ---------------- */
const FX = {
  rain: { lines: true, box: 900, vel: [0, -900, 0], len: 0.045, color: [0.65, 0.72, 0.82], alpha: 0.35, size: 1 },
  snow: { lines: false, box: 700, vel: [0, -45, 0], sway: 18, color: [1, 1, 1], alpha: 0.9, size: 2.6 },
  dust: { lines: true, box: 900, vel: [0, -8, 0], len: 0.08, wind: 9, color: [0.85, 0.6, 0.4], alpha: 0.28, size: 1 },
  ash: { lines: false, box: 800, vel: [0, -20, 0], sway: 10, color: [0.35, 0.32, 0.3], alpha: 0.8, size: 2.2, embers: true },
};
function weatherObject(type, count, heavy) {
  const f = FX[type], n = Math.round(count * (heavy ? 1.6 : 1)), pos = new Float32Array(n * 3), seed = new Float32Array(n);
  const R = mulberry32(99 + type.length);
  for (let i = 0; i < n; i++) { pos[i * 3] = R() * f.box; pos[i * 3 + 1] = R() * f.box; pos[i * 3 + 2] = R() * f.box; seed[i] = R(); }
  const geo = new THREE.BufferGeometry();
  const uniforms = {
    uCam: { value: new THREE.Vector3() }, uTime: ATMO.time, uWind: ATMO.wind, uBox: { value: f.box }, uFlash: ATMO.flash,
    uVel: { value: new THREE.Vector3(...f.vel) }, uLen: { value: f.len || 0 }, uSway: { value: f.sway || 0 }, uWindK: { value: f.wind || 1 },
    uColor: { value: new THREE.Color(...f.color) }, uAlpha: { value: f.alpha * (heavy ? 1.2 : 1) }, uSize: { value: f.size }, uPR: { value: Math.min(devicePixelRatio, Q.pixelRatio) },
    uEmber: { value: f.embers ? 1 : 0 },
  };
  const vs = `attribute float aSeed; attribute float aEnd; uniform vec3 uCam, uVel; uniform vec2 uWind; uniform float uTime, uBox, uLen, uSway, uWindK, uSize, uPR, uEmber;
    varying float vA; varying float vEmber;
    void main(){
      vec3 vel = uVel + vec3(uWind.x, 0.0, uWind.y) * uWindK * 0.35;
      float ember = uEmber * step(0.82, aSeed); vEmber = ember;
      if (ember > 0.5) vel = vec3(uWind.x * 0.2, 35.0 + aSeed * 30.0, uWind.y * 0.2);
      vec3 p = position + vel * uTime + vec3(sin(uTime * 0.9 + aSeed * 40.0), 0.0, cos(uTime * 0.7 + aSeed * 31.0)) * uSway;
      p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
      p -= vel * uLen * aEnd;
      vec4 mv = modelViewMatrix * vec4(p, 1.0); float d = length(mv.xyz);
      vA = smoothstep(uBox * 0.5, uBox * 0.15, d) * smoothstep(4.0, 30.0, d);
      gl_Position = projectionMatrix * mv; gl_PointSize = max(1.0, uSize * uPR * 260.0 / max(d, 1.0)) * (1.0 - ember * 0.35);
    }`;
  const fs = `uniform vec3 uColor; uniform float uAlpha, uFlash; varying float vA; varying float vEmber;
    void main(){
      vec3 c = mix(uColor, vec3(4.0, 1.6, 0.4), vEmber) + uFlash * 0.6;
      ${f.lines ? 'float m = 1.0;' : 'vec2 q = gl_PointCoord - 0.5; float m = 1.0 - smoothstep(0.2, 0.5, length(q));'}
      gl_FragColor = vec4(c, vA * uAlpha * m * (vEmber > 0.5 ? 1.0 : 1.0));
    }`;
  let obj;
  if (f.lines) {
    const lp = new Float32Array(n * 6), le = new Float32Array(n * 2), ls = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { lp.set(pos.subarray(i * 3, i * 3 + 3), i * 6); lp.set(pos.subarray(i * 3, i * 3 + 3), i * 6 + 3); le[i * 2 + 1] = 1; ls[i * 2] = ls[i * 2 + 1] = seed[i]; }
    geo.setAttribute('position', new THREE.BufferAttribute(lp, 3)); geo.setAttribute('aEnd', new THREE.BufferAttribute(le, 1)); geo.setAttribute('aSeed', new THREE.BufferAttribute(ls, 1));
    obj = new THREE.LineSegments(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false }));
  } else {
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aEnd', new THREE.BufferAttribute(new Float32Array(n), 1)); geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    obj = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: f.embers ? THREE.AdditiveBlending : THREE.NormalBlending }));
  }
  obj.frustumCulled = false; obj.renderOrder = 6;
  return { obj, uniforms };
}

/* ---------------- the atmosphere controller ---------------- */
export class Atmosphere {
  /**
   * @param kind   'terran' | 'ice' | 'dust' | 'rock' | 'lava' | 'airless'
   * @param weather id from WEATHER
   * @param light  { sun, hemi, fill } scene lights (dimmed / flashed by the weather)
   */
  constructor(scene, kind, weather, light, sunDir, seed) {
    this.scene = scene; this.kind = kind; this.w = WEATHER[weather] || WEATHER.clear; this.weather = weather; this.light = light;
    this.group = new THREE.Group(); this.group.name = 'atmosphere';
    this.flashT = 0; this.nextBolt = 6 + Math.random() * 8; this.bolts = [];
    const airless = kind === 'airless';
    ATMO.on.value = airless ? 0 : 1;
    ATMO.sun.value.copy(sunDir);
    ATMO.flash.value = 0; ATMO.cover.value = this.w.cover; ATMO.curve.value = 1 / (2 * CURVE_R);
    const R = mulberry32(seed ^ 0x5ca7);
    const a = R() * 6.28, ws = (this.w.heavy ? 120 : 40) * (0.6 + R() * 0.8);
    ATMO.wind.value.set(Math.cos(a) * ws, Math.sin(a) * ws);
    if (airless) return;
    const P = PAL[kind] || PAL.rock;
    const dim = this.w.dim || 1;
    ATMO.fog.value.set(P.fog).multiplyScalar(dim);
    ATMO.sunCol.value.set(P.sun).multiplyScalar(this.w.sun * 1.4);
    ATMO.density.value = P.density * this.w.fog;
    ATMO.fall.value = 1 / 1800; ATMO.base.value = 0;
    // sky
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMaterial());
    const u = this.sky.material.uniforms;
    u.uZenith.value.set(P.zenith).multiplyScalar(dim); u.uHorizon.value.set(P.horizon).multiplyScalar(dim); u.uHaze.value.set(P.haze).multiplyScalar(dim);
    u.uCloudLit.value.set(P.cloudLit); u.uCloudShade.value.set(P.cloudShade); u.uSkyMul.value = this.w.sky;
    this.sky.scale.setScalar(90000); this.sky.frustumCulled = false; this.sky.renderOrder = 1000;   // after opaque geometry: early depth rejection skips covered pixels
    this.group.add(this.sky);
    // cloud banks
    const banks = Math.round(Q.clouds * this.w.banks);
    if (banks > 0) {
      this.puff = puffTexture();
      const mat = cloudMaterial(this.puff);
      mat.uniforms.uLit.value.set(P.cloudLit).multiplyScalar(this.w.sun > 0.6 ? 1.15 : 0.85); mat.uniforms.uShade.value.set(P.cloudShade).multiplyScalar(dim);
      mat.uniforms.uOpacity.value = this.w.heavy ? 0.85 : 0.7;
      mat.uniforms.uFar.value = Math.min(36000, 3.2 / Math.max(ATMO.density.value, 1e-5));
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, banks);
      const m = new THREE.Matrix4(), baseAlt = kind === 'lava' ? 2200 : 1700 + R() * 600;
      let i = 0;
      while (i < banks) {
        const cx = (R() - 0.5) * 42000, cz = (R() - 0.5) * 42000, cy = baseAlt + R() * 900, k = 5 + ((R() * 9) | 0);
        for (let j = 0; j < k && i < banks; j++, i++) {
          const s = 700 + R() * 1300;
          m.makeScale(s, s, s); m.elements[4] = R();
          m.setPosition(cx + (R() - 0.5) * 2200, cy + (R() - 0.5) * 300 + (j % 3) * 80, cz + (R() - 0.5) * 1400);
          inst.setMatrixAt(i, m);
        }
      }
      inst.frustumCulled = false; inst.renderOrder = 5;
      this.clouds = inst; this.group.add(inst);
    }
    // particles
    if (this.w.fx) { this.fx = weatherObject(this.w.fx, Q.weather, this.w.heavy); this.group.add(this.fx.obj); }
    // light levels
    this.baseSun = light.sun.intensity * this.w.sun; this.baseHemi = light.hemi.intensity * (this.w.dim ? 0.9 + (1 - this.w.dim) * 0.4 : 1);
    light.sun.intensity = this.baseSun; light.hemi.intensity = this.baseHemi;
    light.sun.color.set(P.sun);
    scene.add(this.group);
  }
  /** A small dome-only scene for baking the environment map. */
  envScene() {
    if (!this.sky) return null;
    const s = new THREE.Scene(), m = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.sky.material);
    m.material.uniforms.uTime.value = 0;
    s.add(m); return s;
  }
  lightning(pos) {
    // a jagged bolt from the cloud base to the ground
    const pts = [], top = new THREE.Vector3(pos.x, 2100, pos.z);
    let p = top.clone(); pts.push(p.clone());
    while (p.y > pos.y) { p = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 220, -120 - Math.random() * 160, (Math.random() - 0.5) * 220)); pts.push(p.clone().setY(Math.max(p.y, pos.y))); }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(6, 6.5, 8), transparent: true, depthWrite: false }));
    line.frustumCulled = false; this.group.add(line); this.bolts.push({ line, t: 0.22 });
    this.flashT = 0.5;
  }
  update(dt, t, camera, groundAt) {
    ATMO.time.value = t;
    if (this.sky) this.sky.position.copy(camera.position);
    if (this.fx) this.fx.uniforms.uCam.value.copy(camera.position);
    // lightning
    if (this.w.lightning) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 4 + Math.random() * 10;
        const a = Math.random() * 6.28, d = 2500 + Math.random() * 12000;
        const x = camera.position.x + Math.cos(a) * d, z = camera.position.z + Math.sin(a) * d;
        this.lightning(new THREE.Vector3(x, groundAt ? groundAt(x, z) : 0, z));
        this.onThunder && this.onThunder(d);
      }
    }
    this.flashT = Math.max(0, this.flashT - dt);
    const f = this.flashT > 0 ? Math.max(0, Math.sin(this.flashT * 40)) * this.flashT * 2 : 0;
    ATMO.flash.value = f;
    if (this.light && this.baseHemi) this.light.hemi.intensity = this.baseHemi + f * 3;
    for (const b of this.bolts) { b.t -= dt; b.line.material.opacity = Math.max(0, b.t / 0.22) * (0.6 + Math.random() * 0.4); }
    this.bolts = this.bolts.filter((b) => { if (b.t > 0) return true; this.group.remove(b.line); b.line.geometry.dispose(); b.line.material.dispose(); return false; });
  }
  dispose() {
    ATMO.on.value = 0; ATMO.flash.value = 0; ATMO.curve.value = 0;
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    if (this.puff) this.puff.dispose();
  }
}
