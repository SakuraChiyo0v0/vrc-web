// 第十二阶段：首屏口径 —— 从路由切换到「第一行可见」的时间 + 该时刻之前的长任务
// 口径：首屏卡顿=用户看到内容前的长任务；内容之后的 background 轮询不计入首屏
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19452), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const FRIEND_TARGET = Number(process.env.PERF_FRIENDS || 1100);
const LOG_TARGET = Number(process.env.PERF_SESSIONS || 260);
const ROUTES = (process.env.ROUTES || '#/friends,#/game-log,#/instance-history').split(',');
const inflateFriends = (snap, target) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < target) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(6, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const inflateArray = (arr, target, tweak) => { if (!Array.isArray(arr) || !arr.length) return null; const out = [...arr]; let i = 0; while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; } return out; };

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
const out = { targets: { friends: FRIEND_TARGET, sessions: LOG_TARGET, history: HIST_TARGET }, pages: {} };
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch(); const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflateFriends(snap, FRIEND_TARGET);
      else if (cmd === 'app__game_log_sessions_query') { const rows = inflateArray(r, LOG_TARGET, (c, i) => { c.id = `${c.id}-perf${i}`; c.created_at = new Date(Date.now() - i * 3600_000).toISOString(); c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-perf${i}-${j}`, created_at: new Date(Date.now() - i * 3600_000 - j * 60_000).toISOString() })); }); if (rows) body.result = rows; }
      else if (cmd === 'app__instance_history_query') { const rows = inflateArray(r, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; }); if (rows) body.result = rows; }
      await route.fulfill({ response: resp, body: JSON.stringify(body) });
    } catch { try { await route.continue(); } catch { } }
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(1500);
  await page.addInitScript(() => { }).catch(() => {});
  await page.evaluate(() => {
    window.__lt = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true }); } catch { }
  });

  for (const route of ROUTES) {
    await page.goto(base + '/#/feed', { waitUntil: 'domcontentloaded' }); await sleep(1500);
    await page.evaluate(() => {
      window.__lt = []; window.__t0 = performance.now();
      // 标记已有行：新页面的行是全新 DOM（无 data-pre-nav），避免把上一页的行当成首行
      document.querySelectorAll('[data-sidebar-row],[data-vrow-key],[data-virtual-row-key],tbody tr').forEach((e) => e.setAttribute('data-pre-nav', '1'));
    });
    const res = await page.evaluate(async (route) => {
      const SEL = { '#/friends': '[data-sidebar-row]', '#/game-log': '[data-vrow-key]', '#/instance-history': '[data-virtual-row-key]' };
      const sel = (SEL[route] || 'tbody tr') + ':not([data-pre-nav])';
      const t0 = performance.now();
      const seen = new Promise((resolve) => {
        const tick = () => {
          const row = document.querySelector(sel);
          const r = row && row.getBoundingClientRect();
          if (row && r && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight) {
            // 再等一帧，确认像素已提交
            requestAnimationFrame(() => resolve({ rowMs: Math.round(performance.now() - t0) }));
            return;
          }
          if (performance.now() - t0 > 15000) return resolve({ rowMs: -1 });
          requestAnimationFrame(tick);
        };
        tick();
      });
      location.hash = route;
      const a = await seen;
      const rowMs = a.rowMs;
      const lt = (window.__lt || []).slice();
      const before = lt.filter((e) => e.start - t0 < rowMs);
      return {
        rowMs,
        longBeforeRow: before.length,
        blockingBeforeRow: Math.round(before.reduce((x, e) => x + Math.max(0, e.dur - 50), 0)),
        longAll1s: lt.filter((e) => e.start - t0 < 1000).length,
        lt,
      };
    }, route);
    out.pages[route] = res;
    console.log(route, JSON.stringify({ rowMs: res.rowMs, longBeforeRow: res.longBeforeRow, blockingBeforeRow: res.blockingBeforeRow, longAll1s: res.longAll1s, lt: res.lt.slice(0, 8) }));
    await sleep(1200);
  }
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
} finally { try { await browser?.close(); } catch { } bridge.kill('SIGTERM'); }
