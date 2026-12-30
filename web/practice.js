// Offline practice board. Real cracking and real ML-DSA signatures, but nothing touches a blockchain.
import { add, mul, level, digestOf, verifyPQ, keccakId } from './core.js';
const rnd = () => crypto.getRandomValues(new BigUint64Array(1))[0];
export function practice(levels) {
  const cfg = { chainId: 196, address: '0x000000000000000000000000000000000000dEaD' }, t0 = Date.now(), now = () => Math.floor(Date.now() / 1000);
  const lock = (v, l) => { const L = level(levels[l]), P = mul((rnd() % (L.n - 1n)) + 1n, L.G, L.p); Object.assign(v, { lockId: String(BigInt(v.lockId ?? 0) + 1n), level: l, votes: 0, qx: String(P[0]), qy: String(P[1]) }); };
  const vaults = ['Red', 'Blue', 'Green', 'Yellow'].map((name, i) => { const v = { name, token: cfg.address, score: '0', raidsWon: 0, raidsLost: 0, shields: 0, members: 0, accrueFrom: now() - 900 - 2100 * i }; lock(v, 2 + (i % 3)); return v; });
  const voted = new Set(), homes = new Map(), feed = []; let actions = 0;
  const fail = (e) => { throw Error(e); };
  return {
    practice: true,
    state: async () => ({ ...cfg, shieldVotes: 1, time: now(), players: homes.size, actions, vaults: structuredClone(vaults), feed: [...feed], counts: {}, top: [], daily: {} }),
    play: async (a) => {
      const v = vaults[a.vault], id = keccakId(a.pk), home = a.kind === 'raid' ? a.home : a.vault, pot = Math.min(21600, Math.max(0, now() - v.accrueFrom));
      if (v.lockId !== a.lockId) fail('StaleLock'); if (now() < v.accrueFrom) fail('Shielded'); if (pot < 30) fail('PotTooSmall');
      if (!verifyPQ(a.pk, digestOf(cfg, a), a.sig)) fail('BadPostQuantumSignature'); if (homes.has(id) && homes.get(id) !== home) fail('WrongHome');
      if (!homes.has(id)) { homes.set(id, home); vaults[home].members++; } actions++;
      if (a.kind === 'defend') { v.score = String(+v.score + pot); v.shields++; v.accrueFrom = now() + 600; feed.unshift({ e: 'ShieldUp', vault: String(a.vault), banked: String(pot), t: now() }); lock(v, Math.max(0, v.level - 1)); }
      else { vaults[home].score = String(+vaults[home].score + pot); vaults[home].raidsWon++; v.raidsLost++; v.accrueFrom = now(); feed.unshift({ e: 'Cracked', vault: String(a.vault), byVault: String(home), player: id, level: v.level, stolen: String(pot), t: now() }); lock(v, Math.min(7, v.level + 1)); }
      return a.kind === 'defend' ? { banked: String(pot) } : { stolen: String(pot) };
    },
  };
}
