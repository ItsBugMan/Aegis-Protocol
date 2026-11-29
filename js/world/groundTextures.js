import * as THREE from 'three';
import { Q } from '../core/quality.js';
import { generateGround } from './groundGen.js';

/*
 * Procedural, tileable ground materials for planet surfaces (four layers + two detail normal maps per
 * world kind). Generated in a worker while you approach a planet; cached per kind.
 */
const ready = {}, pending = {};
let worker = null, aniso = 8;

function tex(data, N, srgb) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true; t.userData.shared = true;
  return t;
}
function wrapResult(kind, g) {
  ready[kind] = { layers: g.layers.map((d) => tex(d, g.N, true)), nFlat: tex(g.nFlat, g.N, false), nRock: tex(g.nRock, g.N, false) };
  return ready[kind];
}
export function setGroundAniso(renderer) { aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy()); }
export const groundReady = (kind) => !!ready[kind];

/** Start generating a kind in the background (no-op if cached or in flight). Resolves when ready. */
export function prefetchGround(kind) {
  if (ready[kind]) return Promise.resolve(ready[kind]);
  if (pending[kind]) return pending[kind];
  pending[kind] = new Promise((resolve) => {
    try {
      if (!worker) worker = new Worker(new URL('./groundWorker.js', import.meta.url), { type: 'module' });
      const onMsg = (e) => { if (e.data.kind !== kind) return; worker.removeEventListener('message', onMsg); resolve(wrapResult(kind, e.data)); };
      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', () => resolve(groundTextures(kind)), { once: true });
      worker.postMessage({ kind, N: Q.groundTex });
    } catch (_) { resolve(groundTextures(kind)); }
  });
  return pending[kind];
}
/** Synchronous access (generates on the main thread if the worker hasn't delivered yet). */
export function groundTextures(kind) {
  return ready[kind] || wrapResult(kind, generateGround(kind, Q.groundTex));
}
