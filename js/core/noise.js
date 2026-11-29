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
