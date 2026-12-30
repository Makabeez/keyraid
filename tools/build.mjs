import fs from 'fs';import solc from 'solc';
const c=JSON.parse(fs.readFileSync('tools/curves.json')).filter(c=>c.bits>=48);
if(c.length!==8)throw Error('levels');
const lines=c.map((c,i)=>`        if (level == ${i}) return (${c.p}, ${c.n}, ${c.gx}, ${c.gy}); // ${c.bits} bits`).join('\n');
let src=fs.readFileSync('contracts/KeyRaid.sol','utf8');
if(src.includes('//CURVES')){src=src.replace('//CURVES',lines);fs.writeFileSync('contracts/KeyRaid.sol',src)}
else if(!src.includes(lines))throw Error('contract curves differ from tools/curves.json');
const settings={optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}};
const input={language:'Solidity',sources:{'KeyRaid.sol':{content:src}},settings};
const o=JSON.parse(solc.compile(JSON.stringify(input)));
for(const e of o.errors??[]){console.log(e.formattedMessage);if(e.severity==='error')process.exitCode=1}
if(!process.exitCode){const k=o.contracts['KeyRaid.sol'].KeyRaid;fs.mkdirSync('build',{recursive:true});
fs.writeFileSync('build/KeyRaid.json',JSON.stringify({abi:k.abi,bytecode:'0x'+k.evm.bytecode.object,runtime:'0x'+k.evm.deployedBytecode.object,immutables:k.evm.deployedBytecode.immutableReferences}));
fs.writeFileSync('build/standard-input.json',JSON.stringify(input));
fs.writeFileSync('web/game.json',JSON.stringify({abi:k.abi,levels:c}));console.log('ok, runtime bytes',k.evm.deployedBytecode.object.length/2)}
