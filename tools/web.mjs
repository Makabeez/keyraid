import {build} from 'esbuild';import fs from 'fs';
const o={bundle:true,minify:true,format:'esm',target:'es2022',loader:{'.json':'json'},legalComments:'none'};
await build({...o,entryPoints:['web/app.js'],outfile:'public/app.js'});await build({...o,entryPoints:['web/worker.js'],outfile:'public/worker.js'});fs.copyFileSync('web/rho.wasm','public/rho.wasm');
// Single-file practice build
const b64=f=>fs.readFileSync(f).toString('base64');const js=s=>s.replace(/<\/script/gi,'<\\/script');
const w=(await build({...o,format:'iife',entryPoints:['web/worker.js'],write:false})).outputFiles[0].text;
let css=fs.readFileSync('public/app.css','utf8').replace(/url\((fonts\/[^)]+)\)/g,(_,f)=>`url(data:font/woff2;base64,${b64('public/'+f)})`);
let h=fs.readFileSync('public/index.html','utf8').replace('<link rel="stylesheet" href="app.css">',()=>`<style>${css}</style>`).replace('<script type="module" src="app.js"></script>',()=>`<script>window.KEYRAID_PRACTICE=1;window.KEYRAID_WASM="${b64('web/rho.wasm')}";window.KEYRAID_WORKER=${js(JSON.stringify(w))}</script><script type="module">${js(fs.readFileSync('public/app.js','utf8'))}</script>`);
fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/keyraid-practice.html',h);console.log('app',fs.statSync('public/app.js').size,'practice',h.length);
for(const [i,f] of [['server/index.mjs','server.mjs'],['tools/deploy.mjs','deploy.mjs']])await build({bundle:true,platform:'node',format:'esm',target:'node20',entryPoints:[i],outfile:'dist/'+f,legalComments:'none',banner:{js:"import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);"}});
