
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here,'..');
const port = 19100; const base = `http://127.0.0.1:${port}`;
const bridge = spawn('node',[path.join(root,'bridge.mjs'),String(port)],{stdio:['ignore','ignore','pipe']});
bridge.stderr.on('data',d=>process.stderr.write('[bridge] '+d));
let browser;
try{
 for(let i=0;i<120;i++){try{if((await fetch(base+'/')).ok)break;}catch{} await new Promise(r=>setTimeout(r,500));}
 browser=await pw.chromium.launch({executablePath:'/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1400,height:950}});
 await page.goto(base+'/#/social/friend-list',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(3000);
 if(await page.locator('#react-login-username').count()){await page.fill('#react-login-username','SakuraChiyoQAQ');await page.fill('#react-login-password','placeholder-password');await page.getByRole('button',{name:/^\s*登录\s*$/}).first().click();}
 for(let i=0;i<40;i++){await page.waitForTimeout(1000); if((await page.evaluate(()=>document.body.innerText.length))>800) break;}
 await page.waitForTimeout(7000);
 const info=await page.evaluate(async()=>{
   const t=document.body.innerText.split('\n').map(s=>s.trim()).filter(Boolean);
   const p=await (await fetch('/runtime-phase')).json();
   const b=p.friendBaseline.snapshot;
   const names=Object.values(b.friendsById).map(f=>f.displayName);
   const present=names.filter(n=>t.includes(n));
   return {lines:t.slice(0,80), present:present.slice(0,10), total:names.length};
 });
 console.log('BODY',JSON.stringify(info.lines));
 console.log('PRESENT',JSON.stringify(info.present));
 const r=await page.evaluate(async()=>{
   const p=await (await fetch('/runtime-phase')).json();
   const b=p.friendBaseline.snapshot;
   const t=document.body.innerText.split('\n').map(s=>s.trim()).filter(Boolean);
   const id=Object.keys(b.friendsById).find(k=>b.friendsById[k].displayName && t.includes(b.friendsById[k].displayName) && b.presenceById[k]?.view?.kind!=='offline');
   if(!id) return {none:true};
   const view={kind:'offline',worldId:'',worldName:''};
   window.__emit('realtimeFriendProjection',{generation:(b.generation||1)+77,friendLogChanged:false,removals:[],patches:[{userId:id,record:{...b.friendsById[id],$presence:view},presence:{rev:7777,view}}]});
   return {id,name:b.friendsById[id].displayName};
 });
 console.log('EMIT',JSON.stringify(r));
 await page.waitForTimeout(6000);
 const after=await page.evaluate(()=>document.body.innerText.split('\n').map(s=>s.trim()).filter(Boolean));
 const before=info.lines;
 const setB=new Set(before), setA=new Set(after);
 console.log('REMOVED',JSON.stringify([...setB].filter(x=>!setA.has(x)).slice(0,10)));
 console.log('ADDED',JSON.stringify([...setA].filter(x=>!setB.has(x)).slice(0,10)));
}catch(e){console.log('ERR',e.message);}finally{await browser?.close().catch(()=>{});bridge.kill('SIGTERM');}
