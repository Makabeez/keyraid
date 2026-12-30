import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'fs';
import {encodeFunctionData,decodeFunctionResult,decodeErrorResult,encodeDeployData,createWalletClient,createPublicClient,custom,defineChain} from 'viem';import {privateKeyToAccount,generatePrivateKey} from 'viem/accounts';
import {devchain} from '../tools/devchain.mjs';import * as core from '../web/core.js';import {Collector,engine} from '../web/solver.js';
const art=JSON.parse(fs.readFileSync('build/KeyRaid.json')),{levels}=JSON.parse(fs.readFileSync('web/game.json')),wasm=fs.readFileSync('web/rho.wasm');
async function setup(votes=2,vaults=3){const c=await devchain();const acct=privateKeyToAccount(generatePrivateKey());await c.fund(acct.address);
  const chain=defineChain({id:196,name:'x',nativeCurrency:{name:'OKB',symbol:'OKB',decimals:18},rpcUrls:{default:{http:['http://x']}}});const transport=custom({request:({method,params})=>c.rpc(method,params)},{retryCount:0});
  const w=createWalletClient({account:acct,chain,transport}),pub=createPublicClient({chain,transport,pollingInterval:1,cacheTime:0});
  const h=await w.deployContract({abi:art.abi,bytecode:art.bytecode,args:[votes],gas:9000000n});const address=(await pub.getTransactionReceipt({hash:h})).contractAddress;
  const g={c,cfg:{chainId:196,address},read:(functionName,args=[])=>pub.readContract({address,abi:art.abi,functionName,args}),
   async send(functionName,args){const hash=await w.writeContract({address,abi:art.abi,functionName,args,gas:9000000n});const r=await pub.getTransactionReceipt({hash});if(r.status!=='success'){const e=await c.call({to:address,data:encodeFunctionData({abi:art.abi,functionName,args})});let n='revert';try{n=decodeErrorResult({abi:art.abi,data:'0x'+Buffer.from(e.execResult.returnValue).toString('hex')}).errorName}catch{}throw Error(n)}return r},
   play(a){const{functionName,args}=core.callOf(a);return g.send(functionName,args)},async vault(i){return(await g.read('board'))[0][i]},
   async crack(i){const v=await g.vault(i),l=levels[v.level],Q=[v.qx,v.qy],step=await engine(wasm,l,Q,BigInt(v.lockId)),col=new Collector(l,Q);for(;;){const k=col.push(step().points);if(k)return k}}};
  for(let i=0;i<vaults;i++)await g.send('addVault',['V'+i,'0x0000000000000000000000000000000000000001']);return g}
const fails=(p,n)=>assert.rejects(p,e=>{assert.equal(e.message,n);return true});
test('locks are valid curve points',async()=>{const g=await setup();for(const v of(await g.read('board'))[0]){const p=BigInt(levels[v.level].p);assert.equal(v.level,3);assert.equal(v.qy*v.qy%p,(v.qx**3n+7n)%p)}});
test('contract curves equal the solver curves and have prime order',async()=>{const g=await setup();for(let i=0;i<8;i++){const[p,n,x,y]=await g.read('curve',[BigInt(i)]);const l=levels[i];assert.deepEqual([p,n,x,y].map(String),[l.p,l.n,l.gx,l.gy]);assert.equal(core.mul(n,[x,y],p),null);assert.equal(p%4n,3n)}});
test('shield: distinct signers bank the pot, then the vault is closed',async()=>{const g=await setup(2);g.c.time+=100;const a=core.newKey(),b=core.newKey();
  const r=await g.play(core.buildDefend(g.cfg,a,0,1));console.log('   defend gas (first action)',r.gasUsed);
  await fails(g.play(core.buildDefend(g.cfg,a,0,1)),'AlreadyVoted');await g.play(core.buildDefend(g.cfg,b,0,1));
  const v=await g.vault(0);assert.equal(v.score,100n);assert.equal(v.shields,1);assert.equal(v.level,2);assert.equal(v.lockId,2n);assert.equal(v.members,2);assert.equal(v.votes,0);
  await fails(g.play(core.buildDefend(g.cfg,a,0,1)),'StaleLock');await fails(g.play(core.buildDefend(g.cfg,a,0,2)),'Shielded');
  g.c.time+=599;await fails(g.play(core.buildDefend(g.cfg,a,0,2)),'Shielded');g.c.time+=1;await g.play(core.buildDefend(g.cfg,a,0,2));assert.equal(await g.read('potOf',[0n]),0n);
  await fails(g.play(core.buildDefend(g.cfg,b,0,2)),'PotTooSmall')});
