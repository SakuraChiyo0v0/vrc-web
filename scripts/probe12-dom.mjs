import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19422, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflateFriends = (snap, target) => { const src=Object.values(snap.friendsById||{}); if(!src.length)return 0; let i=0; while(Object.keys(snap.friendsById).length<target){const s=src[i%src.length];const id=`usr_perf${String(i).padStart(6,'0')}`;snap.friendsById[id]={...s,id,displayName:`${s.displayName}·${i}`,$presence:{...(s.$presence||{}),state:i%3===0?'offline':'online'}};snap.presenceById[id]={rev:1,view:snap.friendsById[id].$presence};i++;} return i; };
const inflateArray=(arr,target,tweak)=>{if(!Array.isArray(arr)||!arr.length)return null;const out=[...arr];let i=0;while(out.length<target){const c=JSON.parse(JSON.stringify(arr[i%arr.length]));tweak(c,i);out.push(c);i++;}return out;};
const bridge = spawn('node',[path.join(root,'bridge.mjs'),String(port)],{env:{...process.env,VRCX_PREFIX:'/vrcx'},stdio:['ignore','ignore','inherit']});
let browser;
try{
  for(let i=0;i<120;i++){try{if((await fetch(base+'/')).ok)break;}catch{}await sleep(400);}
  browser=await pw.chromium.launch({executablePath:CHROME,args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});const page=await ctx.newPage();
  await page.route('**/invoke',async(route)=>{const resp=await route.fetch();const body=await resp.json();const cmd=JSON.parse(route.request().postData()||'{}').cmd;const r=body.result;const snap=r?.friendBaseline?.snapshot??r?.backendRuntime?.friendBaseline?.snapshot;
    if(cmd==='app__backend_runtime_combined_snapshot_get'&&snap)inflateFriends(snap,1100);
    else if(cmd==='app__game_log_sessions_query'){const o=inflateArray(r,260,(c,i)=>{c.id=`${c.id}-perf${i}`;c.created_at=new Date(Date.now()-i*3600e3).toISOString();c.events=(c.events||[]).map((e,j)=>({...e,id:`${e.id??'ev'}-perf${i}-${j}`,created_at:new Date(Date.now()-i*3600e3-j*60e3).toISOString()}));});if(o)body.result=o;}
    else if(cmd==='app__instance_history_query'){const o=inflateArray(r,1200,(c,i)=>{c.created_at=new Date(Date.now()-i*1800e3).toISOString();c.time=i*1800e3;});if(o)body.result=o;}
    await route.fulfill({response:resp,body:JSON.stringify(body)});});
  await page.goto(`${base}/#/feed`,{waitUntil:'domcontentloaded'});await sleep(3000);
  if(await page.locator('#react-login-username').count()){await page.fill('#react-login-username','SakuraChiyoQAQ');await page.fill('#react-login-password','placeholder-password');await page.getByRole('button',{name:/^\s*登录\s*$/}).first().click();}
  for(let i=0;i<45;i++){await sleep(1000);if(await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count())break;}
  await sleep(2000);
  for(const route of ['#/game-log','#/instance-history','#/social/friend-list']){
    await page.goto(base+'/'+route,{waitUntil:'domcontentloaded'});await sleep(6000);
    const out=await page.evaluate(()=>{
      const findScroller=()=>{let best=null;for(const e of document.querySelectorAll('div')){const s=getComputedStyle(e);if(!/(auto|scroll)/.test(s.overflowY))continue;const room=e.scrollHeight-e.clientHeight;if(room>200&&(!best||room>best.scrollHeight-best.clientHeight))best=e;}return best;};
      const sc=findScroller();
      const outline=(el,depth,path)=>{if(!el||depth>3)return[];const o=[{path,tag:el.tagName,cls:(el.getAttribute('class')||'').slice(0,90),kids:el.children.length,h:el.scrollHeight,cv:getComputedStyle(el).contentVisibility,style:(el.getAttribute('style')||'').slice(0,60)}];if(depth<3)for(let i=0;i<Math.min(el.children.length,3);i++)o.push(...outline(el.children[i],depth+1,path+'>'+i));return o;};
      return {scroller:sc?{tag:sc.tagName,cls:(sc.getAttribute('class')||'').slice(0,120),sh:sc.scrollHeight,ch:sc.clientHeight}:null, tree:outline(sc,0,'sc')};
    });
    console.log('=====',route);console.log(JSON.stringify(out,null,1));
  }
}finally{if(browser)await browser.close();bridge.kill();}
