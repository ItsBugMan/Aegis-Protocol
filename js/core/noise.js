/**
 * Small seeded value-noise toolkit (2D and 3D) for terrain heightfields and planet textures.
 * Value noise with quintic fade is cheap and plenty for kilometre-scale landforms.
 */
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

function hasher(seed) {
  const s = seed | 0;
  return (x, y, z = 0) => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ s;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
}

export function makeNoise(seed) {
  const h = hasher(seed);
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = fade(xf), v = fade(yf);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  function n3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    const x00 = l(h(xi, yi, zi), h(xi + 1, yi, zi), u), x10 = l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u);
    const x01 = l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), x11 = l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u);
    return l(l(x00, x10, v), l(x01, x11, v), w) * 2 - 1;
  }
  /** Fractal sum, roughly in [-1, 1]. */
  function fbm2(x, y, oct = 5, lac = 2.03, gain = 0.5) {
    let s = 0, a = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += n2(x * f + i * 17.3, y * f - i * 9.1) * a; n += a; a *= gain; f *= lac; }
    return s / n;
  }
  /** Ridged multifractal in [0, 1]: sharp crests for mountain chains. */
  function ridge2(x, y, oct = 5) {
    let s = 0, a = 0.5, f = 1, prev = 1;
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(n2(x * f + i * 31.7, y * f + i * 5.3)); r *= r;
      s += r * a * prev; prev = r; a *= 0.5; f *= 2.1;
    }
    return s;
  }
  function fbm3(x, y, z, oct = 5) {
    let s = 0, a = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += n3(x * f, y * f, z * f) * a; n += a; a *= 0.5; f *= 2.02; }
    return s / n;
  }
  return { n2, n3, fbm2, ridge2, fbm3 };
}

/**
 * Tileable 2D noise: the lattice wraps every `period` cells, so textures built from integer-frequency
 * octaves repeat seamlessly.
 */
export function makeTileNoise(seed) {
  const h = hasher(seed);
  function n(x, y, P) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = fade(xf), v = fade(yf);
    const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P, x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
    const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  /** u, v in [0,1); base = lattice cells across the tile. */
  function fbm(u, v, base, oct = 5, gain = 0.5) {
    let s = 0, a = 1, f = base, t = 0;
    for (let i = 0; i < oct; i++) { s += n(u * f + i * 7, v * f + i * 13, f) * a; t += a; a *= gain; f *= 2; }
    return s / t;
  }
  function ridge(u, v, base, oct = 5) {
    let s = 0, a = 0.5, f = base, prev = 1;
    for (let i = 0; i < oct; i++) { let r = 1 - Math.abs(n(u * f + i * 3, v * f + i * 11, f)); r *= r; s += r * a * prev; prev = r; a *= 0.5; f *= 2; }
    return s;
  }
  /** Cellular (Worley F1) distance, tileable; returns [0,1]-ish. */
  function cell(u, v, cells) {
    const x = u * cells, y = v * cells, xi = Math.floor(x), yi = Math.floor(y);
    let best = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = ((xi + i) % cells + cells) % cells, cy = ((yi + j) % cells + cells) % cells;
      const px = xi + i + h(cx, cy, 1), py = yi + j + h(cx, cy, 2);
      const d = (px - x) ** 2 + (py - y) ** 2; if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
  return { n, fbm, ridge, cell };
}
