import game from './game.json'; import { T } from './text.js'; import { newKey, buildDefend, buildRaid } from './core.js'; import { Collector, expectedSteps } from './solver.js'; import { practice } from './practice.js';
import { bytesToHex, hexToBytes } from 'viem';
const $ = (id) => document.getElementById(id), L = game.levels, EXPLORER = 'https://web3.okx.com/explorer/x-layer/tx/';
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: the key lives for this visit */ } } };
let lang = store.get('kr.lang') ?? (navigator.language?.startsWith('zh') ? 'zh' : 'en'), t = T[lang];
let key = (() => { const s = store.get('kr.seed'); if (/^0x[0-9a-f]{64}$/.test(s ?? '')) return newKey(hexToBytes(s)); const k = newKey(); store.set('kr.seed', bytesToHex(k.seed)); return k; })();
let S = null, skew = 0, home = null, locked = false, signedLocks = {}, hunt = null, api, noticeTimer;
const forced = new URLSearchParams(location.search).has('practice') || location.protocol === 'file:' || !!window.KEYRAID_PRACTICE;
const live = { state: async () => { const r = await fetch('/api/state', { cache: 'no-store' }); if (!r.ok) throw Error('Network'); return r.json(); },
  play: async (a) => { let r; try { r = await fetch('/api/play', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }); } catch { throw Error('Network'); } const j = await r.json().catch(() => ({ error: 'Network' })); if (!r.ok) throw Error(j.error); return j; } };
const now = () => Date.now() / 1000 + skew, fmt = (n) => Math.floor(Number(n)).toLocaleString(lang), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pot = (v) => Math.max(0, Math.min(21600, now() - v.accrueFrom)), homeKey = () => `kr.home.${S.address}.${key.id.slice(0, 18)}`, errText = (e) => t.err[e.message] ?? t.err.Network;
function notice(text, tx) { $('notice').replaceChildren(text); if (tx) { const a = Object.assign(document.createElement('a'), { href: EXPLORER + tx, target: '_blank', rel: 'noopener', textContent: t.tx }); $('notice').append(' ', a); } $('notice').hidden = !text; clearTimeout(noticeTimer); if (text) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 12000); }
function chooseHome(i) { if (locked) return; home = i; store.set(homeKey(), String(i)); draw(); }
function lockHome() { if (!locked) { locked = true; store.set(homeKey(), home + '!'); } }