test('raid: real crack steals the pot; copies, wrong keys and replays fail',async()=>{const g=await setup(2);g.c.time+=200;const a=core.newKey(),thief=core.newKey();const k=await g.crack(1);const v=await g.vault(1),l=levels[v.level];
  const good=core.buildRaid(g.cfg,l,a,k,1,1,0);
  await fails(g.play(core.buildRaid(g.cfg,l,a,k+1n,1,1,0)),'BadVaultSignature');
  const copy={...good,pk:'0x'+Buffer.from(thief.pk).toString('hex')};copy.sig=core.signPQ(thief,core.digestOf(g.cfg,copy));await fails(g.play(copy),'BadVaultSignature');
  await fails(g.play({...good,home:2}),'BadPostQuantumSignature');await fails(g.play({...good,home:1}),'OwnVault');await fails(g.play({...good,home:9}),'BadVault');await fails(g.play({...good,pk:good.pk.slice(0,-2)}),'BadKeyLength');
  const r=await g.play(good);console.log('   raid gas',r.gasUsed);
  const[bv]=await g.read('board');assert.equal(bv[0].score,200n);assert.equal(bv[0].raidsWon,1);assert.equal(bv[1].raidsLost,1);assert.equal(bv[1].level,4);assert.equal(bv[1].lockId,2n);assert.equal(bv[1].score,0n);
  await fails(g.play(good),'StaleLock');g.c.time+=60;await fails(g.play(core.buildDefend(g.cfg,a,1,2)),'WrongHome')});
test('schnorr check agrees with the reference on every level, for good and bad signatures',async()=>{
  // Uses known keys written straight into a harness, so high levels need no cracking.
  const solc=(await import('solc')).default;const src=fs.readFileSync('contracts/KeyRaid.sol','utf8')+`\ncontract H is KeyRaid(1){function set(uint8 l,uint64 x,uint64 y)external{_vaults.push();_names.push("h");Vault storage v=_vaults[_vaults.length-1];v.level=l;v.qx=x;v.qy=y;v.lockId=5;}function ok(uint256 i,bytes32 id,uint128 r,uint64 s)external view returns(bool,uint256){uint256 g=gasleft();bool b=_schnorr(_vaults[i],i,id,r,s);return(b,g-gasleft());}}`;
  const o=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{h:{content:src}},settings:{optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}})));const H=o.contracts.h.H;
  const c=await devchain();const d=await c.call({data:'0x'+H.evm.bytecode.object});const to=d.createdAddress.toString();const cfg={chainId:196,address:to};const id=core.newKey().id;let max=0n;
  for(let l=0;l<8;l++){const L=core.level(levels[l]);const k=(BigInt('0x'+Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('hex'))%(L.n-1n))+1n;const Q=core.mul(k,L.G,L.p);
    await c.call({to,data:encodeFunctionData({abi:H.abi,functionName:'set',args:[l,Q[0],Q[1]]})});
    for(let j=0;j<12;j++){const{r,s}=core.vaultSign(cfg,levels[l],k,l,5n,id);const chk=async(r,s)=>{const q=await c.call({to,data:encodeFunctionData({abi:H.abi,functionName:'ok',args:[BigInt(l),id,r,s]})});const[b,g]=decodeFunctionResult({abi:H.abi,functionName:'ok',data:'0x'+Buffer.from(q.execResult.returnValue).toString('hex')});if(g>max)max=g;return b};
      assert.equal(await chk(r,s),true);assert.equal(await chk(r,(s+1n)%L.n),false);assert.equal(await chk(r^1n,s),false);if(s+L.n<2n**64n)assert.equal(await chk(r,s+L.n),false)}}
  console.log('   max schnorr gas',max)});
test('pot cap, streaks, owner limits, missing precompile',async()=>{const g=await setup(1);const a=core.newKey();g.c.time+=86400*2;assert.equal(await g.read('potOf',[0n]),21600n);await g.play(core.buildDefend(g.cfg,a,0,1));assert.equal((await g.read('players',[a.id]))[2],1);
  g.c.time+=86400;await g.play(core.buildDefend(g.cfg,a,0,2));assert.equal((await g.read('players',[a.id]))[2],2);g.c.time+=86400*3;await g.play(core.buildDefend(g.cfg,a,0,3));assert.equal((await g.read('players',[a.id]))[2],1);assert.equal(await g.read('playerCount'),1n);assert.equal(await g.read('pqActions'),3n);
  const r=await g.c.call({to:g.cfg.address,data:encodeFunctionData({abi:art.abi,functionName:'addVault',args:['x','0x0000000000000000000000000000000000000001']})});assert.equal(decodeErrorResult({abi:art.abi,data:'0x'+Buffer.from(r.execResult.returnValue).toString('hex')}).errorName,'NotOwner')});
