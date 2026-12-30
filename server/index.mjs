// KeyRaid server: static site, cached board and gasless relayer. One process, one hot wallet with little OKB.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { isIPv6 } from 'node:net'; import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http as rpcHttp, defineChain, isHex, decodeEventLog, formatEther, BaseError, ContractFunctionRevertedError } from 'viem';
import { privateKeyToAccount } from 'viem/accounts'; import { keccak256 } from 'viem';
import { callOf, digestOf, verifyPQ } from '../web/core.js';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PUB = path.join(ROOT, 'public');
const env = (k, d) => process.env[k] ?? d; const need = (k) => process.env[k] || (console.error('Missing ' + k), process.exit(1));
const RPC = env('RPC_URL', 'https://rpc.xlayer.tech'), PORT = +env('PORT', 8110), HOST = env('HOST', '127.0.0.1'), DATA = env('DATA_DIR', path.join(ROOT, 'data'));
const address = need('CONTRACT'), chainId = +env('CHAIN_ID', 196), START = BigInt(env('START_BLOCK', '0')), TRUST_CF = env('TRUST_CF', '0') === '1';
const DAILY = +env('MAX_TX_PER_DAY', 20000), PER_IP = +env('MAX_PER_IP_HOUR', 60), PER_KEY = +env('MAX_PER_KEY_HOUR', 30), FLOOR = BigInt(env('MIN_BALANCE_WEI', '1000000000000000'));
const NEW_KEYS = +env('NEW_KEYS_PER_NET_DAY', 5), TEAM = new Set(env('TEAM_KEYS', '').toLowerCase().split(',').filter(Boolean));
const { abi } = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/game.json')));
const chain = defineChain({ id: chainId, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const account = privateKeyToAccount(need('RELAYER_PRIVATE_KEY')); delete process.env.RELAYER_PRIVATE_KEY;
const transport = rpcHttp(RPC, { timeout: 12000, retryCount: 1 }), pub = createPublicClient({ chain, transport, pollingInterval: 700, cacheTime: 0 }), wallet = createWalletClient({ account, chain, transport });
const str = (_, v) => typeof v === 'bigint' ? v.toString() : v;

// ---------------------------------------------------------------- board and event feed
fs.mkdirSync(DATA, { recursive: true }); const FILE = path.join(DATA, address.toLowerCase() + '.v2.json');
const blank = () => ({ cursor: String(START), feed: [], players: {}, days: {}, seen: {}, counts: { defended: 0, cracked: 0, shields: 0 } });
let db = blank(), short = 0, rebuilt = 0;
try { db = JSON.parse(fs.readFileSync(FILE)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); };
let board = null, boardAt = 0;
async function refresh() {
  const [vaults, names, time] = await pub.readContract({ address, abi, functionName: 'board' });
  const [players, actions] = await Promise.all(['playerCount', 'pqActions'].map((functionName) => pub.readContract({ address, abi, functionName })));
  board = { time: Number(time), players, actions, vaults: vaults.map((v, i) => ({ ...v, name: names[i] })) }; boardAt = Date.now();
}
const blockTimes = new Map();
const REWIND = 60n; // re-read the last blocks each time: public nodes can lag and briefly return no logs
async function index() { // the public node allows at most 100 blocks per eth_getLogs
  const head = await pub.getBlockNumber(); let from = BigInt(db.cursor) - REWIND, n = 0; if (from < START) from = START;
  while (from <= head && n++ < 40) {
    const to = from + 99n > head ? head : from + 99n, logs = await pub.getLogs({ address, fromBlock: from, toBlock: to });
    let news = 0;
    for (const l of logs) {
      const uid = `${l.transactionHash}:${l.logIndex}`; if (db.seen[uid]) continue;
      const { eventName: e, args: a } = decodeEventLog({ abi, data: l.data, topics: l.topics });
      if (!['Defended', 'Cracked', 'ShieldUp'].includes(e)) continue;
      if (!blockTimes.has(l.blockNumber)) blockTimes.set(l.blockNumber, Number((await pub.getBlock({ blockNumber: l.blockNumber })).timestamp));
      const t = blockTimes.get(l.blockNumber), day = new Date(t * 1000).toISOString().slice(0, 10);
      if (e === 'Defended' || e === 'Cracked') { (db.days[day] ??= {})[a.player] = 1; const p = (db.players[a.player] ??= { home: Number(e === 'Defended' ? a.vault : a.byVault), raids: 0, defenses: 0, stolen: 0 }); if (e === 'Cracked') { p.raids++; p.stolen += Number(a.stolen); db.counts.cracked++; } else { p.defenses++; db.counts.defended++; } }
      if (e === 'ShieldUp') db.counts.shields++;
      db.seen[uid] = Number(l.blockNumber); news++; db.feed.unshift({ e, t, tx: l.transactionHash, ...JSON.parse(JSON.stringify(a, str)) });
    }
    db.feed.sort((x, y) => y.t - x.t); db.feed.length = Math.min(db.feed.length, 60); from = to + 1n; if (from > BigInt(db.cursor)) db.cursor = String(from);
    for (const k in db.seen) if (BigInt(db.seen[k]) < from - 400n) delete db.seen[k]; if (news) save();
  }
  if (blockTimes.size > 500) blockTimes.clear();
  // The contract counts every move itself. If our copy stays short of it, rebuild from the first block.
  short = from > head && db.counts.defended + db.counts.cracked < Number(board.actions) ? short + 1 : 0;
  if (short >= 10 && Date.now() - rebuilt > 60e3) { console.error('index is missing moves, rebuilding'); db = blank(); short = 0; rebuilt = Date.now(); }
}
let busy = false; async function tick() { if (busy) return; busy = true; try { await refresh(); await index(); } catch (e) { console.error('tick', e.shortMessage ?? e.message); } finally { busy = false; } }

// ---------------------------------------------------------------- relayer
const hits = new Map(); let sentToday = 0, today = '';
const allow = (k, max) => { const now = Date.now(), a = (hits.get(k) ?? []).filter((t) => now - t < 3600e3); if (a.length >= max) { hits.set(k, a); return false; } a.push(now); hits.set(k, a); return true; };
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some((t) => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();
class Bad extends Error { constructor(code, status = 400) { super(code); this.status = status; } }
const uint = (v, bits) => { if (!/^\d{1,40}$/.test(String(v))) throw new Bad('BadRequest'); const b = BigInt(v); if (b >= 1n << BigInt(bits)) throw new Bad('BadRequest'); return b; };
function parse(b) {
  if (!b || !['defend', 'raid'].includes(b.kind)) throw new Bad('BadRequest');
  if (!isHex(b.pk) || b.pk.length !== 2 + 1952 * 2 || !isHex(b.sig) || b.sig.length !== 2 + 3309 * 2) throw new Bad('BadRequest');
  const a = { kind: b.kind, vault: Number(uint(b.vault, 8)), lockId: String(uint(b.lockId, 64)), pk: b.pk, sig: b.sig };
  if (a.kind === 'raid') Object.assign(a, { home: Number(uint(b.home, 8)), r: String(uint(b.r, 128)), s: String(uint(b.s, 64)) });
  return a;
}
// One network may sign a given lock once and bring in only a few new keys a day. Networks are kept as salted
// hashes, in memory only. Direct contract calls bypass this, which the README says plainly.
const SALT = crypto.randomBytes(16), signed = new Map(), fresh = new Map();
export const network = (ip) => { let a = String(ip).replace(/^::ffff:/i, ''); if (isIPv6(a)) { const [h, t = ''] = a.split('::'), x = h ? h.split(':') : [], y = t ? t.split(':') : []; a = [...x, ...(a.includes('::') ? Array(8 - x.length - y.length).fill('0') : []), ...y].slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':'); } return crypto.createHash('sha256').update(SALT).update(a).digest('base64url').slice(0, 16); };
function fair(net, id, a) {
  const today = new Date().toISOString().slice(0, 10), lock = `${a.vault}:${a.lockId}`;
  if (a.kind === 'defend' && (signed.get(lock)?.get(net) ?? id) !== id) throw new Bad('SameNetwork', 409);
  if (!db.players[id]) { const k = today + net, s = fresh.get(k) ?? new Set(); if (!s.has(id) && s.size >= NEW_KEYS) throw new Bad('TooManyKeys', 429); for (const o of fresh.keys()) if (!o.startsWith(today)) fresh.delete(o); s.add(id); fresh.set(k, s); }
  return () => { if (a.kind !== 'defend') return; if (!signed.has(lock)) signed.set(lock, new Map()); signed.get(lock).set(net, id); if (signed.size > 400) signed.delete(signed.keys().next().value); };
}
let queue = Promise.resolve(); let depth = 0; const inflight = new Set();
const serial = (f) => { const p = queue.then(f, f); queue = p.catch(() => {}); return p; };
async function play(a, ip) {
  const id = keccak256(a.pk), v = board?.vaults[a.vault];
  if (!v) throw new Bad('BadVault'); if (String(v.lockId) !== a.lockId && BigInt(a.lockId) < BigInt(v.lockId)) throw new Bad('StaleLock');
  if (!allow('ip:' + ip, PER_IP)) throw new Bad('SlowDown', 429);
  if (!verifyPQ(a.pk, digestOf({ chainId, address }, a), a.sig)) throw new Bad('BadPostQuantumSignature');
  if (!allow('key:' + id, PER_KEY)) throw new Bad('SlowDown', 429);
  const net = network(ip), remember = fair(net, id, a);
  const day = new Date().toISOString().slice(0, 10); if (day !== today) { today = day; sentToday = 0; }
  if (sentToday >= DAILY) throw new Bad('DailyLimit', 503); if (depth > 30) throw new Bad('Busy', 503);
  const tag = `${a.kind === 'defend' ? net : id}:${a.kind}:${a.vault}:${a.lockId}`; if (inflight.has(tag)) throw new Bad('AlreadySent', 409);
  inflight.add(tag); depth++;
  try {
    return await serial(async () => {
      const call = { account, address, abi, ...callOf(a) }; let gas;
      try { gas = await pub.estimateContractGas(call); } catch (e) {
        const r = e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError); if (r) throw new Bad(r.data?.errorName ?? 'Reverted', 409); throw e;
      }
      if (await pub.getBalance({ address: account.address }) < FLOOR) throw new Bad('RelayerEmpty', 503);
      sentToday++;
      const hash = await wallet.writeContract({ ...call, gas: gas + 400000n, nonce: await pub.getTransactionCount({ address: account.address, blockTag: 'pending' }) });
      const rec = await pub.waitForTransactionReceipt({ hash, timeout: 25000 });
      if (rec.status !== 'success') throw new Bad('TooLate', 409); // someone else changed the lock first
      remember(); tick(); const out = { tx: hash }; // report what really happened, from the receipt
      for (const l of rec.logs) { const { eventName: e, args: x } = decodeEventLog({ abi, data: l.data, topics: l.topics }); if (e === 'ShieldUp') out.banked = x.banked; if (e === 'Cracked') out.stolen = x.stolen; }
      return out;
    });
  } finally { inflight.delete(tag); depth--; }
}

// ---------------------------------------------------------------- http
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body, str)); };
// The builder's own test keys never count as players.
function stats() {
  const days = Object.values(db.days), seen = {}; for (const d of days) for (const k of Object.keys(d)) if (!TEAM.has(k)) seen[k] = (seen[k] ?? 0) + 1;
  const today = db.days[new Date().toISOString().slice(0, 10)] ?? {}, v = Object.values(seen);
  return { keys: v.length, returned: v.filter((n) => n > 1).length, today: Object.keys(today).filter((k) => !TEAM.has(k)).length, team: Object.keys(db.players).filter((k) => TEAM.has(k)).length };
}
const state = () => ({ chainId, address, shieldVotes, ageMs: Date.now() - boardAt, ...board, feed: db.feed.slice(0, 25), counts: db.counts, stats: stats(), top: Object.entries(db.players).filter(([id]) => !TEAM.has(id)).map(([id, p]) => ({ id, ...p })).sort((x, y) => y.stolen - x.stolen || y.defenses - x.defenses).slice(0, 10), daily: Object.fromEntries(Object.entries(db.days).map(([d, p]) => [d, Object.keys(p).length])) });
let shieldVotes;
http.createServer(async (req, res) => {
  try {
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/state') return board ? send(res, 200, state()) : send(res, 503, { error: 'Starting' });
    if (url.pathname === '/api/health') return send(res, board && Date.now() - boardAt < 60e3 ? 200 : 503, { ageMs: Date.now() - boardAt, relayer: account.address, balance: formatEther(await pub.getBalance({ address: account.address })), sentToday });
    if (url.pathname === '/api/play') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      let n = 0; const parts = []; for await (const d of req) { n += d.length; if (n > 24000) throw new Bad('TooLarge', 413); parts.push(d); }
      let b; try { b = JSON.parse(Buffer.concat(parts)); } catch { throw new Bad('BadRequest'); }
      const ip = (TRUST_CF && req.headers['cf-connecting-ip']) || req.socket.remoteAddress;
      return send(res, 200, await play(parse(b), ip));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'GET only' });
    const f = path.normalize(path.join(PUB, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream', 'cache-control': /\.(woff2)$/.test(f) ? 'public, max-age=604800' : 'no-cache' }); fs.createReadStream(f).pipe(res);
  } catch (e) { if (!(e instanceof Bad)) console.error('request', e.shortMessage ?? e.message); if (!res.headersSent) send(res, e.status ?? 502, { error: e instanceof Bad ? e.message : 'Network' }); }
}).listen(PORT, HOST, async () => { console.log(`KeyRaid on http://${HOST}:${PORT}  contract ${address}  relayer ${account.address}`); });
shieldVotes = await pub.readContract({ address, abi, functionName: 'shieldVotes' }); await tick(); setInterval(tick, +env('TICK_MS', 3000));
