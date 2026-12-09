// 第十二阶段：路由切换（首屏）长任务归因
// t0 = 触发 hash 切换的时刻；统计 t0 → 首个业务行可见 之间的 long animation frame，
// 含 script 归属、render（绘制/布局）与 style 拆分。
// 用法: node scripts/probe12-switch.mjs [out.json]  ROUTES='#/friends,#/game-log,#/instance-history'
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19460);
const base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const FRIEND_TARGET = Number(process.env.PERF_FRIENDS || 1100);
const LOG_TARGET = Number(process.env.PERF_SESSIONS || 260);
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const ROUTES = (process.env.ROUTES || '#/friends,#/game-log,#/instance-history').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROW = {
  '#/friends': 'tbody tr, [data-sidebar-row]',
  '#/game-log': '[data-vrow-key], [data-sidebar-row]',
  '#/instance-history': '[data-virtual-row-key], [data-sidebar-row]',
};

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
const out = { base, pages: {} };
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
          start: Math.round(e.startTime), dur: Math.round(e.duration),
          block: Math.round(e.blockingDuration),
          render: Math.round(e.renderStart > 0 ? e.startTime + e.duration - e.renderStart : 0),
          style: Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0),
          scripts: (e.scripts || []).map((s) => ({ fn: s.sourceFunctionName || '', url: (s.sourceURL || '').split('/').pop(), inv: (s.invoker || '').split('(')[0], dur: Math.round(s.duration) })),
        });
      }).observe({ type: 'long-animation-frame', buffered: true });
    } catch { }
  });
  const stats = { friends: 0, sessions: 0, history: 0 };
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch();
      const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) stats.friends = inflateFriends(snap, FRIEND_TARGET) || stats.friends;
      else if (cmd === 'app__game_log_sessions_query') {
        const rows = inflateArray(r, LOG_TARGET, (c, i) => { c.id = `${c.id}-perf${i}`; c.created_at = new Date(Date.now() - i * 3600_000).toISOString(); c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-perf${i}-${j}` })); });
        if (rows) { body.result = rows; stats.sessions = rows.length; }
      } else if (cmd === 'app__instance_history_query') {
        const rows = inflateArray(r, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; });
        if (rows) { body.result = rows; stats.history = rows.length; }
      }
      await route.fulfill({ response: resp, body: JSON.stringify(body) });
    } catch { try { await route.continue(); } catch { } }
  });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(3000);
  out.stats = stats;

  if (process.env.PERF_CSS) {
    const css = fs.readFileSync(process.env.PERF_CSS, 'utf8');
    await page.addStyleTag({ content: css });
    await sleep(300);
    console.log('injected css:', process.env.PERF_CSS);
  }

  for (const route of ROUTES) {
    // 每次测量从 #/feed 切走，保证是真实路由切换
    await page.goto(base + '/#/feed', { waitUntil: 'domcontentloaded' }).catch(() => { });
    await sleep(2500);
    if (process.env.PERF_CSS) {
      const css = fs.readFileSync(process.env.PERF_CSS, 'utf8');
      await page.addStyleTag({ content: css });
      await sleep(300);
    }
    const res = await page.evaluate(async ({ route, rowSel }) => {
      // 先记录旧行数量，避免旧页残留行被当作首行
      const oldCount = document.querySelectorAll(rowSel).length;
      window.__loaf = [];
      const t0 = performance.now();
      location.hash = route;
      let rowMs = -1;
      let peakEls = 0, peakRows = 0;
      const tEnd = t0 + 8000;
      while (performance.now() < tEnd) {
        await new Promise((r) => requestAnimationFrame(r));
        const n = document.querySelectorAll(rowSel).length;
        const e = document.getElementsByTagName('*').length;
        if (e > peakEls) peakEls = e;
        if (n > peakRows) peakRows = n;
        if (n > oldCount && rowMs < 0) { rowMs = Math.round(performance.now() - t0); }
        if (rowMs >= 0 && performance.now() - t0 > rowMs + 1200) break;
      }
      await new Promise((r) => setTimeout(r, 400));
      const lt = (window.__loaf || []).filter((e) => e.dur > 50);
      const rel = (e) => Math.round(e.start - t0);
      return {
        rowMs, oldCount, peakEls, peakRows,
        longTasks: lt.length,
        blockingMs: Math.round(lt.reduce((a, b) => a + Math.max(0, b - 50), 0)),
        frames: lt.map((e) => ({ at: rel(e), dur: e.dur, block: e.block, render: e.render, style: e.style, scripts: e.scripts.slice(0, 4) })),
      };
    }, { route, rowSel: ROW[route] || '[data-sidebar-row]' });
    out.pages[route] = res;
    console.log(route, JSON.stringify({ rowMs: res.rowMs, longTasks: res.longTasks, blockingMs: res.blockingMs, frames: res.frames.map((f) => `${f.at}ms d${f.dur} r${f.render} s${f.style} ${f.scripts.map((x) => x.fn || x.inv).slice(0, 2).join('/')}`) }));
  }
  const dest = process.argv[2] || path.join(root, 'cache', 'probe12-switch.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(out, null, 1));
  console.log('saved', dest);
} finally { try { await browser?.close(); } catch { } bridge.kill('SIGTERM'); }
