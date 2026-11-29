import * as THREE from 'three';
import { canvasTex, mulberry32 } from './utils.js';
import { FACTIONS } from '../config/factions.js';
import { Q } from './quality.js';
import { applyAtmo } from '../world/atmosphere.js';

/**
 * Shared procedural textures. Call initAssets(renderer) once before building anything.
 * Hull texture set (all tileable, generated from one panel layout):
 *   hull      albedo (panels, grime, hazard stripes, hull numbers)
 *   hullN     tangent-space normal map from a height field (recessed seams, raised plates, rivets, vents)
 *   hullRM    roughness (G) + metalness (B)
 *   windows   emissive lit-window pattern (mostly black)
 */
export const TEX = {};

function makeCanvas(n) { const c = document.createElement('canvas'); c.width = c.height = n; return c; }

function buildHullSet(renderer) {
  const N = Q.texSize, R = mulberry32(90210), s = N / 512;
  // ---- panel layout (shared by every map so they line up)
  const panels = [];
  const split = (x, y, w, h, depth) => {
    if (depth > 4 || (w < 60 * s && h < 60 * s) || (depth > 1 && R() < 0.22)) { panels.push({ x, y, w, h, lvl: R(), tone: R() }); return; }
    if (w > h ? R() < 0.8 : R() < 0.2) { const k = Math.round(w * (0.3 + R() * 0.4)); split(x, y, k, h, depth + 1); split(x + k, y, w - k, h, depth + 1); }
    else { const k = Math.round(h * (0.3 + R() * 0.4)); split(x, y, w, k, depth + 1); split(x, y + k, w, h - k, depth + 1); }
  };
  for (let gy = 0; gy < 2; gy++) for (let gx = 0; gx < 2; gx++) split(gx * N / 2, gy * N / 2, N / 2, N / 2, 0);

  // ---- height field
  const hc = makeCanvas(N), hg = hc.getContext('2d');
  hg.fillStyle = 'rgb(128,128,128)'; hg.fillRect(0, 0, N, N);
  for (const p of panels) {
    const v = 110 + p.lvl * 60 | 0; hg.fillStyle = `rgb(${v},${v},${v})`;
    hg.fillRect(p.x + 2 * s, p.y + 2 * s, p.w - 4 * s, p.h - 4 * s);
    if (p.lvl > 0.75 && p.w > 50 * s && p.h > 30 * s) {        // vent grille
      hg.fillStyle = 'rgb(70,70,70)';
      for (let y = p.y + 8 * s; y < p.y + p.h - 8 * s; y += 6 * s) hg.fillRect(p.x + 8 * s, y, p.w - 16 * s, 3 * s);
    } else if (p.lvl < 0.15 && p.w > 40 * s && p.h > 40 * s) { // inset hatch
      hg.fillStyle = 'rgb(90,90,90)'; hg.fillRect(p.x + 10 * s, p.y + 10 * s, p.w - 20 * s, p.h - 20 * s);
      hg.fillStyle = 'rgb(150,150,150)'; hg.fillRect(p.x + 14 * s, p.y + 14 * s, p.w - 28 * s, p.h - 28 * s);
    }
    // rivets along the panel edges
    hg.fillStyle = 'rgb(200,200,200)';
    if (R() < 0.6) for (let x = p.x + 6 * s; x < p.x + p.w - 4 * s; x += 9 * s) { hg.fillRect(x, p.y + 4 * s, 2 * s, 2 * s); hg.fillRect(x, p.y + p.h - 6 * s, 2 * s, 2 * s); }
  }
  const hdata = hg.getImageData(0, 0, N, N).data;

  // ---- normal map (Sobel on the height field, wrapping at the edges so it tiles)
  const nc = makeCanvas(N), ng = nc.getContext('2d'), nimg = ng.createImageData(N, N), nd = nimg.data;
  const H = (x, y) => hdata[((((y + N) % N) * N + ((x + N) % N)) * 4)] / 255;
  const strength = 2.2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * N + x) * 4; nd[i] = (nx * 0.5 + 0.5) * 255; nd[i + 1] = (ny * 0.5 + 0.5) * 255; nd[i + 2] = (nz * 0.5 + 0.5) * 255; nd[i + 3] = 255;
  }
  ng.putImageData(nimg, 0, 0);

  // ---- albedo
  const ac = makeCanvas(N), ag = ac.getContext('2d');
  ag.fillStyle = '#9aa0a8'; ag.fillRect(0, 0, N, N);
  for (const p of panels) {
    const v = 168 + p.tone * 30 | 0; ag.fillStyle = `rgb(${v},${v + 2},${v + 5})`; ag.fillRect(p.x, p.y, p.w, p.h);
    if (p.tone > 0.93 && p.w > 60 * s) {                       // hazard stripes
      ag.save(); ag.beginPath(); ag.rect(p.x + 4 * s, p.y + 4 * s, p.w - 8 * s, Math.min(14 * s, p.h - 8 * s)); ag.clip();
      for (let x = p.x - 20 * s; x < p.x + p.w; x += 14 * s) { ag.fillStyle = '#c9a227'; ag.beginPath(); ag.moveTo(x, p.y); ag.lineTo(x + 7 * s, p.y); ag.lineTo(x + 27 * s, p.y + 20 * s); ag.lineTo(x + 20 * s, p.y + 20 * s); ag.fill(); }
      ag.restore();
    } else if (p.tone < 0.05 && p.w > 50 * s && p.h > 24 * s) { // hull number stencil
      ag.fillStyle = 'rgba(240,240,235,.55)'; ag.font = `bold ${Math.min(p.h * 0.6, 22 * s)}px monospace`;
      ag.fillText(String((R() * 90 + 10) | 0), p.x + 8 * s, p.y + p.h * 0.7);
    }
  }
  // seams
  ag.strokeStyle = 'rgba(40,44,50,.55)'; ag.lineWidth = 1.5 * s;
  for (const p of panels) ag.strokeRect(p.x + s, p.y + s, p.w - 2 * s, p.h - 2 * s);
  // grime: streaks and blotches
  for (let i = 0; i < 90; i++) {
    const x = R() * N, y = R() * N, r = (10 + R() * 60) * s, g = ag.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(40,36,32,${0.05 + R() * 0.1})`); g.addColorStop(1, 'rgba(40,36,32,0)'); ag.fillStyle = g; ag.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 120; i++) { ag.fillStyle = `rgba(35,30,28,${0.05 + R() * 0.1})`; ag.fillRect(R() * N, R() * N, (1 + R() * 2) * s, (10 + R() * 60) * s); }

  // ---- roughness (G) / metalness (B)
  const rc = makeCanvas(N), rg = rc.getContext('2d');
  rg.fillStyle = 'rgb(0,140,150)'; rg.fillRect(0, 0, N, N);
  for (const p of panels) { rg.fillStyle = `rgb(0,${90 + p.tone * 110 | 0},${110 + p.lvl * 120 | 0})`; rg.fillRect(p.x + 2 * s, p.y + 2 * s, p.w - 4 * s, p.h - 4 * s); }
  rg.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 140; i++) { const x = R() * N, y = R() * N, r = (6 + R() * 30) * s; rg.fillStyle = 'rgba(0,40,0,.25)'; rg.beginPath(); rg.arc(x, y, r, 0, 7); rg.fill(); }

  // ---- emissive windows
  const wc = makeCanvas(N), wg = wc.getContext('2d');
  wg.fillStyle = '#000'; wg.fillRect(0, 0, N, N);
  for (const p of panels) {
    if (p.lvl < 0.42 || p.lvl > 0.55 || p.w < 70 * s || p.h < 30 * s) continue;
    // one or two neat rows of portholes per chosen panel
    const rows = p.h > 70 * s ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const y = p.y + p.h * (rows === 1 ? 0.5 : 0.33 + r * 0.34) - 3 * s;
      for (let x = p.x + 10 * s; x < p.x + p.w - 18 * s; x += 16 * s) {
        if (R() < 0.3) continue; const b = 150 + R() * 105 | 0;
        wg.fillStyle = `rgb(${b},${b},${b})`; wg.fillRect(x, y, 9 * s, 6 * s);
      }
    }
  }
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  TEX.hull = tex(ac, true); TEX.hullN = tex(nc, false); TEX.hullRM = tex(rc, false); TEX.windows = tex(wc, true);
}

export function initAssets(renderer) {
  TEX.glow = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,.75)');
    gr.addColorStop(0.5, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  TEX.flare = canvasTex(256, 256, (g) => {                      // 4-point star flash for muzzle / impacts
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'lighter';
    for (const [w, h] of [[256, 10], [10, 256]]) {
      const lg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      lg.addColorStop(0, 'rgba(255,255,255,.9)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = lg; g.fillRect(128 - w / 2, 128 - h / 2, w, h);
    }
  });
  TEX.smoke = canvasTex(128, 128, (g) => {
    const R = mulberry32(7);
    for (let i = 0; i < 26; i++) {
      const x = 64 + (R() - 0.5) * 50, y = 64 + (R() - 0.5) * 50, r = 18 + R() * 30, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(255,255,255,${0.12 + R() * 0.12})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
  });
  TEX.ring = canvasTex(256, 256, (g) => {
    const gr = g.createRadialGradient(128, 128, 80, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  });
  buildHullSet(renderer);
}

const matCache = {};
/** PBR materials shared per faction (keeps shader programs and state changes low). */
export function factionMaterials(id) {
  if (matCache[id]) return matCache[id];
  const f = FACTIONS[id];
  const pbr = (color, extra = {}) => new THREE.MeshStandardMaterial({
    color, map: TEX.hull, normalMap: TEX.hullN, roughnessMap: TEX.hullRM, metalnessMap: TEX.hullRM,
    metalness: 0.8, roughness: 0.8, envMapIntensity: 1.6, ...extra,
  });
  matCache[id] = {
    hull: pbr(f.hull, { emissive: f.window, emissiveMap: TEX.windows, emissiveIntensity: id === 'derelict' ? 0 : 1.5 }),
    armor: pbr(f.armor, { normalScale: new THREE.Vector2(1.3, 1.3) }),
    accent: new THREE.MeshStandardMaterial({ color: f.accent, metalness: 0.35, roughness: 0.45, emissive: f.accentEmissive, normalMap: TEX.hullN, normalScale: new THREE.Vector2(0.5, 0.5) }),
    gun: new THREE.MeshStandardMaterial({ color: 0x2e3238, metalness: 0.9, roughness: 0.35, normalMap: TEX.hullN, normalScale: new THREE.Vector2(0.4, 0.4) }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.6, roughness: 0.6 }),
    window: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: f.window, emissiveIntensity: id === 'derelict' ? 0 : 1.25 }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(f.glow).multiplyScalar(id === 'derelict' ? 0.1 : 4) }),
  };
  for (const m of Object.values(matCache[id])) { m.userData.shared = true; if (!m.isMeshBasicMaterial) applyAtmo(m); }
  return matCache[id];
}

let cloakMat = null;
/** Shared shimmering material swapped onto a cloaked ship's meshes. */
export function cloakMaterial() {
  if (cloakMat) return cloakMat;
  cloakMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 v=normalize(cameraPosition-vW); float f=pow(1.0-abs(dot(vN,v)),3.0);
        float s=0.5+0.5*sin(vW.y*0.6+vW.x*0.2+uTime*3.0); gl_FragColor=vec4(vec3(0.45,0.8,1.0),f*(0.25+0.25*s)+0.02); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  return cloakMat;
}
