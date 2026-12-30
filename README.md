<div align="center">

<img src="docs/banner.svg" alt="KeyRaid" width="100%">

**Break real, tiny crypto keys in your browser. Defend yours with post-quantum signatures on X Layer.**

[![Play](https://img.shields.io/badge/PLAY-keyraid.baserep.xyz-14130F?style=for-the-badge&labelColor=FFD21F)](https://keyraid.baserep.xyz)
[![Contract](https://img.shields.io/badge/X_LAYER_MAINNET-0xecb2…d8a0-14130F?style=for-the-badge&labelColor=FFD21F)](https://web3.okx.com/explorer/x-layer/address/0xecb2e8b6271ed587d6cfdfff39f89edcc1b7d8a0)
[![License](https://img.shields.io/badge/LICENSE-MIT-14130F?style=for-the-badge&labelColor=FFD21F)](LICENSE)

![Solidity](https://img.shields.io/badge/Solidity-0.8.30-555) ![WebAssembly](https://img.shields.io/badge/solver-C_to_WebAssembly-555) ![ML-DSA-65](https://img.shields.io/badge/FIPS_204-ML--DSA--65-555) [![check](https://github.com/Makabeez/keyraid/actions/workflows/check.yml/badge.svg)](https://github.com/Makabeez/keyraid/actions/workflows/check.yml)

<img src="docs/demo.gif" alt="A browser cracks a 56-bit vault key and takes its points" width="100%">

<sub>Recorded in real time on the local test chain (`npm run dev`).</sub>

</div>

## Why

People hear that quantum computers will break wallets, and nothing in their day makes that real. KeyRaid does. You steal from a vault by finding its private key, and you sign every move with a key that has no known quantum shortcut.

**First raid on mainnet:** [`0x1a2945eb…83666d`](https://web3.okx.com/explorer/x-layer/tx/0x1a2945eb3c7f8304aae13e566a5239d71b22994fae6314470f8fb2835c83666d). OKX's explorer labels it as protected by an X Layer post-quantum signature.

## How it plays

1. **Pick a community.** Your browser makes an ML-DSA-65 key. No wallet, gas or sign-up.
2. **Crack.** A vault earns one point a second, for up to six hours. Find its private key and its unbanked points go to your side. The next lock is harder.
3. **Defend.** Three members sign, the points are banked, the vault gets a new and slightly easier lock, and it is closed for ten minutes.

## Check it yourself

No wallet, key or money needed. Node 22.

```sh
npm ci --ignore-scripts
npm run mainnet-check
```

This cracks a key on your machine, then runs `defend` and `raid` against X Layer's **real mainnet precompile** with read-only calls. It also sends two forgeries, which must be refused.

```sh
npm test       # contract tests on a local EVM
npm run dev    # the whole game on a local test chain, http://127.0.0.1:8110
```

## Architecture

```
 browser                                server                     X Layer mainnet
+---------------------------+   POST   +------------------+  tx  +-------------------------------+
| ML-DSA-65 key (local)     | -------> | checks signature | ---> | KeyRaid.sol                   |
| Pollard rho, C -> WASM,   |          | fair-play limits |      |  1. ML-DSA-65 precompile 0100 |
| one worker per CPU core   | <------- | pays the gas     | <--- |  2. vault-key Schnorr check   |
+---------------------------+   board  +------------------+ logs |  3. moves points, new lock    |
                                                                 +-------------------------------+
```

| Part | Built with |
|---|---|
| Contract | Solidity 0.8.30, no dependencies, holds no funds |
| Post-quantum check | X Layer precompile `0x786c617965720000000000000000000000000100` |
| Solver | Pollard rho with distinguished points, C compiled to WebAssembly |
| Client and relayer | Plain JavaScript, `viem`, `@noble/post-quantum` |

## Why a raid cannot be copied

A raid carries two signatures. One is made with the **cracked vault key** over the raider's player id. The other is the raider's own **ML-DSA-65** signature.

```solidity
bytes32 id = _auth(pk, sig, raidDigest(vault, lockId, home, r, s)); // X Layer precompile
if (!_schnorr(v, vault, id, r, s)) revert BadVaultSignature();      // signed with the stolen key
```

Anyone who copies a pending raid has a vault signature that names someone else, so it fails.

Vault keys are never generated. Each lock is a point **hashed to the curve on chain**, so nobody knows its private key until someone finds it, us included.

## What is real, what is simplified

| Part | Status |
|---|---|
| ML-DSA-65 on every move | Real, verified on chain |
| Cracking | Real, on your own processor |
| Vault curve | Secp256k1's equation, `y² = x³ + 7`, with 48 to 62-bit keys instead of 256 |
| Quantum computer | None. Locks fall because they are small |
| Points | No cash value. There is no token |
| Player counts | Count keys, not people. The site leaves out the builder's two test keys |
| Fair play | Our relayer lets one network sign a lock once and add 5 new keys a day. Calling the contract directly bypasses that, at your own gas cost |
| Randomness | From block data. The sequencer could influence it, so it must never guard money |
| Admin power | The deployer can add vaults, 32 at most. No pause, upgrade, removal or score edits |
| Audit | None |

A raid costs about 390,000 gas, roughly 0.000008 OKB.

## Run your own

```sh
node dist/deploy.mjs wallet                 # makes a hot wallet in ~/.config/keyraid/.env, then fund it with a little OKB
node dist/deploy.mjs deploy
node dist/deploy.mjs add "Name" 0xToken
pm2 start ecosystem.config.cjs
```

To verify the source on an explorer, use [`docs/verify-standard-input.json`](docs/verify-standard-input.json) with compiler `v0.8.30+commit.73712a01`.

## Attribution

Built by [Makabeez](https://github.com/Makabeez) for the X Layer Post-Quantum Ecosystem Hackathon, from 30 December 2026. Post-quantum signing by [noble](https://github.com/paulmillr/noble-post-quantum). Fonts: Archivo and Martian Mono, SIL Open Font License. Not affiliated with X Layer, OKX, Pump.fun or the communities shown.

MIT
