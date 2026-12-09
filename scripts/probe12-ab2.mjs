// 第十二阶段：CSS/结构变体 A/B（以「每帧主线程忙时」为判据，不用 fps）
// 每个变体注入 style → 滚 2000ms 采样 rAF→setTimeout(0) 的忙时 + longtask
// 用法: node scripts/probe12-ab2.mjs [out.json]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19463), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflate = (snap, t) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < t) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(5, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 ? 'online' : 'offline' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const raw = (a, t, f) => { if (!Array.isArray(a) || !a.length) return null; const o = [...a]; let i = 0; while (o.length < t) { const c = JSON.parse(JSON.stringify(a[i % a.length])); f(c, i); o.push(c); i++; } return o; };
const VARIANTS = {
  base: '',
  cLS: '[data-sidebar-row]{contain:layout style!important}',
  cLSP: '[data-sidebar-row]{contain:layout style paint!important}',
  cLS_smooth: '[data-sidebar-row]{contain:layout style!important} *{scroll-behavior:auto!important}',
};

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true }); } catch { } });
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch(); const body = await resp.json();
    const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
    const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflate(snap, 1100);
    else if (cmd === 'app__game_log_sessions_query') { const o = raw(r, 260, (c, i) => { c.id = `${c.id}-p${i}`; c.created_at = new Date(Date.now() - i * 3600e3).toISOString(); c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-p${i}-${j}`, created_at: new Date(Date.now() - i * 3600e3 - j * 60e3).toISOString() })); }); if (o) body.result = o; }
    else if (cmd === 'app__instance_history_query') { const o = raw(r, 1200, (c, i) => { c.created_at = new Date(Date.now() - i * 1800e3).toISOString(); c.time = i * 1800e3; }); if (o) body.result = o; }
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(1500);

  const measure = (ms) => page.evaluate(async (ms) => {
    let sc = null;
    for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
    const host = sc || document.scrollingElement;
    host.scrollTop = 0;
    const busy = []; const lt0 = (window.__lt || []).length;
    let y = 0; const t0 = performance.now(); let stop = false;
    setTimeout(() => { stop = true; }, ms);
    await new Promise((done) => {
      const step = () => {
        const a = performance.now(); y += 40; host.scrollTop = y;
        setTimeout(() => { busy.push(performance.now() - a); if (!stop) requestAnimationFrame(step); else done(); }, 0);
      };
      requestAnimationFrame(step);
    });
    const dur = performance.now() - t0;
    const lt = (window.__lt || []).slice(lt0);
    busy.sort((a, b) => a - b);
    return {
      frames: busy.length, dur: Math.round(dur),
      busyAvg: +(busy.reduce((a, b) => a + b, 0) / Math.max(1, busy.length)).toFixed(1),
      busyP95: +(busy[Math.floor(busy.length * 0.95)] || 0).toFixed(1),
      busyMax: +(busy[busy.length - 1] || 0).toFixed(1),
      longTasks: lt.length, ltMax: lt.length ? Math.max(...lt) : 0,
      scrollHeight: Math.round(host.scrollHeight), clientHeight: Math.round(host.clientHeight),
      rows: document.querySelectorAll('[data-sidebar-row],tbody tr').length,
    };
  }, ms);

  const out = {};
  for (const route of (process.env.ROUTES || '#/game-log,#/instance-history,#/friends').split(',')) {
    out[route] = {};
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' });
    await sleep(6000);
    for (const [name, css] of Object.entries(VARIANTS)) {
      let h = null;
      if (css) h = await page.addStyleTag({ content: css });
      await sleep(300);
      const r = await measure(2000);
      if (h) await h.evaluate((n) => n.remove());
      await page.evaluate(() => { for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY)) e.scrollTop = 0; } document.scrollingElement.scrollTop = 0; });
      await sleep(200);
      const r2 = await measure(2000);
      out[route][name] = { first: r, second: r2 };
      console.log(route, name, JSON.stringify({ avg: r.busyAvg, p95: r.busyP95, lt: r.longTasks, ltMax: r.ltMax, avg2: r2.busyAvg, p952: r2.busyP95, lt2: r2.longTasks, rows: r.rows }));
    }
  }
  const dest = process.argv[2] || path.join(root, 'perf12-ab2.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('saved', dest);
} finally { if (browser) await browser.close(); bridge.kill(); }
