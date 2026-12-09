import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19423, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const ROUTES = (process.env.ROUTES || '#/instance-history').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflateFriends=(snap,t)=>{const src=Object.values(snap.friendsById||{});if(!src.length)return 0;let i=0;while(Object.keys(snap.friendsById).length<t){const s=src[i%src.length];const id=`usr_perf${i}`;snap.friendsById[id]={...s,id,displayName:`${s.displayName}·${i}`,$presence:{...(s.$presence||{}),state:i%3?'online':'offline'}};snap.presenceById[id]={rev:1,view:snap.friendsById[id].$presence};i++;}return i;};
const inflateArray=(a,t,f)=>{if(!Array.isArray(a)||!a.length)return null;const o=[...a];let i=0;while(o.length<t){const c=JSON.parse(JSON.stringify(a[i%a.length]));f(c,i);o.push(c);i++;}return o;};
const bridge=spawn('node',[path.join(root,'bridge.mjs'),String(port)],{env:{...process.env,VRCX_PREFIX:'/vrcx'},stdio:['ignore','ignore','inherit']});
let browser;
try{
  for(let i=0;i<120;i++){try{if((await fetch(base+'/')).ok)break;}catch{}await sleep(400);}
  browser=await pw.chromium.launch({executablePath:CHROME,args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});const page=await ctx.newPage();
  await page.route('**/invoke',async(route)=>{const resp=await route.fetch();const body=await resp.json();const cmd=JSON.parse(route.request().postData()||'{}').cmd;const r=body.result;const snap=r?.friendBaseline?.snapshot??r?.backendRuntime?.friendBaseline?.snapshot;
    if(cmd==='app__backend_runtime_combined_snapshot_get'&&snap)inflateFriends(snap,1100);
    else if(cmd==='app__game_log_sessions_query'){const o=inflateArray(r,260,(c,i)=>{c.id=`${c.id}-p${i}`;c.created_at=new Date(Date.now()-i*3600e3).toISOString();c.events=(c.events||[]).map((e,j)=>({...e,id:`${e.id??'ev'}-p${i}-${j}`,created_at:new Date(Date.now()-i*3600e3-j*60e3).toISOString()}));});if(o)body.result=o;}
    else if(cmd==='app__instance_history_query'){const o=inflateArray(r,1200,(c,i)=>{c.created_at=new Date(Date.now()-i*1800e3).toISOString();c.time=i*1800e3;});if(o)body.result=o;}
    await route.fulfill({response:resp,body:JSON.stringify(body)});});
  await page.goto(`${base}/#/feed`,{waitUntil:'domcontentloaded'});await sleep(3000);
  if(await page.locator('#react-login-username').count()){await page.fill('#react-login-username','SakuraChiyoQAQ');await page.fill('#react-login-password','placeholder-password');await page.getByRole('button',{name:/^\s*登录\s*$/}).first().click();}
  for(let i=0;i<45;i++){await sleep(1000);if(await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count())break;}
  await sleep(2000);
  const cdp=await ctx.newCDPSession(page);
  for(const route of ROUTES){
    await page.goto(base+'/'+route,{waitUntil:'domcontentloaded'});await sleep(6000);
    await cdp.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack',transferMode:'ReturnAsStream'});
    await page.evaluate(async()=>{let sc=null;for(const e of document.querySelectorAll('div')){const s=getComputedStyle(e);if(!/(auto|scroll)/.test(s.overflowY))continue;const room=e.scrollHeight-e.clientHeight;if(room>200&&(!sc||room>sc.scrollHeight-sc.clientHeight))sc=e;}const t0=performance.now();let y=0;await new Promise(d=>{const step=(now)=>{y+=40;if(sc)sc.scrollTop=y;if(now-t0<2500)requestAnimationFrame(step);else d();};requestAnimationFrame(step);});});
    const done=new Promise(res=>cdp.once('Tracing.tracingComplete',res));
    await cdp.send('Tracing.end');const ev=await done;let trace='';
    if(ev.stream){for(;;){const c=await cdp.send('IO.read',{handle:ev.stream,size:20_000_000});trace+=c.base64Encoded?Buffer.from(c.data,'base64').toString():c.data;if(c.eof)break;}await cdp.send('IO.close',{handle:ev.stream});}
    const f=path.join(root,'perf12-trace-'+route.replace(/[#/]/g,'_')+'.json');fs.writeFileSync(f,trace);console.log('trace',f,trace.length);
  }
}finally{if(browser)await browser.close();bridge.kill();}
