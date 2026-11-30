import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
execFileSync('node',['node_modules/vite/bin/vite.js','build'],{stdio:'inherit'});
const assets=readdirSync('dist/assets');
const html=await readFile('dist/index.html','utf8');
const worker=(await readFile('worker/index.js','utf8')).replace('__INITIAL_CATALOG__',await readFile('src/catalog.json','utf8')).replace('__HOUSE_TEMPLATE__',await readFile('src/private-house-template.json','utf8'));
const files={'/craft-system-logo.jpg':{body:(await readFile('public/craft-system-logo.jpg')).toString('base64'),type:'image/jpeg',binary:true},'/fonts/Onest-Regular.ttf':{body:(await readFile('public/fonts/Onest-Regular.ttf')).toString('base64'),type:'font/ttf',binary:true},'/fonts/Onest-SemiBold.ttf':{body:(await readFile('public/fonts/Onest-SemiBold.ttf')).toString('base64'),type:'font/ttf',binary:true},'/fonts/PlayfairDisplay-SemiBold.ttf':{body:(await readFile('public/fonts/PlayfairDisplay-SemiBold.ttf')).toString('base64'),type:'font/ttf',binary:true},'/electrosmeta-logo.svg':{body:await readFile('public/electrosmeta-logo.svg','utf8'),type:'image/svg+xml'},'/electrosmeta-icon-192.png':{body:(await readFile('public/electrosmeta-icon-192.png')).toString('base64'),type:'image/png',binary:true},'/electrosmeta-icon-512.png':{body:(await readFile('public/electrosmeta-icon-512.png')).toString('base64'),type:'image/png',binary:true},'/manifest.webmanifest':{body:await readFile('public/manifest.webmanifest','utf8'),type:'application/manifest+json'},'/':{body:html,type:'text/html; charset=utf-8'},'/index.html':{body:html,type:'text/html; charset=utf-8'}};
for(const name of assets){
 const type=name.endsWith('.js')?'application/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':null;
 if(type)files['/assets/'+name]={body:await readFile('dist/assets/'+name,'utf8'),type};
}
let output=worker.replace('return env.ASSETS.fetch(request);',`const asset=${JSON.stringify(files)}[new URL(request.url).pathname];return asset ? new Response(asset.binary?Uint8Array.from(atob(asset.body),char=>char.charCodeAt(0)):asset.body,{headers:{'Content-Type':asset.type}}) : new Response('Not found',{status:404});`);
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',output);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