function words() { document.documentElement.lang = lang; for (const [id, k] of [['h1', 'h1'], ['sub', 'sub'], ['howBtn', 'how'], ['keyBtn', 'key'], ['lang', 'other'], ['feedT', 'feed'], ['topT', 'top'], ['foot', 'foot']]) $(id).textContent = t[k]; $('mode').textContent = t.practice; }
let boardSig = '';
function draw() {
  if (!S) return; $('mode').hidden = !api.practice;
  const sides = $('sides'), sideSig = lang + home + locked + S.vaults.map((v) => v.name); // rebuild only on change, so taps are never lost
  if (sides.dataset.sig !== sideSig) { sides.dataset.sig = sideSig; sides.replaceChildren(Object.assign(document.createElement('span'), { textContent: t.side }), ...S.vaults.map((v, i) => { const b = Object.assign(document.createElement('button'), { className: 'side', textContent: v.name, disabled: locked && home !== i }); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(home === i)); b.onclick = () => chooseHome(i); return b; })); }
  const sig = lang + home + locked + JSON.stringify([S.vaults, signedLocks]);
  if (sig !== boardSig) { boardSig = sig;
    $('board').replaceChildren(...S.vaults.map((v, i) => { const e = document.createElement('article'); e.className = 'vault'; e.style.setProperty('--c', `var(--c${i % 8})`);
      const ticks = Array.from({ length: 8 }, (_, k) => { const a = (k - 3.5) * 13 * Math.PI / 180; return `<line x1="${100 + 62 * Math.sin(a)}" y1="${100 + 62 * Math.cos(a)}" x2="${100 + 74 * Math.sin(a)}" y2="${100 + 74 * Math.cos(a)}" stroke="${7 - k <= v.level ? 'var(--c)' : 'var(--line)'}" stroke-width="7"/>`; }).join('');
      e.innerHTML = `<h3>${esc(v.name)}</h3><div class="score"><b>${fmt(v.score)}</b></div><div class="home">${i === home ? esc(t.yours) : ''}</div><svg class="dial" viewBox="0 0 200 200" role="img"><circle cx="100" cy="100" r="90" stroke="var(--line)" stroke-width="12"/><circle class="ring" cx="100" cy="100" r="90" stroke="var(--c)" stroke-width="12" stroke-dasharray="565.5" transform="rotate(-90 100 100)"/><text class="pot" x="100" y="102"></text><text class="cap" x="100" y="124"></text>${ticks}</svg><p class="key">${L[v.level].bits}-${esc(t.bits)}, ${esc(t.signs(v.votes, S.shieldVotes))}<br>${esc(t.pub)} ${v.qx} ${v.qy}</p><button></button>`;
      e.querySelector('.score').append(' ' + t.pts); e.querySelector('.score').style.cssText = 'grid-row:2;grid-column:1/-1'; e.querySelector('button').onclick = () => (i === home ? defend(i) : raid(i)); return e; }));
    $('feed').replaceChildren(...(S.feed.length ? S.feed.map((f) => { const li = document.createElement('li'), n = (x) => S.vaults[x]?.name ?? '?'; const txt = f.e === 'Cracked' ? t.fCr(n(f.byVault), n(f.vault), fmt(f.stolen), L[f.level].bits) : f.e === 'ShieldUp' ? t.fSh(n(f.vault), fmt(f.banked)) : t.fDe(n(f.vault)); const s = document.createElement(f.tx ? 'a' : 'span'); s.textContent = txt; if (f.tx) Object.assign(s, { href: EXPLORER + f.tx, target: '_blank', rel: 'noopener' }); const tm = document.createElement('time'); tm.dataset.t = f.t; li.append(s, tm); return li; }) : [Object.assign(document.createElement('li'), { textContent: t.none })]));
    $('top').replaceChildren(...S.top.filter((p) => p.raids).map((p) => { const li = document.createElement('li'); li.append(`${p.id.slice(2, 8)} (${S.vaults[p.home]?.name ?? '?'})`, Object.assign(document.createElement('span'), { textContent: fmt(p.stolen) })); return li; })); $('topT').hidden = !$('top').children.length;
    const rows = [[t.players, S.stats?.keys ?? S.players], [t.today, S.stats?.today], [t.returned, S.stats?.returned], [t.actions, S.actions], [t.cracked, S.counts.cracked], [t.team, S.stats?.team || undefined]].filter((r) => r[1] !== undefined); $('stats').replaceChildren(...rows.flatMap(([a, b]) => [Object.assign(document.createElement('dt'), { textContent: a }), Object.assign(document.createElement('dd'), { textContent: fmt(b) })]));
  } clock();
}
function clock() {
  if (!S) return;
  [...$('board').children].forEach((e, i) => { const v = S.vaults[i], wait = v.accrueFrom - now(), p = pot(v), q = (s) => e.querySelector(s), b = q('button'), shut = wait > 0;
    q('.pot').textContent = shut ? `${Math.floor(wait / 60)}:${String(Math.floor(wait % 60)).padStart(2, '0')}` : fmt(p); q('.cap').textContent = shut ? t.shield : t.unbanked; q('.ring').style.strokeDashoffset = 565.5 * (1 - (shut ? wait / 600 : p / 21600));
    const mine = i === home, done = mine && signedLocks[i] === v.lockId; b.disabled = shut || p < 30 || done || busy; b.textContent = shut ? t.closed : done ? t.signed : p < 30 ? t.small : mine ? t.defend : t.crack; });
  document.querySelectorAll('time[data-t]').forEach((e) => { const s = Math.max(0, now() - e.dataset.t); e.textContent = new Intl.RelativeTimeFormat(lang, { style: 'narrow' }).format(...(s < 60 ? [-Math.floor(s), 'second'] : s < 3600 ? [-Math.floor(s / 60), 'minute'] : s < 86400 ? [-Math.floor(s / 3600), 'hour'] : [-Math.floor(s / 86400), 'day'])); });
}
let busy = false, down = false;
async function sync() {
  try { S = await api.state(); skew = S.time - Date.now() / 1000 + (S.ageMs ?? 0) / 1000; if (down) { down = false; notice(''); } } catch { if (!down) { down = true; notice(t.offline); } return; }
  if (home === null) { const h = /^(\d+)(!?)$/.exec(store.get(homeKey()) ?? ''); if (h && S.vaults[h[1]]) { home = +h[1]; locked = !!h[2]; } }
  if (hunt && !hunt.k && S.vaults[hunt.i].lockId !== hunt.lockId) endHunt('lost'); draw();
}
async function defend(i) {
  const v = S.vaults[i]; busy = true; clock(); notice(t.signing); await new Promise((r) => setTimeout(r, 30));
  try { const r = await api.play(buildDefend(S, key, i, v.lockId)); lockHome(); signedLocks[i] = v.lockId; notice(r.banked !== undefined ? t.shieldUp : t.defended, r.tx); }
  catch (e) { if (e.message === 'AlreadyVoted') signedLocks[i] = v.lockId; notice(errText(e)); } busy = false; await sync();
}

