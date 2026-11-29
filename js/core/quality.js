/**
 * Graphics quality presets. Chosen once at boot (shader programs, shadow maps and light counts are
 * baked in), so changing it reloads the page. Stored separately from the game save.
 */
const KEY = 'aegis-protocol.gfx';

export const PRESETS = {
  low: {
    name: 'LOW', pixelRatio: 1, msaa: 0, bloom: false, bloomScale: 0.5, shadows: false, shadowSize: 0,
    lights: 0, texSize: 1024, groundTex: 512, planetTex: 1, clouds: 0, weather: 700, splat: 1, flare: false, grain: false, debris: 0.4, greeble: 0.5,
  },
  med: {
    name: 'MED', pixelRatio: 1.25, msaa: 2, bloom: true, bloomScale: 0.4, shadows: true, shadowSize: 1024,
    lights: 2, texSize: 2048, groundTex: 1024, planetTex: 2, clouds: 90, weather: 1600, splat: 2, flare: true, grain: false, debris: 0.7, greeble: 0.8,
  },
  high: {
    name: 'HIGH', pixelRatio: 1.75, msaa: 4, bloom: true, bloomScale: 0.5, shadows: true, shadowSize: 2048,
    lights: 4, texSize: 2048, groundTex: 1024, planetTex: 2, clouds: 170, weather: 2600, splat: 2, flare: true, grain: true, debris: 1, greeble: 1,
  },
  ultra: {
    name: 'ULTRA', pixelRatio: 2.5, msaa: 4, bloom: true, bloomScale: 0.6, shadows: true, shadowSize: 4096,
    lights: 6, texSize: 4096, groundTex: 1024, planetTex: 4, clouds: 260, weather: 4000, splat: 2, flare: true, grain: true, debris: 1.4, greeble: 1.3,
  },
};
export const ORDER = ['low', 'med', 'high', 'ultra'];

function read() {
  try { const v = localStorage.getItem(KEY); if (v && PRESETS[v]) return v; } catch (_) { /* ignore */ }
  return 'high';
}
const fromUrl = new URLSearchParams(location.search).get('gfx');
export const QUALITY_ID = PRESETS[fromUrl] ? fromUrl : read();
export const Q = PRESETS[QUALITY_ID];

/** Next preset in the cycle; persists and returns its id. */
export function cycleQuality() {
  const next = ORDER[(ORDER.indexOf(QUALITY_ID) + 1) % ORDER.length];
  try { localStorage.setItem(KEY, next); } catch (_) { /* ignore */ }
  return next;
}
