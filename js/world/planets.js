import * as THREE from 'three';
import { clamp, lerp, canvasTex, mulberry32 } from '../core/utils.js';
import { makeNoise } from '../core/noise.js';
import { Q } from '../core/quality.js';

/** Planet texture scale: 1 (low) → 2 (med/high/ultra) for per-pixel maps, up to 4 for canvas-drawn ones. */
const PT = Math.min(2, Q.planetTex), PTC = Q.planetTex;

/** Tangent-space normal map from a greyscale canvas (Sobel, wraps horizontally). */
function normalFromCanvas(c, strength) {
  const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data;
  return canvasTex(w, h, (g) => {
    const img = g.createImageData(w, h), d = img.data, H = (x, y) => src[((Math.min(h - 1, Math.max(0, y))) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = H(x + 1, y) - H(x - 1, y), dy = H(x, y + 1) - H(x, y - 1);
      const nx = -dx * strength, ny = dy * strength, l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
      d[i] = (nx / l * 0.5 + 0.5) * 255; d[i + 1] = (ny / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
}

const PALETTES = {
  amber: [[0, [120, 85, 65]], [0.15, [205, 165, 120]], [0.3, [160, 100, 70]], [0.45, [232, 208, 168]], [0.55, [190, 140, 100]], [0.7, [150, 110, 90]], [0.85, [214, 172, 122]], [1, [110, 80, 64]]],
  storm: [[0, [70, 40, 110]], [0.18, [150, 80, 160]], [0.32, [230, 150, 110]], [0.45, [110, 60, 150]], [0.58, [240, 190, 150]], [0.72, [130, 70, 140]], [0.86, [200, 110, 120]], [1, [60, 30, 90]]],
  ice: [[0, [170, 200, 225]], [0.2, [215, 232, 245]], [0.4, [150, 185, 215]], [0.55, [230, 240, 250]], [0.7, [175, 205, 230]], [0.85, [205, 225, 242]], [1, [160, 190, 220]]],
  pale: [[0, [190, 200, 210]], [0.5, [230, 235, 240]], [1, [170, 180, 195]]],
};

function palAt(pal, t) {
  t = clamp(t, 0, 1);
  for (let i = 1; i < pal.length; i++) if (t <= pal[i][0]) {
    const a = pal[i - 1], b = pal[i], k = (t - a[0]) / (b[0] - a[0]);
    return [lerp(a[1][0], b[1][0], k), lerp(a[1][1], b[1][1], k), lerp(a[1][2], b[1][2], k)];
  }
  return pal[pal.length - 1][1];
}

/** Banded gas / ice giant texture. */
function bandedTexture(palette, R, storms = 1, contrast = 0.14) {
  const pal = PALETTES[palette] || PALETTES.amber;
  const p1 = R() * 6, p2 = R() * 6;
  const spots = Array.from({ length: storms }, () => ({ u: R(), v: 0.3 + R() * 0.4, s: 0.6 + R() * 0.8 }));
  return canvasTex(1024 * PT, 512 * PT, (g, w, h) => {
    const img = g.createImageData(w, h), d = img.data, TAU = Math.PI * 2;
    for (let y = 0; y < h; y++) {
      const lat = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const sw = Math.sin(u * TAU * 2 + lat * 9 + p2) * Math.sin(lat * 60 + p1);
        const t = lat + Math.sin(u * TAU * 3 + lat * 22 + p1) * 0.012 + Math.sin(u * TAU * 7 + lat * 47 + p2) * 0.006 + Math.sin(u * TAU * 13 - lat * 90) * 0.003
          + Math.sin(u * TAU * 29 + lat * 180 + sw * 3) * 0.0016 + Math.sin(u * TAU * 61 - lat * 300 + p1) * 0.0007 + sw * 0.004;
        const c = palAt(pal, t), f = 1 - contrast + contrast * Math.sin(t * 140) * Math.sin(t * 37 + 1);
        let st = 0;
        for (const sp of spots) {
          let du = u - sp.u; du -= Math.round(du);
          const dx = du * 2.2 / sp.s, dy = (lat - sp.v) * 6 / sp.s, sd = dx * dx + dy * dy;
          if (sd < 1) st = Math.max(st, (1 - sd) * 0.6);
        }
        const i = (y * w + x) * 4;
        d[i] = clamp(c[0] * f + st * 70, 0, 255); d[i + 1] = clamp(c[1] * f - st * 20, 0, 255); d[i + 2] = clamp(c[2] * f - st * 30, 0, 255); d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

/** Cratered rock: albedo + relief normal map from the same crater field. */
function rockTextures(palette, R, warm = false) {
  const W = 1024 * PTC, H = W / 2, k = W / 512;
  const base = warm ? [176, 104, 66] : palette === 'dark' ? [72, 64, 58] : [138, 133, 128];
  const craters = Array.from({ length: 1400 }, () => ({ x: R() * W, y: H * 0.04 + R() * H * 0.92, r: (Math.pow(R(), 6) * 20 + 0.7) * k, t: R() }));
  const blots = Array.from({ length: 1600 }, () => ({ x: R() * W, y: R() * H, r: (4 + R() * 40) * k, v: R() < 0.5 ? -1 : 1, a: R() }));
  const draw = (g, albedo) => {
    g.fillStyle = albedo ? `rgb(${base})` : 'rgb(128,128,128)'; g.fillRect(0, 0, W, H);
    if (albedo) for (const b of blots) {         // mottled maria and highlands (colour only; hard edges would show in the relief)
      const gr = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      gr.addColorStop(0, `rgba(${b.v < 0 ? '30,27,25' : '210,205,198'},${0.05 + b.a * 0.08})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    }
    for (const c of craters) for (const ox of [-W, 0, W]) {
      const x = c.x + ox; if (x < -c.r * 2 || x > W + c.r * 2) continue;
      const gr = g.createRadialGradient(x, c.y, 0, x, c.y, c.r * 1.25);
      if (albedo) { gr.addColorStop(0, `rgba(28,25,22,${0.1 + c.t * 0.12})`); gr.addColorStop(0.7, 'rgba(40,36,32,0.05)'); gr.addColorStop(0.9, `rgba(225,220,212,${0.04 + c.t * 0.06})`); gr.addColorStop(1, 'rgba(200,195,190,0)'); }
      else { gr.addColorStop(0, 'rgba(70,70,70,.6)'); gr.addColorStop(0.8, 'rgba(100,100,100,.35)'); gr.addColorStop(0.88, 'rgba(200,200,200,.5)'); gr.addColorStop(1, 'rgba(128,128,128,0)'); }
      g.fillStyle = gr; g.fillRect(x - c.r * 1.3, c.y - c.r * 1.3, c.r * 2.6, c.r * 2.6);
    }
  };
  const map = canvasTex(W, H, (g) => draw(g, true));
  const hc = document.createElement('canvas'); hc.width = W; hc.height = H; draw(hc.getContext('2d'), false);
  return { map, normal: normalFromCanvas(hc, 1.4) };
}

/** Molten world: dark crust colour map + glowing crack emissive map. */
function lavaTextures(R) {
  const cracks = [];
  for (let i = 0; i < 90; i++) {
    let x = R() * 1024, y = 40 + R() * 432; const pts = [[x, y]];
    for (let k = 0; k < 12; k++) { x += (R() - 0.5) * 60; y += (R() - 0.5) * 30; pts.push([x, y]); }
    cracks.push({ pts, w: 1 + R() * 3 });
  }
  const draw = (g, stroke, fill) => {
    g.fillStyle = fill; g.fillRect(0, 0, 1024, 512);
    for (const c of cracks) {
      g.strokeStyle = stroke; g.lineWidth = c.w; g.beginPath();
      c.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    }
  };
  const S = PTC;
  const map = canvasTex(1024 * S, 512 * S, (g) => {
    g.scale(S, S);
    draw(g, '#ff8a2a', '#2a1a14');
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '10,6,4' : '80,50,36'},${0.15 + R() * 0.2})`; g.beginPath(); g.arc(R() * 1024, R() * 512, 2 + R() * 20, 0, 7); g.fill(); }
  });
  const emissive = canvasTex(1024 * S, 512 * S, (g) => {
    g.scale(S, S);
    draw(g, '#ff6a10', '#000000');
    g.filter = 'blur(3px)'; g.globalAlpha = 0.6; g.drawImage(g.canvas, 0, 0); g.filter = 'none'; g.globalAlpha = 1;
  });
  return { map, emissive };
}

/** Sphere direction for an equirect pixel, matching THREE.SphereGeometry's UV layout (seamless 3D noise). */
function sphereDir(u, v) {
  const phi = u * Math.PI * 2, th = v * Math.PI;
  return [-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th)];
}
const seedOf = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Ocean world with continents, deserts, forests and ice caps. Returns { map, land(u,v) }. */
function terranTextures(name) {
  const N = makeNoise(seedOf(name)), W = 512 * PT, H = 256 * PT, land = new Uint8Array(W * H), elev = new Uint8ClampedArray(W * H);
  const map = canvasTex(W, H, (g) => {
    const img = g.createImageData(W, H), d = img.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [a, b, c] = sphereDir(x / W, y / H), lat = Math.abs(b);
      const e = N.fbm3(a * 1.6, b * 1.6, c * 1.6, 5) + 0.06, m = N.fbm3(a * 3 + 9, b * 3, c * 3, 3);
      let r, gg, bb;
      elev[y * W + x] = e < 0 ? 100 : 110 + clamp(e * 3, 0, 1) * 145;
      if (e < 0) { const k = clamp(-e * 4, 0, 1); r = lerp(40, 12, k); gg = lerp(100, 40, k); bb = lerp(150, 92, k); }
      else {
        land[y * W + x] = 1;
        const dry = clamp(0.5 + m * 1.4 - lat * 0.3, 0, 1), hi = clamp(e * 3, 0, 1);
        r = lerp(lerp(52, 176, dry), 120, hi * 0.6); gg = lerp(lerp(96, 150, dry), 110, hi * 0.6); bb = lerp(lerp(42, 96, dry), 98, hi * 0.6);
      }
      const ice = clamp((lat - 0.78) * 9 + N.n3(a * 6, b * 6, c * 6) * 0.6, 0, 1);
      const i = (y * W + x) * 4;
      d[i] = lerp(r, 236, ice); d[i + 1] = lerp(gg, 242, ice); d[i + 2] = lerp(bb, 248, ice); d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  const clouds = canvasTex(W, H, (g) => {
    const img = g.createImageData(W, H), d = img.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [a, b, c] = sphereDir(x / W, y / H), v = N.fbm3(a * 2.5 + 40, b * 5, c * 2.5, 5);
      const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = clamp((v + 0.05) * 600, 0, 230);
    }
    g.putImageData(img, 0, 0);
  });
  const hc = document.createElement('canvas'); hc.width = W; hc.height = H;
  const hg = hc.getContext('2d'), hi = hg.createImageData(W, H); for (let i = 0; i < W * H; i++) { hi.data[i * 4] = hi.data[i * 4 + 1] = hi.data[i * 4 + 2] = elev[i]; hi.data[i * 4 + 3] = 255; }
  hg.putImageData(hi, 0, 0);
  return { map, clouds, normal: normalFromCanvas(hc, 1.6), land: (u, v) => land[Math.min(H - 1, (v * H) | 0) * W + Math.min(W - 1, (u * W) | 0)] };
}

/** Cloud deck for an atmospheric world (alpha texture): cover 0..1, tint rgb. */
function cloudTexture(name, cover, tint, streak = 1) {
  const N = makeNoise(seedOf(name) ^ 0xc10d), W = 512 * PT, H = 256 * PT;
  return canvasTex(W, H, (g) => {
    const img = g.createImageData(W, H), d = img.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [a, b, c] = sphereDir(x / W, y / H), v = N.fbm3(a * 2.2, b * 2.2 * (1 + streak), c * 2.2, 5);
      const i = (y * W + x) * 4; d[i] = tint[0]; d[i + 1] = tint[1]; d[i + 2] = tint[2]; d[i + 3] = clamp((v - 0.3 + cover * 0.5) * 700, 0, 225);
    }
    g.putImageData(img, 0, 0);
  });
}

/** Night-side city lights for a colonized world: clusters of warm dots around a few hubs. */
function cityLights(radius, colony, name, land) {
  const R = mulberry32(seedOf(name) ^ 0x11687), W = 1024 * PT, H = 512 * PT;
  const tex = canvasTex(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const hubs = colony.size * 3 + 2;
    for (let k = 0; k < hubs; k++) {
      let u = R(), v = 0.25 + R() * 0.5;
      for (let t = 0; t < 12 && land && !land(u, v); t++) { u = R(); v = 0.25 + R() * 0.5; }
      const n = 60 + colony.size * 90, spread = 0.012 + R() * 0.03;
      for (let i = 0; i < n; i++) {
        const a = R() * 6.283, rr = Math.pow(R(), 1.8) * spread, x = (u + Math.cos(a) * rr) * W, y = (v + Math.sin(a) * rr * 2) * H;
        if (land && !land(x / W, y / H)) continue;
        g.fillStyle = `rgba(255,${190 + R() * 50},${110 + R() * 60},${0.35 + R() * 0.6})`; g.fillRect(x, y, (1 + R() * 1.6) * PT, (1 + R() * 1.6) * PT);
      }
    }
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius * 1.003, 64, 40), new THREE.ShaderMaterial({
    uniforms: { uMap: { value: tex }, uSun: { value: null } },
    vertexShader: `varying vec3 vN; varying vec2 vUv; void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uSun; varying vec3 vN; varying vec2 vUv;
      void main(){ float night=smoothstep(0.12,-0.3,dot(normalize(vN),uSun)); vec3 c=texture2D(uMap,vUv).rgb; gl_FragColor=vec4(c*(night*2.2+0.08),1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}

/** Scattering atmosphere: a lit haze over the disc (day side, orange terminator) and a limb glow shell. */
function atmosphere(radius, color, sunDir, thick = 1.05) {
  const mk = (inner, k) => new THREE.Mesh(new THREE.SphereGeometry(radius * k, 72, 48), new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color[0], color[1], color[2]) }, uSun: { value: sunDir }, uInner: { value: inner ? 1 : 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uColor; uniform vec3 uSun; uniform float uInner; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
        float mu = abs(dot(n, v)), sunF = dot(n, uSun);
        float day = smoothstep(-0.35, 0.3, sunF), dusk = exp(-pow(sunF * 3.0, 2.0));
        vec3 col = mix(uColor, vec3(1.0, 0.42, 0.16), dusk * 0.7);
        float a;
        if (uInner > 0.5) a = (pow(1.0 - mu, 2.6) * 1.1 + 0.03) * day;                          // haze thickening toward the limb
        else a = smoothstep(0.0, 0.35, mu) * (1.0 - smoothstep(0.35, 1.0, mu)) * 2.2 * day;       // glow beyond the limb
        float fwd = pow(max(dot(-v, uSun), 0.0), 10.0) * (1.0 - mu) * 3.0;                         // back-lit halo
        gl_FragColor = vec4(col * (a + fwd * smoothstep(-0.6, 0.0, sunF)), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: inner ? THREE.FrontSide : THREE.BackSide,
  }));
  const g = new THREE.Group();
  g.add(mk(true, 1.004), mk(false, thick));
  return g;
}

function rings(radius, R, tint) {
  const inner = radius * 1.4, outer = radius * 2.35;
  const rg = new THREE.RingGeometry(inner, outer, 180, 1);
  const p = rg.attributes.position, uv = rg.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - inner) / (outer - inner), 0.5);
  const gap = 0.35 + R() * 0.2;
  const tex = canvasTex(1024, 4, (g, w, h) => {
    for (let x = 0; x < w; x++) {
      const t = x / w; let a = 0.35 + 0.35 * Math.sin(t * 60) * Math.sin(t * 13 + 1) + (R() - 0.5) * 0.35;
      if (t > gap && t < gap + 0.05) a *= 0.08; if (t < 0.04 || t > 0.97) a *= 0.3;
      const c = 180 + 50 * Math.sin(t * 9);
      g.fillStyle = `rgba(${(c * tint[0]) | 0},${(c * tint[1]) | 0},${(c * tint[2]) | 0},${clamp(a, 0, 0.95)})`; g.fillRect(x, 0, 1, h);
    }
  });
  const ring = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 1, metalness: 0 }));
  ring.rotation.x = -Math.PI / 2 + 0.25 + R() * 0.2; ring.rotation.y = R() * 0.4 - 0.2;
  return ring;
}

/**
 * Procedural close-range detail for true-scale planets: a 3D noise field over the sphere modulates albedo
 * and relief so terrain stays crisp from low orbit, far beyond what any texture could resolve.
 */
function surfaceDetail(mat, type) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vPObj;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPObj = normalize(position);');
    sh.fragmentShader = `varying vec3 vPObj;
      float dH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float dN(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(dH(i), dH(i + vec3(1,0,0)), f.x), mix(dH(i + vec3(0,1,0)), dH(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(dH(i + vec3(0,0,1)), dH(i + vec3(1,0,1)), f.x), mix(dH(i + vec3(0,1,1)), dH(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float dF(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 7; i++) { s += a * dN(p); p *= 2.07; a *= 0.5; } return s; }
      ` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float dd = dF(vPObj * 90.0) - 0.5, dm = dF(vPObj * 1400.0 + 7.0) - 0.5;
        diffuseColor.rgb *= 1.0 + dd * ${type === 'terran' ? '0.35' : '0.55'} + dm * 0.25;`);
  };
  mat.customProgramCacheKey = () => 'planet-detail-' + type;
}

/** Build a planet group from a sector planet definition. Returns { group, body }. */
export function buildPlanet(def, R, sunDir) {
  const group = new THREE.Group(); group.position.fromArray(def.pos);
  let mat, terran = null;
  if (def.type === 'terran') {
    terran = terranTextures(def.name);
    mat = new THREE.MeshStandardMaterial({ map: terran.map, normalMap: terran.normal, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.75, metalness: 0.05 });
  } else if (def.type === 'lava') {
    const { map, emissive } = lavaTextures(R);
    mat = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.9 });
  } else if (def.type === 'rock') {
    const warmRock = !!(def.atmo && def.atmo[0] > def.atmo[2]);
    const rt = rockTextures(def.palette, R, warmRock);
    mat = new THREE.MeshStandardMaterial({ map: rt.map, normalMap: rt.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.95 });
  } else {
    const tex = bandedTexture(def.palette, R, def.type === 'gas' ? 1 + ((R() * 2) | 0) : 0, def.type === 'ice' ? 0.06 : 0.14);
    tex.anisotropy = 8;
    mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
  }
  const seg = def.type === 'gas' ? 160 : 224;     // true-scale worlds fill the view from low orbit
  if (def.type !== 'gas') surfaceDetail(mat, def.type);
  const body = new THREE.Mesh(new THREE.SphereGeometry(def.radius, seg, Math.round(seg * 0.66)), mat);
  body.rotation.z = 0.25 * (R() - 0.3);
  group.add(body);
  const warm = def.atmo && def.atmo[0] > def.atmo[2];
  const cloudMap = terran ? terran.clouds
    : def.atmo && def.type === 'ice' ? cloudTexture(def.name, 0.35, [255, 255, 255], 1)
    : def.atmo && def.type === 'rock' ? cloudTexture(def.name, warm ? 0.05 : 0.2, warm ? [235, 200, 160] : [245, 248, 255], 2)
    : def.type === 'lava' ? cloudTexture(def.name, 0.25, [70, 50, 44], 1) : null;
  if (cloudMap) {
    const clouds = new THREE.Mesh(new THREE.SphereGeometry(def.radius * 1.012, seg, Math.round(seg * 0.66)), new THREE.MeshStandardMaterial({ map: cloudMap, transparent: true, depthWrite: false, roughness: 1 }));
    clouds.name = 'clouds'; clouds.onBeforeRender = () => { clouds.rotation.y += 0.00004; }; body.add(clouds);
  }
  if (def.colony) { const L = cityLights(def.radius, def.colony, def.name, terran && terran.land); L.material.uniforms.uSun.value = sunDir; body.add(L); }
  if (def.atmo) group.add(atmosphere(def.radius, def.atmo, sunDir));
  if (def.rings) group.add(rings(def.radius, R, def.type === 'ice' ? [0.85, 0.95, 1.05] : [1, 0.88, 0.74]));
  return { group, body };
}