// ------------------------------------------------------------ cracking
let wasm; const loadWasm = async () => (wasm ??= window.KEYRAID_WASM ? Uint8Array.from(atob(window.KEYRAID_WASM), (c) => c.charCodeAt(0)).buffer : await (await fetch('rho.wasm')).arrayBuffer());
const makeWorker = () => window.KEYRAID_WORKER ? new Worker(URL.createObjectURL(new Blob([window.KEYRAID_WORKER], { type: 'text/javascript' }))) : new Worker('worker.js', { type: 'module' });
const btn = (text, on, cls = '') => { const b = Object.assign(document.createElement('button'), { textContent: text, className: cls }); b.onclick = on; return b; };
function bitsView(k, n) { const s = k === undefined ? null : k.toString(2).padStart(n, '0'); const g = $('bits'); if (g.children.length !== n) g.replaceChildren(...Array.from({ length: n }, () => document.createElement('i'))); for (let i = 0; i < n; i++) if (s || Math.random() < 0.35) g.children[i].textContent = s ? s[i] : Math.random() < 0.5 ? '0' : '1'; }
function pickSide(i) { // first-time players choose here, then the crack starts at once
  sheet(`<h2>${t.pickT}</h2><p>${t.pick}</p>`, ...S.vaults.flatMap((v, j) => j === i ? [] : [btn(v.name, () => { $('info').close(); chooseHome(j); raid(i); })]));
}
async function raid(i) {
  if (home === null) return pickSide(i);
  const v = S.vaults[i], lvl = L[v.level], h = hunt = { i, lockId: v.lockId, lvl, name: v.name, steps: 0, t0: performance.now(), workers: [], home };
  $('bits').className = ''; $('cEnd').hidden = true; $('cWhere').textContent = t.cWhere(v.name, lvl.bits); $('cTitle').textContent = t.searching; $('cStat').textContent = ''; $('cBar').style.transform = 'scaleX(0)'; $('cActs').replaceChildren(btn(t.stop, () => endHunt('stop'))); $('crack').showModal(); bitsView(undefined, lvl.bits);
  const Q = [BigInt(v.qx), BigInt(v.qy)], col = new Collector(lvl, Q), want = expectedSteps(lvl), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  try { const bytes = await loadWasm(); if (hunt !== h) return; const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency ?? 2) - 1));
    for (let w = 0; w < n; w++) { const k = makeWorker(); h.workers.push(k); k.onerror = () => endHunt('error'); k.onmessage = ({ data }) => { if (hunt !== h || h.k) return; h.steps += data.steps; for (const p of data.points) { const f = col.push(p); if (f) { h.k = f; return found(h); } } }; k.postMessage({ wasm: bytes, lvl, Q, lockId: BigInt(v.lockId) }); }
  } catch { endHunt('error'); return; }
  h.timer = setInterval(() => { if (hunt !== h || h.k) return; const s = (performance.now() - h.t0) / 1000, f = h.steps / want; if (!calm) bitsView(undefined, lvl.bits); $('cBar').style.transform = `scaleX(${Math.min(1, f)})`; if (h.steps) $('cStat').textContent = t.stat(fmt(h.steps / 1e6), (h.steps / s / 1e6).toFixed(1), f <= 1 ? t.pct(Math.round(f * 100)) : t.unlucky); }, 90);
}
const quiet = (h) => { clearInterval(h.timer); h.workers.forEach((w) => w.terminate()); h.workers = []; };
function closeCrack() { hunt = null; if ($('crack').open) $('crack').close(); }
function endHunt(why) { const h = hunt; if (!h) return; quiet(h); if (why === 'stop') return closeCrack(); if (why === 'error') { closeCrack(); return notice(t.err.Network); } $('bits').className = 'lost'; $('cTitle').textContent = t.lostT; $('cStat').textContent = t.lost; $('cActs').replaceChildren(btn(t.close, closeCrack, 'go')); }
async function found(h) {
  quiet(h); h.secs = (performance.now() - h.t0) / 1000; bitsView(h.k, h.lvl.bits); $('bits').className = 'done'; $('cBar').style.transform = 'scaleX(1)'; $('cTitle').textContent = t.found; $('cStat').textContent = t.sending; $('cActs').replaceChildren(); await new Promise((r) => setTimeout(r, 700)); submit(h);
}
async function submit(h) {
  $('cStat').textContent = t.sending; $('cActs').replaceChildren();
  try { const r = await api.play(buildRaid(S, h.lvl, key, h.k, h.i, h.lockId, h.home)); lockHome(); await sync();
    const secs = h.secs < 10 ? h.secs.toFixed(1) : Math.round(h.secs), years = 1.2533 * 2 ** 128 / (h.steps / h.secs) / 31557600, e = Math.floor(Math.log10(years)); $('cTitle').textContent = t.won(fmt(r.stolen)); $('cStat').textContent = '';
    $('cEnd').innerHTML = `<p>${t.signedAs(h.k)}</p><p>${t.real(`${(years / 10 ** e).toFixed(0)} × 10<sup>${e}</sup>`)}</p><p>${t.pq}</p>`; $('cEnd').hidden = false;
    const share = Object.assign(document.createElement('a'), { textContent: t.share, className: 'go', target: '_blank', rel: 'noopener', href: 'https://x.com/intent/post?text=' + encodeURIComponent(t.shareText(h.name, h.lvl.bits, secs)) + (api.practice ? '' : '&url=' + encodeURIComponent(location.origin)) }); const a = [share, btn(t.close, closeCrack)];
    if (r.tx) a.splice(1, 0, Object.assign(document.createElement('a'), { textContent: t.tx, href: EXPLORER + r.tx, target: '_blank', rel: 'noopener' })); $('cActs').replaceChildren(...a);
  } catch (e) { $('cStat').textContent = errText(e); $('cActs').replaceChildren(...(['Network', 'Busy', 'RelayerEmpty'].includes(e.message) || !t.err[e.message] ? [btn(t.retry, () => submit(h), 'go')] : []), btn(t.close, closeCrack)); sync(); }
}
$('crack').addEventListener('cancel', (e) => { e.preventDefault(); if (hunt && !hunt.k) endHunt('stop'); else if ($('cActs').children.length) closeCrack(); });

