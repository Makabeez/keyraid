// Shared by the browser, the relayer, the tests and the bot-free judge check.
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { keccak256, encodeAbiParameters, bytesToHex, hexToBytes } from 'viem';
const T = { raid: keccak256(new TextEncoder().encode('KeyRaid.raid.v1')), shield: keccak256(new TextEncoder().encode('KeyRaid.shield.v1')) };
const enc = (types, v) => keccak256(encodeAbiParameters(types.map((type) => ({ type })), v));
export const inv = (a, m) => { let [r, s, x, y] = [((a % m) + m) % m, m, 1n, 0n]; while (s) { const q = r / s; [r, s] = [s, r - q * s]; [x, y] = [y, x - q * y]; } return ((x % m) + m) % m; };
export const add = (A, B, p) => {
  if (!A) return B; if (!B) return A;
  let l;
  if (A[0] === B[0]) { if ((A[1] + B[1]) % p === 0n) return null; l = (3n * A[0] * A[0] * inv(2n * A[1], p)) % p; }
  else l = ((B[1] - A[1]) * inv(B[0] - A[0], p)) % p;
  const x = (((l * l - A[0] - B[0]) % p) + p) % p;
  return [x, (((l * (A[0] - x) - A[1]) % p) + p) % p];
};
export const mul = (k, P, p) => { let R = null; while (k) { if (k & 1n) R = add(R, P, p); P = add(P, P, p); k >>= 1n; } return R; };
export const level = (l) => ({ p: BigInt(l.p), n: BigInt(l.n), G: [BigInt(l.gx), BigInt(l.gy)] });

export const newKey = (seed = crypto.getRandomValues(new Uint8Array(32))) => {
  const k = ml_dsa65.keygen(seed); return { seed, pk: k.publicKey, sk: k.secretKey, id: keccak256(k.publicKey) };
};
export const signPQ = (key, digest) => bytesToHex(ml_dsa65.sign(hexToBytes(digest), key.sk));
export const verifyPQ = (pk, digest, sig) => ml_dsa65.verify(hexToBytes(sig), hexToBytes(digest), hexToBytes(pk));

export const defendDigest = (c, vault, lockId) => enc(['bytes32', 'uint256', 'address', 'uint256', 'uint64'], [T.shield, BigInt(c.chainId), c.address, BigInt(vault), BigInt(lockId)]);
export const raidDigest = (c, vault, lockId, home, r, s) => enc(['bytes32', 'uint256', 'address', 'uint256', 'uint64', 'uint256', 'uint128', 'uint64'], [T.raid, BigInt(c.chainId), c.address, BigInt(vault), BigInt(lockId), BigInt(home), r, s]);
const challenge = (c, vault, lockId, id, r) => BigInt(enc(['uint256', 'address', 'uint256', 'uint64', 'bytes32', 'uint128'], [BigInt(c.chainId), c.address, BigInt(vault), BigInt(lockId), id, r]));

const randBelow = (n) => { const b = crypto.getRandomValues(new Uint8Array(16)); return (BigInt(bytesToHex(b)) % (n - 1n)) + 1n; };
/** Sign as the vault, using its cracked private key k. */
export function vaultSign(c, lvl, k, vault, lockId, id) {
  const { p, n, G } = level(lvl), t = randBelow(n), R = mul(t, G, p), r = R[0] | (R[1] << 64n);
  return { r, s: (t + (challenge(c, vault, lockId, id, r) % n) * k) % n };
}
export function buildDefend(c, key, vault, lockId) {
  return { kind: 'defend', vault, lockId: String(lockId), pk: bytesToHex(key.pk), sig: signPQ(key, defendDigest(c, vault, lockId)) };
}
export function buildRaid(c, lvl, key, k, vault, lockId, home) {
  const { r, s } = vaultSign(c, lvl, k, vault, lockId, key.id);
  return { kind: 'raid', vault, lockId: String(lockId), home, r: String(r), s: String(s), pk: bytesToHex(key.pk), sig: signPQ(key, raidDigest(c, vault, lockId, home, r, s)) };
}
export const callOf = (a) => a.kind === 'defend'
  ? { functionName: 'defend', args: [BigInt(a.vault), BigInt(a.lockId), a.pk, a.sig] }
  : { functionName: 'raid', args: [BigInt(a.vault), BigInt(a.lockId), BigInt(a.home), BigInt(a.r), BigInt(a.s), a.pk, a.sig] };
export const digestOf = (c, a) => a.kind === 'defend' ? defendDigest(c, a.vault, a.lockId) : raidDigest(c, a.vault, a.lockId, a.home, BigInt(a.r), BigInt(a.s));
export const keccakId = (pk) => keccak256(pk);
