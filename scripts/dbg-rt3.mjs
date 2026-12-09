
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here,'..');
const port = 19097; const base = `http://127.0.0.1:${port}`;
const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg(); const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url','utf8').trim() });
const off = await pool.query(`select user_id, display_name from vrc.friend where location = 'offline' limit 1`); await pool.end();
const target = off.rows[0]; console.log('target', target?.display_name, target?.user_id);
const bridge = spawn('node',[path.join(root,'bridge.mjs'),String(port)],{env:{...process.env,VRCX_DEBUG_EVENTS:'1'},stdio:['ignore','ignore','pipe']});
bridge.stderr.on('data',d=>process.stderr.write('[bridge] '+d));
let browser;
try{
 for(let i=0;i<120;i++){try{if((await fetch(base+'/')).ok)break;}catch{} await new Promise(r=>setTimeout(r,500));}
 browser=await pw.chromium.launch({executablePath:'/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1400,height:950}});
 await page.goto(base+'/#/friends',{waitUntil:'domcontentloaded'});
 await page.waitForTimeout(3000);
 if(await page.locator('#react-login-username').count()){await page.fill('#react-login-username','SakuraChiyoQAQ');await page.fill('#react-login-password','placeholder-password');await page.getByRole('button',{name:/^\s*登录\s*$/}).first().click();}
 for(let i=0;i<40;i++){await page.waitForTimeout(1000); if((await page.evaluate(()=>document.body.innerText.length))>800) break;}
 await page.waitForTimeout(5000);
 const grab=()=>page.evaluate(()=>{
   const t=document.body.innerText.split('\n').map(s=>s.trim()).filter(Boolean);
   const el=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && /^(在线|离线)$/.test((e.textContent||'').trim()));
   const tabs=el.map(e=>{let p=e.parentElement; return {txt:p?.innerText?.slice(0,80), html:e.outerHTML.slice(0,200)};});
   return {lines:t, tabs};
 });
 const before=await grab();
 console.log('TABS', JSON.stringify(before.tabs));
 console.log('HAS target', before.lines.filter(s=>s.includes(target.display_name)).slice(0,3));
 await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=${encodeURIComponent('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)')}`);
 await new Promise(r=>setTimeout(r,30000));
 const after=await grab();
 const setB=new Set(before.lines), setA=new Set(after.lines);
 console.log('REMOVED', JSON.stringify([...setB].filter(x=>!setA.has(x)).slice(0,20)));
 console.log('ADDED', JSON.stringify([...setA].filter(x=>!setB.has(x)).slice(0,20)));
 console.log('TABS2', JSON.stringify(after.tabs));
 await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=reset`);
}catch(e){console.log('ERR',e.message);}finally{await browser?.close().catch(()=>{});bridge.kill('SIGTERM');}
