export const FACTIONS = {
  aegis: {
    name: 'Aegis Fleet',
    hull: 0x9aa3ad, armor: 0x4a525c, accent: 0xb8402a, accentEmissive: 0x2a0600,
    window: 0xffd9a0, glow: 0x7fe8ff, engine: [0.4, 0.86, 1.0], engineBurn: [0.75, 0.92, 1.0],
    shield: [0.35, 0.75, 1.0], lights: [0xff3030, 0x30ff60, 0xffffff, 0xffffff],
  },
  talon: {
    name: 'Red Talon Pirates',
    hull: 0x7d776d, armor: 0x34302c, accent: 0xd6b021, accentEmissive: 0x2a2000,
    window: 0xff7a50, glow: 0xffa060, engine: [1.0, 0.5, 0.22], engineBurn: [1.0, 0.85, 0.6],
    shield: [1.0, 0.45, 0.22], lights: [0xff3030, 0xff3030, 0xffaa30, 0xffaa30],
  },
  civil: {
    name: 'Free Traders',
    hull: 0x8f8a80, armor: 0x4f4a44, accent: 0xe07a1f, accentEmissive: 0x201000,
    window: 0xfff0c0, glow: 0xffe0a0, engine: [1.0, 0.8, 0.5], engineBurn: [1.0, 0.95, 0.8],
    shield: [1.0, 0.8, 0.4], lights: [0xff3030, 0x30ff60, 0xffffff, 0xffffff],
  },
  derelict: {
    name: 'Derelict',
    hull: 0x3e3b38, armor: 0x24221f, accent: 0x4a2418, accentEmissive: 0x000000,
    window: 0x1a1410, glow: 0x150c08, engine: [0, 0, 0], engineBurn: [0, 0, 0],
    shield: [0.5, 0.5, 0.5], lights: [0x000000],
  },
};

/* Ship palettes for every galactic power, derived from its colour (aegis/talon keep their hand-tuned look). */
import { POWERS } from './powers.js';
function hexToRgb01(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
for (const [id, p] of Object.entries(POWERS)) {
  if (FACTIONS[id]) continue;
  const c = hexToRgb01(p.color), hx = parseInt(p.color.slice(1), 16);
  const mix = (k, t) => c.map((v) => Math.min(1, v * t + k * (1 - t)));
  FACTIONS[id] = {
    name: p.name,
    hull: 0x8e939a, armor: 0x3c4046, accent: hx, accentEmissive: 0x000000,
    window: 0xffe8c0, glow: hx, engine: mix(0.9, 0.6), engineBurn: mix(1, 0.35),
    shield: c, lights: [0xff3030, 0x30ff60, hx, 0xffffff],
  };
}
