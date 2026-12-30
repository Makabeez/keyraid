// node deploy.mjs wallet | deploy | add "Name" 0xToken | check     (settings live in ENV_FILE, never printed)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, defineChain, formatEther, isAddress, getAddress, parseEther } from 'viem'; import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), FILE = process.env.ENV_FILE ?? path.join(process.env.HOME, '.config/keyraid/.env'), [cmd, ...args] = process.argv.slice(2);
const die = (m) => { console.error('STOP: ' + m); process.exit(1); };
const cfg = fs.existsSync(FILE) ? Object.fromEntries(fs.readFileSync(FILE, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : {};
const save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, Object.entries(cfg).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 }); fs.chmodSync(FILE, 0o600); };
if (!cfg.RELAYER_PRIVATE_KEY) { if (cmd !== 'wallet') die('no wallet yet, run "wallet" first'); cfg.RELAYER_PRIVATE_KEY = generatePrivateKey(); save(); }
const account = privateKeyToAccount(cfg.RELAYER_PRIVATE_KEY), RPC = process.env.RPC_URL ?? cfg.RPC_URL ?? 'https://rpc.xlayer.tech';
const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 1000 }), w = createWalletClient({ account, chain, transport: http(RPC) }), art = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/KeyRaid.json')));
if (await pub.getChainId() !== 196) die('this node is not X Layer mainnet');
const balance = await pub.getBalance({ address: account.address }), wait = async (hash) => { const r = await pub.waitForTransactionReceipt({ hash, timeout: 90000 }); if (r.status !== 'success') die('transaction failed ' + hash); return r; };
const addVault = async (name, token) => { if (!isAddress(token)) die(`bad token address for ${name}`); if (!name || Buffer.byteLength(name) > 24) die('name must be 1 to 24 bytes'); if ((await pub.getCode({ address: token }) ?? '0x') === '0x') die(`${token} (${name}) is not a contract on X Layer`); const [vs] = await pub.readContract({ address: cfg.CONTRACT, abi: art.abi, functionName: 'board' }); if (vs.some((v) => v.token.toLowerCase() === token.toLowerCase())) return console.log('already there:', name); const r = await wait(await w.writeContract({ address: cfg.CONTRACT, abi: art.abi, functionName: 'addVault', args: [name, getAddress(token)], gas: 700000n })); console.log('added', name, r.transactionHash); };
if (cmd === 'wallet' || cmd === 'check') { console.log('Game wallet:', account.address, '\nBalance:', formatEther(balance), 'OKB', '\nContract:', cfg.CONTRACT ?? 'not deployed'); }
else if (cmd === 'deploy') {
  if (cfg.CONTRACT) die('already deployed at ' + cfg.CONTRACT); if (balance < parseEther('0.002')) die('fund the game wallet first, balance is ' + formatEther(balance) + ' OKB');
  const votes = Number(process.env.SHIELD_VOTES ?? 3); if (!(votes >= 1 && votes <= 50)) die('bad SHIELD_VOTES');
  const r = await wait(await w.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [votes] })); Object.assign(cfg, { CONTRACT: r.contractAddress, START_BLOCK: String(r.blockNumber) }); save(); console.log('Deployed', r.contractAddress, 'tx', r.transactionHash, 'gas', String(r.gasUsed));
} else if (cmd === 'add') { if (!cfg.CONTRACT) die('deploy first'); await addVault(args[0], args[1] ?? ''); }
else die('use: wallet, deploy, add "Name" 0xToken, check');
