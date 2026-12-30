// Local chain for tests: a real EVM plus X Layer's ML-DSA-65 precompile, reimplemented with noble.
import http from 'http';import {createVM,runTx} from '@ethereumjs/vm';import {createEVM} from '@ethereumjs/evm';
import {createCustomCommon,Mainnet,Hardfork} from '@ethereumjs/common';import {createTxFromRLP} from '@ethereumjs/tx';import {createBlock} from '@ethereumjs/block';
import {createAddressFromString,createAccount,hexToBytes,bytesToHex} from '@ethereumjs/util';import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js';
const ADDR='0x786c617965720000000000000000000000000100';
const pad=h=>'0x'+h.replace(/^0x/,'').padStart(64,'0');
export async function devchain({chainId=196,time=1767000000}={}){
  const common=createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Cancun});
  const evm=await createEVM({common,customPrecompiles:[{address:ADDR,function:({data,gasLimit})=>{
    const w=new Uint8Array(32),gas=9000n+6n*BigInt(Math.ceil(Math.max(0,data.length-5261)/32));
    if(gasLimit<gas)return{executionGasUsed:gasLimit,returnValue:new Uint8Array(),exceptionError:{error:'out of gas'}};
    if(data.length>=5261)try{if(ml_dsa65.verify(data.slice(1952,5261),data.slice(5261),data.slice(0,1952)))w[31]=1}catch{}
    return{executionGasUsed:gas,returnValue:w}}}]});
  const vm=await createVM({common,evm,stateManager:evm.stateManager});if(vm.stateManager!==evm.stateManager)throw Error('split state');let number=1n;const receipts=new Map();const chain={time,realtime:false};
  const now=()=>chain.realtime?Math.floor(Date.now()/1000):chain.time;
  const block=()=>createBlock({header:{number,timestamp:BigInt(now()),gasLimit:200000000n,baseFeePerGas:7n,mixHash:crypto.getRandomValues(new Uint8Array(32))}},{common,skipConsensusFormatValidation:true});
  chain.fund=async(a)=>vm.stateManager.putAccount(createAddressFromString(a),createAccount({nonce:0n,balance:10n**20n}));
  chain.call=async(c)=>evm.runCall({to:c.to?createAddressFromString(c.to):undefined,caller:createAddressFromString(c.from??'0x000000000000000000000000000000000000dEaD'),data:hexToBytes(c.data??c.input??'0x'),gasLimit:100000000n,block:block(),isStatic:false});
  // Records written slots so a contract's state can be replayed as an eth_call override.
  const written=new Map(),put=vm.stateManager.putStorage.bind(vm.stateManager);vm.stateManager.putStorage=(a,k,v)=>{const s=a.toString();if(!written.has(s))written.set(s,new Set());written.get(s).add(bytesToHex(k));return put(a,k,v)};
  chain.storage=async a=>{const o={},A=createAddressFromString(a);for(const k of written.get(A.toString())??[])o[k]=pad(bytesToHex(await vm.stateManager.getStorage(A,hexToBytes(k))));return o};
  let q=Promise.resolve();const lock=f=>(q=q.then(f,f));
  chain.rpc=(m,p)=>lock(async()=>{switch(m){
    case'eth_chainId':return'0x'+chainId.toString(16);case'eth_blockNumber':return'0x'+(number-1n).toString(16);
    case'eth_gasPrice':case'eth_maxPriorityFeePerGas':return'0x64';
    case'eth_getTransactionCount':return'0x'+((await vm.stateManager.getAccount(createAddressFromString(p[0])))?.nonce??0n).toString(16);
    case'eth_getBalance':return'0x'+((await vm.stateManager.getAccount(createAddressFromString(p[0])))?.balance??0n).toString(16);
    case'eth_getCode':return bytesToHex(await vm.stateManager.getCode(createAddressFromString(p[0])));
    case'eth_getBlockByNumber':return{number:'0x'+number.toString(16),timestamp:'0x'+now().toString(16),baseFeePerGas:'0x7',gasLimit:'0xbebc200',hash:'0x'+'11'.repeat(32),transactions:[]};
    case'eth_call':case'eth_estimateGas':{await vm.stateManager.checkpoint();try{const r=await chain.call(p[0]);if(r.execResult.exceptionError){const e=Error('execution reverted');e.data=bytesToHex(r.execResult.returnValue);throw e}
      const d=hexToBytes(p[0].data??p[0].input??'0x');let cd=21000n;for(const b of d)cd+=b?16n:4n;
      return m==='eth_call'?bytesToHex(r.execResult.returnValue):'0x'+((r.execResult.executionGasUsed+cd)*(p[0].to?10n:13n)/10n).toString(16)}finally{await vm.stateManager.revert()}}
    case'eth_sendRawTransaction':{const tx=createTxFromRLP(hexToBytes(p[0]),{common});const r=await runTx(vm,{tx,block:block(),skipBlockGasLimitValidation:true,skipHardForkValidation:true});const h=bytesToHex(tx.hash());
      receipts.set(h,{transactionHash:h,status:r.execResult.exceptionError?'0x0':'0x1',blockNumber:'0x'+number.toString(16),blockHash:'0x'+'11'.repeat(32),transactionIndex:'0x0',gasUsed:'0x'+r.totalGasSpent.toString(16),cumulativeGasUsed:'0x0',effectiveGasPrice:'0x64',from:tx.getSenderAddress().toString(),to:tx.to?.toString()??null,contractAddress:r.createdAddress?.toString()??null,type:'0x2',logsBloom:'0x',
        logs:(r.receipt.logs??[]).map((l,i)=>({address:bytesToHex(l[0]),topics:l[1].map(bytesToHex),data:bytesToHex(l[2]),logIndex:'0x'+i.toString(16),blockNumber:'0x'+number.toString(16),transactionHash:h,transactionIndex:'0x0',blockHash:'0x'+'11'.repeat(32),removed:false}))});number++;return h}
    case'eth_getTransactionReceipt':return receipts.get(p[0])??null;
    case'eth_getLogs':return[...receipts.values()].flatMap(r=>r.logs).filter(l=>!p[0].fromBlock||BigInt(l.blockNumber)>=BigInt(p[0].fromBlock));
    default:throw Error('unsupported '+m)}});
  chain.listen=port=>new Promise(r=>{const s=http.createServer((q,a)=>{let b='';q.on('data',d=>b+=d).on('end',async()=>{const j=JSON.parse(b);const one=async j=>{try{return{jsonrpc:'2.0',id:j.id,result:await chain.rpc(j.method,j.params??[])}}catch(e){return{jsonrpc:'2.0',id:j.id,error:{code:e.data?3:-32000,message:e.message,data:e.data}}}};a.setHeader('content-type','application/json');a.end(JSON.stringify(Array.isArray(j)?await Promise.all(j.map(one)):await one(j)))})}).listen(port,'127.0.0.1',()=>r(s))});
  return chain}
