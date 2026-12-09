// 探针：长列表滚动时的 trace 归因（JS vs 布局 vs 绘制）+ DOM 结构
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19421;
const base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const inflateFriends = (snap, target) => {
  const src = Object.values(snap.friendsById || {});
  if (!src.length) return 0;
  let i = 0;
  while (Object.keys(snap.friendsById).length < target) {
    const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(6,'0')}`;
    snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence||{}), state: i%3===0?'offline':'online' } };
    snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++;
  }
  return i;
};
const inflateArray = (arr, target, tweak) => {
  if (!Array.isArray(arr) || !arr.length) return null;
  const out = [...arr]; let i = 0;
  while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; }
  return out;
};

const bridge = spawn('node', [path.join(root,'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore','ignore','inherit'] });
let browser;
const result = { pages: {} };
try {
  for (let i=0;i<120;i++){ try { if ((await fetch(base+'/')).ok) break; } catch {} await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.__lt=[]; try { new PerformanceObserver(l=>{for(const e of l.getEntries()) window.__lt.push({start:Math.round(e.startTime),dur:Math.round(e.duration)});}).observe({type:'longtask',buffered:true}); } catch {} });
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch(); const body = await resp.json();
    const cmd = JSON.parse(route.request().postData()||'{}').cmd; const r = body.result;
    const snap = r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflateFriends(snap, 1100);
    else if (cmd === 'app__game_log_sessions_query') { const o = inflateArray(r, 260, (c,i)=>{ c.id=`${c.id}-perf${i}`; c.created_at=new Date(Date.now()-i*3600e3).toISOString(); c.events=(c.events||[]).map((e,j)=>({...e,id:`${e.id??'ev'}-perf${i}-${j}`,created_at:new Date(Date.now()-i*3600e3-j*60e3).toISOString()})); }); if (o) body.result = o; }
    else if (cmd === 'app__instance_history_query') { const o = inflateArray(r, 1200, (c,i)=>{ c.created_at=new Date(Date.now()-i*1800e3).toISOString(); c.time=i*1800e3; }); if (o) body.result = o; }
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username','SakuraChiyoQAQ'); await page.fill('#react-login-password','placeholder-password');
    await page.getByRole('button',{name:/^\s*登录\s*$/}).first().click();
  }
  for (let i=0;i<45;i++){ await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(2000);
  const cdp = await ctx.newCDPSession(page);
  for (const route of ['#/social/friend-list','#/game-log','#/instance-history']) {
    await page.goto(base+'/'+route, { waitUntil: 'domcontentloaded' }); await sleep(6000);
    const dom = await page.evaluate(() => {
      const findScroller = () => { let best=null; for (const e of document.querySelectorAll('div')) { const s=getComputedStyle(e); if(!/(auto|scroll)/.test(s.overflowY)) continue; const room=e.scrollHeight-e.clientHeight; if (room>200 && (!best || room>best.scrollHeight-best.clientHeight)) best=e; } return best; };
      const sc = findScroller();
      const chain=[]; let n=sc;
      for (let i=0;n&&i<4;i++){ const p=n.parentElement; const kids=p?[...p.children].filter(k=>k.scrollHeight>n.scrollHeight*0.9).length:-1; chain.push({tag:n.tagName, cls:(n.className||'').toString().slice(0,80), kids:sameLevel(n)}); n=p; }
      function sameLevel(){ return 0; }
      const direct = sc ? sc.children.length : 0;
      const firstKid = sc?.children[0];
      const kidsOfFirst = firstKid ? firstKid.children.length : 0;
      const sample = firstKid ? firstKid.children[0] : null;
      return { els: document.querySelectorAll('*').length, scrollHeight: sc?.scrollHeight, clientHeight: sc?.clientHeight, directKids: direct, kidsOfFirst, hasHeightSpacer: !!(firstKid?.style.height), sampleCls: sample?.className?.toString().slice(0,120), sampleHTML: sample ? sample.outerHTML.length : 0, imgs: document.querySelectorAll('img').length, scrollerCls: sc?.className?.toString().slice(0,120), scrollerTag: sc?.tagName, chainLength: (sc?.parentElement?.children.length ?? -1) };
    });
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing', transferMode: 'ReturnAsStream' });
    await page.evaluate(async () => {
      let sc=null; for (const e of document.querySelectorAll('div')){ const s=getComputedStyle(e); if(!/(auto|scroll)/.test(s.overflowY)) continue; const room=e.scrollHeight-e.clientHeight; if(room>200&&(!sc||room>sc.scrollHeight-sc.clientHeight)) sc=e; }
      window.__sc = sc; const t0=performance.now(); let y=0;
      await new Promise(done=>{ const step=(now)=>{ y+=40; if(sc) sc.scrollTop=y; if(now-t0<3000) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); });
      return y;
    });
    const streamP = new Promise(res => cdp.once('Tracing.tracingComplete', res));
    await cdp.send('Tracing.end'); const ev = await streamP;
    let trace='';
    if (ev.stream) { for(;;){ const c = await cdp.send('IO.read',{handle:ev.stream, size: 20_000_000}); trace += c.base64Encoded?Buffer.from(c.data,'base64').toString():c.data; if(c.eof)break; } await cdp.send('IO.close',{handle:ev.stream}); }
    const arr = JSON.parse(trace).traceEvents || [];
    const self = {}; let total=0;
    for (const e of arr) { if (e.ph!=='X'||!e.dur) continue; const n=e.name; const bucket = n.startsWith('FunctionCall')||n==='V8.Execute'||n==='EvaluateScript'||n==='TimerFire' ? 'JS' : n==='UpdateLayoutTree'||n==='Layout'||n==='PrePaint' ? 'Layout' : n==='Paint'||n==='Rasterize'||n==='CompositeLayers'||n==='Layerize' ? 'Paint' : n==='RecalculateStyles' ? 'Style' : n==='EventDispatch'||n==='FireAnimationFrame'||n==='RunTask'||n==='ThreadState' ? 'Other' : n; if (!(bucket in self)) self[bucket]=0; self[bucket]+=e.dur/1000; total+=e.dur/1000; }
    const top = Object.entries(self).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>[k,Math.round(v)]);
    result.pages[route] = { dom, traceTopMs: top, lt: await page.evaluate(()=>({ n: window.__lt.length, block: Math.round(window.__lt.reduce((a,b)=>a+Math.max(0,b.dur-50),0)), worst: window.__lt.reduce((a,b)=>Math.max(a,b.dur),0) })) };
    console.log(route, JSON.stringify(result.pages[route]));
  }
  fs.writeFileSync(path.join(root,'perf12-trace.json'), JSON.stringify(result,null,2));
} finally { if (browser) await browser.close(); bridge.kill(); }
