// 第十二阶段：首屏（路由切换）稳定闸门 —— trace 口径，每路由重复 N 次取中位
// t0 = location.hash 赋值；窗口 = 1200ms；统计 renderer 主线程 Task 忙时/long task/DOM 峰值
// 用法: node scripts/probe12-cold3.mjs [out.json]  ROUTES='#/feed,#/instance-history' REPEAT=3
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19490);
const base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const FRIEND_TARGET = Number(process.env.PERF_FRIENDS || 1100);
const LOG_TARGET = Number(process.env.PERF_SESSIONS || 260);
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const WIN_MS = Number(process.env.PERF_WIN_MS || 1200);
const REPEAT = Number(process.env.REPEAT || 3);
const ROUTES = (process.env.ROUTES || '#/feed,#/friends,#/game-log,#/instance-history').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const parseTrace = (traceStr) => {
  const ev = JSON.parse(traceStr).traceEvents || [];
  const threads = new Map();
  for (const e of ev) if (e.name === 'thread_name' && e.args?.name) threads.set(`${e.pid}:${e.tid}`, e.args.name);
  const keys = [...threads.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
  let best = null;
  for (const k of keys) { const n = ev.filter((e) => `${e.pid}:${e.tid}` === k).length; if (!best || n > best.n) best = { k, n }; }
  if (!best) return { error: 'no CrRendererMain' };
  const mine = ev.filter((e) => `${e.pid}:${e.tid}` === best.k);
  let busy = 0, longTasks = 0, worst = 0, worstName = '';
  const top = {};
  for (const e of mine) {
    if (e.ph !== 'X' || typeof e.dur !== 'number') continue;
    const ms = e.dur / 1000;
    if (e.name === 'Task' || e.name === 'RunTask' || e.name === 'Program') {
      busy += ms; if (ms > 50) longTasks++; if (ms > worst) { worst = ms; worstName = e.name; }
    } else if (ms > 5) { top[e.name] = Math.round((top[e.name] || 0) + ms); }
  }
  return { busyMs: Math.round(busy), longTasks, worstMs: Math.round(worst), worstName, top: Object.fromEntries(Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 8)) };
};

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
const out = { base, winMs: WIN_MS, repeat: REPEAT, pages: {} };
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  if (process.env.PERF_CSS) {
    const css = fs.readFileSync(process.env.PERF_CSS, 'utf8');
    await page.addInitScript((css) => {
      const put = () => { const s = document.createElement('style'); s.id = 'perf-inject-css'; s.textContent = css; document.head.appendChild(s); };
      if (document.head) put(); else document.addEventListener('DOMContentLoaded', put, { once: true });
    }, css);
  }
  const stats = { friends: 0, sessions: 0, history: 0 };
  if (process.env.PERF_NOFONT) {
    await page.route('**/*.{woff,woff2,ttf,otf}', (r) => r.abort()).catch(() => { });
  }
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch();
      const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) stats.friends = inflateFriends(snap, FRIEND_TARGET) || stats.friends;
      else if (cmd === 'app__game_log_sessions_query') {
        const rows = inflateArray(r, LOG_TARGET, (c, i) => { c.id = `${c.id}-perf${i}`; c.created_at = new Date(Date.now() - i * 3600_000).toISOString(); });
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
  await sleep(2000);
  out.inflate = stats;

  const cdp = await ctx.newCDPSession(page);
  const readTrace = async () => {
    const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
    await cdp.send('Tracing.end');
    const ev = await done;
    let trace = '';
    if (ev.stream) {
      for (;;) {
        const c = await cdp.send('IO.read', { handle: ev.stream, size: 20_000_000 });
        trace += c.base64Encoded ? Buffer.from(c.data, 'base64').toString() : c.data;
        if (c.eof) break;
      }
      await cdp.send('IO.close', { handle: ev.stream });
    }
    return trace;
  };

  for (const route of ROUTES) {
    const runs = [];
    for (let r = 0; r < REPEAT; r++) {
      await page.goto(base + '/#/feed', { waitUntil: 'domcontentloaded' }).catch(() => { });
      await sleep(2600);
      await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReturnAsStream' });
      const t = await page.evaluate(async ({ route, winMs }) => {
        const t0 = performance.now();
        location.hash = route;
        let peakEls = 0, peakRows = 0, firstElsAt = -1;
        while (performance.now() - t0 < winMs) {
          await new Promise((res) => requestAnimationFrame(res));
          const e = document.getElementsByTagName('*').length;
          const rows = document.querySelectorAll('[data-sidebar-row],[data-virtual-row-key],[data-vrow-key],tbody tr').length;
          if (e > peakEls) peakEls = e;
          if (rows > peakRows) peakRows = rows;
          if (firstElsAt < 0 && e > peakEls - 1) firstElsAt = Math.round(performance.now() - t0);
        }
        return { peakEls, peakRows };
      }, { route, winMs: WIN_MS });
      const trace = await readTrace();
      if (process.env.SAVE_TRACE) {
        const tp = path.join(root, 'cache', 'scratch', `trace-cold-${route.replace(/[^\w]/g, '')}-${r}.json`);
        fs.mkdirSync(path.dirname(tp), { recursive: true });
        fs.writeFileSync(tp, trace);
        console.log('trace', tp);
      }
      const p = parseTrace(trace);
      runs.push({ ...p, ...t });
    }
    const med = (k) => { const a = runs.map((x) => x[k]).sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
    out.pages[route] = { runs, median: { busyMs: med('busyMs'), longTasks: med('longTasks'), worstMs: med('worstMs'), peakEls: med('peakEls') } };
    console.log(route, JSON.stringify(out.pages[route].median), 'runs', JSON.stringify(runs.map((x) => ({ busy: x.busyMs, lt: x.longTasks, worst: x.worstMs, rows: x.peakRows }))));
  }
  const dest = process.argv[2] || path.join(root, 'cache', 'probe12-cold3.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(out, null, 1));
  console.log('saved', dest);
} finally { try { await browser?.close(); } catch { } bridge.kill('SIGTERM'); }
