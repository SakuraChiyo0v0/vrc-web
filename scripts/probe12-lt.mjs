// 第十二阶段：按 long task 统计评估滚动变体（fps 受无头软件光栅限制，改用阻塞毫秒）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19436, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflateFriends = (snap, target) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < target) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(6, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const inflateArray = (arr, target, tweak) => { if (!Array.isArray(arr) || !arr.length) return null; const out = [...arr]; let i = 0; while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; } return out; };
const V = {
  base: '',
  contain: 'section{contain:layout paint style}',
  composited: '.sticky{transform:translateZ(0);will-change:transform}',
  noMask: '*{mask-image:none!important;-webkit-mask-image:none!important}',
  all: 'section{contain:layout paint style}.sticky{transform:translateZ(0);will-change:transform}*{mask-image:none!important;-webkit-mask-image:none!important}',
};
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__lt = []; window.__mark = null;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true });
  });
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch(); const body = await resp.json();
    const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
    const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflateFriends(snap, 1100);
    else if (cmd === 'app__game_log_sessions_query') { const o = inflateArray(r, 260, (c, i) => { c.id = `${c.id}-p${i}`; c.created_at = new Date(Date.now() - i * 3600e3).toISOString(); c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-p${i}-${j}`, created_at: new Date(Date.now() - i * 3600e3 - j * 60e3).toISOString() })); }); if (o) body.result = o; }
    else if (cmd === 'app__instance_history_query') { const o = inflateArray(r, 1200, (c, i) => { c.created_at = new Date(Date.now() - i * 1800e3).toISOString(); c.time = i * 1800e3; }); if (o) body.result = o; }
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(3000);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(2000);
  const scroll = (ms) => page.evaluate(async (ms) => {
    let sc = null;
    for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
    const frames = []; const n0 = (window.__lt || []).length; const t0 = performance.now(); let y = sc ? sc.scrollTop : 0;
    await new Promise((d) => { const step = (now) => { frames.push(now); y += 40; if (sc) sc.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
    const lt = (window.__lt || []).slice(n0);
    return { fps: Math.round(frames.length / (performance.now() - t0) * 1000), lt: lt.length, block: lt.reduce((a, b) => a + Math.max(0, b.d - 50), 0), worst: lt.reduce((a, b) => Math.max(a, b.d), 0) };
  }, ms);
  for (const route of ['#/game-log', '#/instance-history']) {
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' }); await sleep(6000);
    const out = {};
    for (const [name, css] of Object.entries(V)) {
      await page.evaluate((c) => { document.querySelector('style[data-ab]')?.remove(); const s = document.createElement('style'); s.dataset.ab = '1'; s.textContent = c; document.head.appendChild(s); const sc = [...document.querySelectorAll('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight - e.clientHeight > 200); if (sc) sc.scrollTop = 0; }, css);
      await sleep(400);
      await scroll(1500); // 预热
      const r = await scroll(2500);
      out[name] = r;
      console.log(route, name, JSON.stringify(r));
    }
  }
} finally { if (browser) await browser.close(); bridge.kill(); }