// ------------------------------------------------------------ sheets
function sheet(html, ...acts) { $('infoBody').innerHTML = html; $('infoActs').replaceChildren(...acts); if (!$('info').open) $('info').showModal(); }
$('howBtn').onclick = () => sheet(t.howBody, btn(t.close, () => $('info').close(), 'go'));
$('keyBtn').onclick = () => { sheet(t.keyBody + '<textarea id="seed" spellcheck="false" autocomplete="off"></textarea><p id="seedMsg" role="status"></p>', btn(t.copy, async () => { try { await navigator.clipboard.writeText(bytesToHex(key.seed)); $('seedMsg').textContent = t.copied; } catch { $('seed').select(); } }, 'go'), btn(t.restore, () => { const s = $('seed').value.trim().toLowerCase(); if (!/^0x[0-9a-f]{64}$/.test(s)) { $('seedMsg').textContent = t.badKey; return; } key = newKey(hexToBytes(s)); store.set('kr.seed', s); home = null; locked = false; signedLocks = {}; $('info').close(); sync(); }), btn(t.close, () => $('info').close())); $('seed').value = bytesToHex(key.seed); };
$('lang').onclick = () => { lang = lang === 'en' ? 'zh' : 'en'; t = T[lang]; store.set('kr.lang', lang); words(); draw(); };
words(); api = forced ? practice(L) : live; await sync(); setInterval(clock, 500); setInterval(sync, 3000);
