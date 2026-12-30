// Runs defend() and raid() against the REAL X Layer mainnet precompile, read-only (eth_call with state overrides).
// No wallet, no gas, no deployment: the contract's code and storage are injected for the length of one call.
import fs from 'fs';import {encodeDeployData,encodeFunctionData,decodeErrorResult} from 'viem';import {bytesToHex} from '@ethereumjs/util';
import {devchain} from './devchain.mjs';import * as core from '../web/core.js';import {Collector,engine} from '../web/solver.js';
const RPC=process.env.RPC_URL||'https://rpc.xlayer.tech';const art=JSON.parse(fs.readFileSync('build/KeyRaid.json')),{levels}=JSON.parse(fs.readFileSync('web/game.json'));
const c=await devchain({chainId:196});const FROM='0x000000000000000000000000000000000000dEaD';await c.fund(FROM);
const d=await c.call({data:encodeDeployData({abi:art.abi,bytecode:art.bytecode,args:[2]})});const address=d.createdAddress.toString(),cfg={chainId:196,address};
for(const n of['A','B'])await c.call({to:address,data:encodeFunctionData({abi:art.abi,functionName:'addVault',args:[n,FROM]})});
const code=await c.rpc('eth_getCode',[address]);const board=async()=>{const{decodeFunctionResult}=await import('viem');return decodeFunctionResult({abi:art.abi,functionName:'board',data:await c.rpc('eth_call',[{to:address,data:encodeFunctionData({abi:art.abi,functionName:'board'})}])})[0]};
const stateDiff=await c.storage(address);
if(code.length<1000||!Object.keys(stateDiff).length)throw Error('local contract state missing: code '+code.length+' slots '+Object.keys(stateDiff).length);
const rpc=async(method,params)=>(await(await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json());
const run=async(label,a,want)=>{const data=encodeFunctionData({abi:art.abi,...core.callOf(a)}),o={[address]:{code,stateDiff}};const r=await rpc('eth_call',[{from:FROM,to:address,data,gas:'0x989680'},'latest',o]);
  let got='accepted';if(r.error){try{got=decodeErrorResult({abi:art.abi,data:r.error.data}).errorName}catch{got=JSON.stringify(r.error).slice(0,200)}}const g=want==='accepted'?await rpc('eth_estimateGas',[{from:FROM,to:address,data},'latest',o]):{};
  const ok=got===want;if(!ok)process.exitCode=1;console.log(ok?'PASS':'FAIL',label,'->',got,g.result?`(${parseInt(g.result)} gas)`:'')};
console.log('X Layer block',parseInt((await rpc('eth_blockNumber',[])).result),'chain',parseInt((await rpc('eth_chainId',[])).result));
const key=core.newKey(),other=core.newKey(),v=(await board())[1],l=levels[v.level],Q=[v.qx,v.qy];
const step=await engine(fs.readFileSync('web/rho.wasm'),l,Q,v.lockId),col=new Collector(l,Q);let k,t=performance.now(),steps=0;while(!k){const s=step();steps+=s.steps;k=col.push(s.points)}
console.log(`cracked a ${l.bits}-bit key in ${((performance.now()-t)/1000).toFixed(1)}s, ${(steps/1e6).toFixed(0)}M steps`);
const defend=core.buildDefend(cfg,key,0,1),raid=core.buildRaid(cfg,l,key,k,1,1,0);
await run('defend with a valid ML-DSA-65 signature',defend,'accepted');
await run('defend signed by someone else',{...defend,sig:core.buildDefend(cfg,other,0,1).sig},'BadPostQuantumSignature');
await run('raid with the cracked key',raid,'accepted');
await run('raid with a wrong vault key',core.buildRaid(cfg,l,key,k+1n,1,1,0),'BadVaultSignature');
