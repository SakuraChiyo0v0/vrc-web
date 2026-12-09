
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here,'..');
const port = 19098; const base = `http://127.0.0.1:${port}`;
const bridge = spawn('node',[path.join(root,'bridge.mjs'),String(port)],{stdio:['ignore','ignore','pipe']});
bridge.stderr.on('data',d=>process.stderr.write('[bridge] '+d));
let browser;
try{
 for(let i=0;i<120;i++){try{if((await fetch(base+'/')).ok)break;}catch{} await new Promise(r=>setTimeout(r,500));}
 browser=await pw.chromium.launch({executablePath:'/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1400,height:950}});
 const errs=[]; page.on('pageerror',e=>errs.push(e.message.slice(0,200)));
 await page.goto(base+'/#/friends',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(3000);
 if(await page.locator('#react-login-username').count()){await page.fill('#react-login-username','SakuraChiyoQAQ');await page.fill('#react-login-password','placeholder-password');await page.getByRole('button',{name:/^\s*登录\s*$/}).first().click();}
 for(let i=0;i<40;i++){await page.waitForTimeout(1000); if((await page.evaluate(()=>document.body.innerText.length))>800) break;}
 await page.waitForTimeout(6000);
 const tabs=()=>page.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&/^(在线|离线)$/.test((e.textContent||'').trim())).map(e=>e.parentElement?.innerText));
 console.log('before', JSON.stringify(await tabs()));
 const r=await page.evaluate(async()=>{
   const p=await (await fetch('/runtime-phase')).json();
   const out={runId:p.runId,rev:p.friendBaselineRevision,gen:p.friendBaseline?.snapshot?.generation,keys:Object.keys(p)};
   // bump & flip one offline friend to online
   const b=p.friendBaseline.snapshot;
   const prev=p.friendBaselineRevision;
   p.friendBaselineRevision=prev+100; p.revision=(p.revision||1)+100; p.updatedAt=new Date().toISOString();
   b.generation=(b.generation||1)+100;
   const id=Object.keys(b.presenceById).find(k=>b.presenceById[k].view?.kind==='offline');
   if(id){ b.presenceById[id]={rev:p.friendBaselineRevision,view:{kind:'online',worldId:'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd',worldName:'Test'}}; b.friendsById[id]={...b.friendsById[id],$presence:{kind:'online',worldId:'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd',worldName:'Test'}}; out.id=id; }
   window.__emit('authenticatedRuntimePhase',p);
   out.merges=window.__emitErrors.slice(-3);
   return out;
 });
 console.log('emit', JSON.stringify(r));
 await page.waitForTimeout(6000);
 console.log('after', JSON.stringify(await tabs()));
 console.log('errs', errs.slice(0,3));
}catch(e){console.log('ERR',e.message);}finally{await browser?.close().catch(()=>{});bridge.kill('SIGTERM');}
