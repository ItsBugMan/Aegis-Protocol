import * as THREE from 'three';
import { canvasTex, worldRand as R } from './utils.js';
import { FACTIONS } from '../config/factions.js';

/** Shared procedural textures. Call initAssets(renderer) once before building anything. */
export const TEX = {};

export function initAssets(renderer) {
  TEX.glow = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,.75)');
    gr.addColorStop(0.5, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  TEX.hull = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8a929c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = R() * w | 0, y = R() * h | 0, pw = 12 + R() * 70 | 0, ph = 8 + R() * 46 | 0;
      const v = 118 + R() * 46 | 0;
      g.fillStyle = `rgb(${v},${v + 4},${v + 10})`; g.fillRect(x, y, pw, ph);
      g.strokeStyle = 'rgba(25,30,38,.55)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, pw, ph);
    }
    g.strokeStyle = 'rgba(20,24,30,.7)'; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke();
      g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke();
    }
    for (let i = 0; i < 160; i++) { g.fillStyle = 'rgba(30,34,40,.5)'; g.fillRect(R() * w, R() * h, 2, 2); }
  });
  TEX.hull.wrapS = TEX.hull.wrapT = THREE.RepeatWrapping;
  TEX.hull.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
}

const matCache = {};
/** Materials are shared per faction to keep shader programs and state changes low. */
export function factionMaterials(id) {
  if (matCache[id]) return matCache[id];
  const f = FACTIONS[id];
  matCache[id] = {
    hull: new THREE.MeshStandardMaterial({ color: f.hull, map: TEX.hull, metalness: 0.45, roughness: 0.55 }),
    armor: new THREE.MeshStandardMaterial({ color: f.armor, map: TEX.hull, metalness: 0.5, roughness: 0.5 }),
    accent: new THREE.MeshStandardMaterial({ color: f.accent, metalness: 0.3, roughness: 0.5, emissive: f.accentEmissive }),
    gun: new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.7, roughness: 0.4 }),
    window: new THREE.MeshBasicMaterial({ color: f.window }),
    glow: new THREE.MeshBasicMaterial({ color: f.glow }),
  };
  for (const m of Object.values(matCache[id])) m.userData.shared = true;
  return matCache[id];
}

let cloakMat = null;
/** Shared shimmering refraction-ish material swapped onto a cloaked ship's meshes. */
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
