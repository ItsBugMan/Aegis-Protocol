import { generateLayer } from './groundGen.js';
/** Background ground-texture generation, one layer per message: { kind, N, li } → { kind, li, data, hgt }. */
self.onmessage = (e) => {
  const { kind, N, li } = e.data, g = generateLayer(kind, N, li);
  self.postMessage({ kind, li, data: g.data, hgt: g.hgt }, [g.data.buffer, g.hgt.buffer]);
};
