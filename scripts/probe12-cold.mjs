// 第十二阶段：三页「首屏」LoAF 归因（只统计路由切换后的第一屏，前置数据注入同 perf12b）
// 用法: node scripts/probe12-cold.mjs   ROUTES='#/instance-history' 可限定
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19428), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROUTES = (process.env.ROUTES || '#/friends,#/game-log,#/instance-history').split(',');
const HIST = Number(process.env.PERF_HISTORY || 1200);

const inflateFriends = (snap, target) => {
  const src = Object.values(snap.friendsById || {});
  if (!src.length) return 0;
  let i = 0;
  while (Object.keys(snap.friendsById).length < target) {
    const s = src[i % src.length];
    const id = `usr_perf${String(i).padStart(6, '0')}`;
    snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' } };
    snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence };
    i++;
  }
  return i;
};
const inflateArray = (arr, target, tweak) => {
  if (!Array.isArray(arr) || !arr.length) return null;
  const out = [...arr]; let i = 0;
  while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; }
  return out;
};

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__loaf = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__loaf.push({
          start: Math.round(e.startTime), dur: Math.round(e.duration), block: Math.round(e.blockingDuration),
          render: Math.round(e.renderStart > 0 ? e.renderStart - e.startTime : 0),
          style: Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0),
          scripts: (e.scripts || []).map((s) => ({ fn: s.sourceFunctionName || '', url: (s.sourceURL || '').split('/').pop(), inv: (s.invoker || '').split('(')[0], dur: Math.round(s.duration), char: s.sourceCharPosition })),
        });
      }).observe({ type: 'long-animation-frame', buffered: true });
    } catch { }
  });
  const stats = { friends: 0, sessions: 0, history: 0 };
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch(); const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) stats.friends = inflateFriends(snap, 1100) || stats.friends;
      else if (cmd === 'app__game_log_sessions_query') { const o = inflateArray(r, 260, (c, i) => { c.id = `${c.id}-p${i}`; c.created_at = new Date(Date.now() - i * 3600e3).toISOString(); c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-p${i}-${j}`, created_at: new Date(Date.now() - i * 3600e3 - j * 60e3).toISOString() })); }); if (o) { body.result = o; stats.sessions = o.length; } }
      else if (cmd === 'app__instance_history_query') { const o = inflateArray(r, HIST, (c, i) => { c.created_at = new Date(Date.now() - i * 1800e3).toISOString(); c.time = i * 1800e3; }); if (o) { body.result = o; stats.history = o.length; } }
      await route.fulfill({ response: resp, body: JSON.stringify(body) });
    } catch { try { await route.continue(); } catch { } }
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(3000);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(2000);
  console.log('inflate', JSON.stringify(stats));

  for (const route of ROUTES) {
    if (route !== ROUTES[0]) await page.goto(base + '/#/feed').catch(() => {});
    await sleep(1200);
    await page.evaluate(() => { window.__loaf = []; });
    const t0 = Date.now();
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' });
    await sleep(5000);
    const r = await page.evaluate(() => {
      const long = (window.__loaf || []).filter((e) => e.dur > 50);
      const byFn = new Map();
      for (const e of long) for (const s of e.scripts) { const k = `${s.url} :: ${s.fn || '(anon)'} :: ${s.inv}`; byFn.set(k, (byFn.get(k) || 0) + s.dur); }
      return {
        longFrames: long.length,
        totalMs: Math.round(long.reduce((a, b) => a + b.dur, 0)),
        blockMs: Math.round(long.reduce((a, b) => a + b.block, 0)),
        styleMs: Math.round(long.reduce((a, b) => a + b.style, 0)),
        top: [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} = ${Math.round(v)}ms`),
        worst: long.sort((a, b) => b.dur - a.dur).slice(0, 5),
        rows: document.querySelectorAll('[data-sidebar-row]').length,
        els: document.querySelectorAll('*').length,
      };
    });
    console.log(route, `elapsed=${Math.round((Date.now() - t0) / 100) / 10}s`, JSON.stringify(r));
  }
} finally { if (browser) await browser.close(); bridge.kill(); }
