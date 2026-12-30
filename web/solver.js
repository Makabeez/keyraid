// Collects distinguished points from any number of workers and returns the private key.
import { inv, mul, level } from './core.js';
export class Collector {
  constructor(lvl, Q) { Object.assign(this, level(lvl)); this.Q = Q; this.seen = new Map(); }
  push(flat) { // BigUint64Array of (x, a, b) triples
    for (let i = 0; i + 2 < flat.length; i += 3) {
      const x = flat[i], a = flat[i + 1], b = flat[i + 2], e = this.seen.get(x);
      if (e && e[1] !== b) {
        for (const sign of [1n, -1n]) { // same x means equal or opposite points
          const d = b - sign * e[1]; const m = ((d % this.n) + this.n) % this.n; if (!m) continue;
          const k = ((((sign * e[0] - a) * inv(m, this.n)) % this.n) + this.n) % this.n;
          const P = k && mul(k, this.G, this.p); if (P && P[0] === this.Q[0] && P[1] === this.Q[1]) return k;
        }
      } else if (!e) this.seen.set(x, [a, b]);
    }
    return null;
  }
}
export const dpBits = (bits) => Math.max(5, Math.floor(bits / 2) - 13);
export const expectedSteps = (lvl) => 1.2533 * Math.sqrt(Number(lvl.n));
export async function engine(bytes, lvl, Q, lockSeed) {
  const { instance } = await WebAssembly.instantiate(bytes); const w = instance.exports;
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0];
  w.init(BigInt(lvl.p), BigInt(lvl.n), BigInt(lvl.gx), BigInt(lvl.gy), Q[0], Q[1], BigInt.asIntN(64, lockSeed), BigInt.asIntN(64, seed), dpBits(lvl.bits));
  const at = w.outp();
  return () => { const c = w.run(64); return { steps: 64 * 512, points: new BigUint64Array(w.memory.buffer, at, 3 * c).slice() }; };
}
