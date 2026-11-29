import { generateGround } from './groundGen.js';
/** Background ground-texture generation: post { kind, N } → { kind, N, layers[], nFlat, nRock } (buffers transferred). */
self.onmessage = (e) => {
  const { kind, N } = e.data, g = generateGround(kind, N);
  self.postMessage({ kind, ...g }, [...g.layers.map((l) => l.buffer), g.nFlat.buffer, g.nRock.buffer]);
};
