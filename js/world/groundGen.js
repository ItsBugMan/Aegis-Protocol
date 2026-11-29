import { makeTileNoise } from '../core/noise.js';

/*
 * Pure ground-texture generator (no three.js), so it can run in a worker. See groundTextures.js.
 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const C = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

function layerFns(kind, T) {
  const fb = (u, v, b, o = 5) => T.fbm(u, v, b, o);
  // ---- reusable recipes: each returns [r,g,b,height 0..1]
  const grass = (base, dry, dark) => (u, v) => {
    const clump = fb(u, v, 6, 4), blade = T.n(u * 512, v * 512, 512) * 0.5 + T.n(u * 256, v * 256, 256) * 0.5, patch = fb(u + 0.3, v, 3, 3);
    let c = mix3(base, dark, clamp(0.5 + clump * 0.9, 0, 1));
    c = mix3(c, dry, clamp(patch * 1.6 - 0.1, 0, 0.7));
    const k = 0.85 + blade * 0.2; return [c[0] * k, c[1] * k, c[2] * k, 0.5 + blade * 0.25 + clump * 0.25];
  };
  const sand = (a, b, ripple = 1) => (u, v) => {
    const w = fb(u, v, 4, 3), r = Math.sin((v * 64 + w * 6 + T.n(u * 16, v * 16, 16) * 0.8) * Math.PI * 2) * 0.5 + 0.5;
    const grain = T.n(u * 512, v * 512, 512);
    const c = mix3(a, b, clamp(0.5 + w * 0.8 + grain * 0.12, 0, 1)), k = 0.9 + r * 0.08 * ripple + grain * 0.06;
    return [c[0] * k, c[1] * k, c[2] * k, r * 0.5 * ripple + grain * 0.15 + 0.3];
  };
  const pebbles = (a, b, dark, cells = 48) => (u, v) => {
    const cl = T.cell(u, v, cells), cl2 = T.cell(u + 0.37, v + 0.11, cells * 2.5 | 0), w = fb(u, v, 8, 4);
    const stone = clamp(1 - cl * 1.9, 0, 1), small = clamp(1 - cl2 * 2.2, 0, 1);
    let c = mix3(a, b, clamp(0.5 + w, 0, 1)); c = mix3(c, dark, clamp(stone * 0.6 + small * 0.3, 0, 1) * 0.6);
    return [c[0], c[1], c[2], 0.35 + stone * 0.4 + small * 0.2 + w * 0.1];
  };
  const rock = (a, b, crack, strata = 0) => (u, v) => {
    const w = fb(u, v, 4, 5), rd = T.ridge(u, v, 6, 5), cl = T.cell(u, v, 10), edge = clamp((cl - 0.05) * 12, 0, 1);
    const band = strata ? Math.sin((v * 22 + w * 2.2) * Math.PI * 2) * 0.5 + 0.5 : 0;
    let c = mix3(a, b, clamp(0.5 + w * 0.9 + band * strata * 0.5, 0, 1));
    c = mix3(crack, c, 0.35 + edge * 0.65);
    const k = 0.85 + rd * 0.3; return [c[0] * k, c[1] * k, c[2] * k, clamp(0.3 + rd * 0.5 + w * 0.25 + band * strata * 0.2 - (1 - edge) * 0.3, 0, 1)];
  };
  const snow = (a, b) => (u, v) => {
    const w = fb(u, v, 5, 4), s = T.n(u * 512, v * 512, 512), drift = T.ridge(u, v, 3, 3);
    const c = mix3(a, b, clamp(0.5 + w * 0.7, 0, 1)), k = 0.95 + s * 0.04 + drift * 0.06;
    return [c[0] * k, c[1] * k, c[2] * k, 0.5 + w * 0.3 + drift * 0.3];
  };
  const crust = (a, glow) => (u, v) => {
    const cl = T.cell(u, v, 14), w = fb(u, v, 6, 4), edge = clamp((cl - 0.04) * 9, 0, 1);
    const c = mix3(glow, mix3(a, C(0x2a2422), clamp(0.5 + w, 0, 1)), edge);
    return [c[0], c[1], c[2], 0.2 + edge * 0.6 + w * 0.2];
  };
  switch (kind) {
    case 'terran': return [grass(C(0x4f7d2c), C(0x9c9a52), C(0x2c4d1c)), sand(C(0xcbb68a), C(0xa08a62), 0.6), rock(C(0x77706a), C(0x4e4a46), C(0x26221f), 0.4), snow(C(0xf4f7fb), C(0xd9e4f0))];
    case 'ice': return [snow(C(0xf2f6fb), C(0xd6e3ef)), rock(C(0xa9cde8), C(0x7fb0d6), C(0x4a7ca6), 0), rock(C(0x5f6f80), C(0x3c4652), C(0x1e242c), 0.3), snow(C(0xe2ecf6), C(0xbfd2e4))];
    case 'lava': return [rock(C(0x2b2522), C(0x17130f), C(0x0c0a09), 0.15), crust(C(0x3a2a24), C(0xff7a1e)), rock(C(0x4a2c22), C(0x2a1a16), C(0x120c0a), 0.5), pebbles(C(0x6a6058), C(0x4a423c), C(0x2a2420), 30)];
    case 'dust': return [sand(C(0xb46c3e), C(0x8e4f2c)), pebbles(C(0x84492c), C(0x6a3a24), C(0x3a2216)), rock(C(0xa8683e), C(0x6e3e24), C(0x3a2014), 1), sand(C(0xd8b48a), C(0xc09468), 0.4)];
    default: return [pebbles(C(0x77736d), C(0x5c5955), C(0x34322f), 56), pebbles(C(0x8a857e), C(0x66625c), C(0x3a3835), 26), rock(C(0x5c5955), C(0x3a3836), C(0x1c1b1a), 0.25), sand(C(0xaaa59c), C(0x8e8a83), 0.15)];
  }
}

function normalMap(hgt, N, strength) {
  const data = new Uint8Array(N * N * 4), H = (x, y) => hgt[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1; const l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4; data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (nz / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  return data;
}


/** One layer: { data RGBA, hgt heights }. */
export function generateLayer(kind, N, li) {
  const T = makeTileNoise(kind.length * 7919 + 13), fn = layerFns(kind, T)[li];
  const data = new Uint8Array(N * N * 4), hgt = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [r, g, b, h] = fn(x / N, y / N), i = y * N + x;
    data[i * 4] = clamp(r, 0, 255); data[i * 4 + 1] = clamp(g, 0, 255); data[i * 4 + 2] = clamp(b, 0, 255); data[i * 4 + 3] = 255; hgt[i] = h;
  }
  return { data, hgt };
}
/** Detail normal maps from layer heights (flat ground from layers 0+1, cliffs from layer 2). */
export function groundNormals(heights, N) {
  const s = N / 512, flat = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) flat[i] = heights[0][i] * 0.7 + heights[1][i] * 0.3;
  return { nFlat: normalMap(flat, N, 1.6 * s), nRock: normalMap(heights[2], N, 3.2 * s) };
}
/** Raw RGBA layers + two normal maps for a world kind at N×N. */
export function generateGround(kind, N) {
  const T = makeTileNoise(kind.length * 7919 + 13), fns = layerFns(kind, T);
  const layers = [], heights = [];
  fns.forEach((fn, li) => {
    const data = new Uint8Array(N * N * 4), hgt = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const [r, g, b, h] = fn(x / N, y / N), i = y * N + x;
      data[i * 4] = clamp(r, 0, 255); data[i * 4 + 1] = clamp(g, 0, 255); data[i * 4 + 2] = clamp(b, 0, 255); data[i * 4 + 3] = 255; hgt[i] = h;
    }
    layers.push(data); heights[li] = hgt;
  });
  const s = N / 512, flat = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) flat[i] = heights[0][i] * 0.7 + heights[1][i] * 0.3;
  return { N, layers, nFlat: normalMap(flat, N, 1.6 * s), nRock: normalMap(heights[2], N, 3.2 * s) };
}
