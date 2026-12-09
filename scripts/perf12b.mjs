// 第十二阶段：可复现闸门 v2 —— 主线程预算 + long task（完成定义允许「long task 统计」）
// 背景：本机无 /dev/dri，无头 Chromium 只有 SwiftShader 软件光栅，
//      rAF 帧率天花板 ~25fps（连轻页面 #/feed 都到不了 60），帧率不能作为判据。
//      改用与光栅无关的主线程指标：每帧主线程忙时预算 16.7ms + 滚动期 long task 数。
// 用法: node scripts/perf12b.mjs [out.json]   ROUTES='#/feed,#/game-log' 可限定
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19450);
const base = (process.env.BASE || `http://127.0.0.1:${port}/vrcx`).replace(/\/+$/, '');
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const FRIEND_TARGET = Number(process.env.PERF_FRIENDS || 1100);
const LOG_TARGET = Number(process.env.PERF_SESSIONS || 260);
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const SCROLL_MS = Number(process.env.PERF_SCROLL_MS || 2500);
const ROUTES = (process.env.ROUTES || '#/friends,#/game-log,#/instance-history').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// —— 放大数据：克隆真实行，形状不变 ——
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
  const out = [...arr];
  let i = 0;
  while (out.length < target) {
    const c = JSON.parse(JSON.stringify(arr[i % arr.length]));
    tweak(c, i);
    out.push(c);
    i++;
  }
  return out;
};

// —— trace 解析：只取 renderer 主线程 ——
const parseTrace = (traceStr, scrollMs) => {
  const ev = JSON.parse(traceStr).traceEvents || [];
  const threads = new Map(); // "pid:tid" -> name
  for (const e of ev) if (e.name === 'thread_name' && e.args?.name) threads.set(`${e.pid}:${e.tid}`, e.args.name);
  const mainKeys = [...threads.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
  let best = null;
  for (const k of mainKeys) {
    const n = ev.filter((e) => `${e.pid}:${e.tid}` === k).length;
    if (!best || n > best.n) best = { k, n };
  }
  if (!best) return { error: 'no CrRendererMain thread' };
  const mine = ev.filter((e) => `${e.pid}:${e.tid}` === best.k);
  const buck = { js: 0, style: 0, layout: 0, paint: 0, event: 0, other: 0 };
  const bucketOf = (n) => {
    if (/^(FunctionCall|EvaluateScript|v8\.run|v8\.compile|v8\.execute|TimerFire|FireAnimationFrame|FireIdleCallback|XHRLoad|ResourceReceiveResponse|ParseHTML|CompileScript|MinorGC|MajorGC)$/.test(n)) return 'js';
    if (n === 'UpdateLayoutTree' || n === 'RecalculateStyles') return 'style';
    if (n === 'Layout' || n === 'UpdateLayerTree') return 'layout';
    if (/^(Paint|PaintImage|PrePaint|Layerize|RasterTask)/.test(n)) return 'paint';
    if (/^(EventDispatch|HitTest|ScrollLayer|CommitLoad)/.test(n)) return 'event';
    return 'other';
  };
  let busy = 0, longTasks = 0, worst = 0;
  for (const e of mine) {
    if (e.ph !== 'X' || typeof e.dur !== 'number') continue;
    if (e.name === 'Task' || e.name === 'RunTask' || e.name === 'Program') {
      busy += e.dur / 1000;
      if (e.dur / 1000 > 50) longTasks++;
      worst = Math.max(worst, e.dur / 1000);
    }
    if (e.name === 'Task' || e.name === 'FunctionCall' || e.name === 'EventDispatch' || e.name === 'Layout' || e.name === 'UpdateLayoutTree' || e.name === 'Paint' || e.name === 'PrePaint') {
      const b = bucketOf(e.name);
      // 只统计叶子级别的近似：Task 不重复计入 bucket
      if (e.name !== 'Task') buck[b] += e.dur / 1000;
    }
  }
  const frames = Math.max(1, Math.round(scrollMs / 16.7));
  return {
    thread: best.k, events: best.n,
    busyMs: Math.round(busy), worstTaskMs: Math.round(worst), longTasks,
    budgetPerFrameMs: +(busy / frames).toFixed(1),
    bucketsMs: Object.fromEntries(Object.entries(buck).map(([k, v]) => [k, Math.round(v)])),
  };
};

const bridge = process.env.BASE ? null : spawn('node', [path.join(root, 'bridge.mjs'), String(port)], {
  env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'],
});
const out = { base, targets: { friends: FRIEND_TARGET, sessions: LOG_TARGET, history: HIST_TARGET }, pages: {} };

try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { /* wait */ } await sleep(400); }
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  let page;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await ctx.newPage();
    if (process.env.PERF_CSS) {
      const css = fs.readFileSync(process.env.PERF_CSS, 'utf8');
      await page.addInitScript((css) => {
        const put = () => { const s = document.createElement('style'); s.id = 'perf-inject-css'; s.textContent = css; document.head.appendChild(s); };
        if (document.head) put(); else document.addEventListener('DOMContentLoaded', put, { once: true });
      }, css);
    }
    await page.addInitScript(() => {
      window.__perfLt = [];
      try {
        new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perfLt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
      } catch { /* 老浏览器 */ }
    });
    if (process.env.PERF_NOFONT) {
      // 单变量：拦字体 → 验证「字体迟到触发整文档重排」假设
      // =remote 只拦 Google Fonts（本地自托管 geist 仍生效，用来区分远端 CJK 切片 vs 本地子集）
      const remote = process.env.PERF_NOFONT === 'remote';
      const pat = remote ? /fonts\.(googleapis|gstatic)\.com/ : '**/*.{woff,woff2,ttf,otf}';
      await page.route(pat, (r) => r.abort()).catch(() => {});
    }
    const inflateStats = { friends: 0, sessions: 0, history: 0 };
    await page.route('**/invoke', async (route) => {
      try {
      const resp = await route.fetch();
      const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) {
        inflateStats.friends = inflateFriends(snap, FRIEND_TARGET) || inflateStats.friends;
      } else if (cmd === 'app__game_log_sessions_query') {
        const rows = inflateArray(r, LOG_TARGET, (c, i) => {
          c.id = `${c.id}-perf${i}`;
          c.created_at = new Date(Date.now() - i * 3600_000).toISOString();
          c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-perf${i}-${j}`, created_at: new Date(Date.now() - i * 3600_000 - j * 60_000).toISOString() }));
        });
        if (rows) { body.result = rows; inflateStats.sessions = rows.length; }
      } else if (cmd === 'app__instance_history_query') {
        const rows = inflateArray(r, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; });
        if (rows) { body.result = rows; inflateStats.history = rows.length; }
      }
      await route.fulfill({ response: resp, body: JSON.stringify(body) });
      } catch { try { await route.continue(); } catch { /* paging closed */ } }
    });

    if (process.env.PERF_INIT) await page.addInitScript({ content: fs.readFileSync(process.env.PERF_INIT, 'utf8') });
    await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
    await sleep(2500);
    if (await page.locator('#react-login-username').count()) {
      await page.fill('#react-login-username', 'SakuraChiyoQAQ');
      await page.fill('#react-login-password', 'placeholder-password');
      await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
    }
    for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
    await sleep(1500);
    out.inflate = inflateStats;

    const cdp = await ctx.newCDPSession(page);
    const grabTrace = async () => {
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
    const scrollOnce = (ms) => page.evaluate(async (ms) => {
      let sc = null;
      for (const e of document.querySelectorAll('div')) {
        const s = getComputedStyle(e);
        if (!/(auto|scroll)/.test(s.overflowY)) continue;
        const room = e.scrollHeight - e.clientHeight;
        if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e;
      }
      const win = !sc;                       // 好友表是整页滚动，没有内层容器
      const host = win ? document.scrollingElement : sc;
      const room = host.scrollHeight - host.clientHeight;
      if (room < 200) return { scroller: false, room };
      host.scrollTop = 0;
      const rows = document.querySelectorAll('tbody tr,[data-sidebar-row],[data-virtual-row-key],[role="row"]').length;
      const frames = [];
      const t0 = performance.now();
      let y = 0;
      await new Promise((d) => {
        const step = (now) => { frames.push(now); y += 40; host.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); };
        requestAnimationFrame(step);
      });
      return { scroller: true, kind: win ? 'window' : 'inner', room: Math.round(room), rows, frames: frames.length, landed: Math.round(host.scrollTop) };
    }, ms);

    for (const route of ROUTES) {
      const rec = {};
      // 冷启基线只在「本次路由切换」内统计：page.goto 只改 hash 不会重载 SPA，
      // 不重置的话 __perfLt 会从登录起累积，cold 变成整段启动总账（此前 17-23 个长任务的来历）。
      await page.evaluate(() => { window.__perfLt = []; }).catch(() => {});
      await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' });
      await sleep(6000);
      if (process.env.FRIENDS_MAXPAGE && /friend/.test(route)) {
        const sel = page.locator('button, [role="combobox"]').filter({ hasText: /^\s*\d+\s*[▼▾]?\s*$/ }).first();
        if (await sel.count()) {
          await sel.click();
          await sleep(500);
          const choice = page.locator('[role="option"], [role="menuitem"]').filter({ hasText: /^\s*100\s*$/ }).first();
          if (await choice.count()) { await choice.click(); await sleep(2500); }
          else await page.keyboard.press('Escape');
        }
        rec.pageSize = await page.evaluate(() => (document.body.innerText.match(/显示\s*\d+\s*\/\s*\d+[^\n]*/) || [null])[0]);
      }
      // 首屏：导航以来的 long task（页面自己的 PerformanceObserver 记录）
      rec.cold = await page.evaluate(() => {
        const lt = (window.__perfLt || []).slice();
        return { longTasks: lt.length, blockingMs: Math.round(lt.reduce((a, b) => a + Math.max(0, b - 50), 0)) };
      }).catch(() => ({}));
      await page.evaluate(async () => {
        let sc = null;
        for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
        if (sc) sc.scrollTop = 0;
      });
      await scrollOnce(800); // 预热
      // 静止基线：不滚动也测一段，用来区分「滚动成本」和「应用常驻 rAF/轮询成本」
      const CATS = process.env.PERF_CATS || 'devtools.timeline,disabled-by-default-devtools.timeline';
      await cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReturnAsStream' });
      await sleep(SCROLL_MS);
      rec.idle = parseTrace(await grabTrace(), SCROLL_MS);
      await cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReturnAsStream' });
      rec.scroll = await scrollOnce(SCROLL_MS);
      const scrollTrace = await grabTrace();
      if (process.env.PERF_TRACE_OUT) fs.writeFileSync(process.env.PERF_TRACE_OUT, scrollTrace);
      rec.trace = parseTrace(scrollTrace, SCROLL_MS);
      rec.scrollCostMs = rec.trace.busyMs - rec.idle.busyMs;
      rec.verdict = rec.trace.budgetPerFrameMs < 16.7 && rec.trace.longTasks === 0 ? 'PASS' : 'FAIL';
      out.pages[route] = rec;
      console.log(route, JSON.stringify({ ...rec, trace: rec.trace }));
    }
  } finally {
    await page?.unrouteAll?.({ behavior: 'ignoreErrors' }).catch(() => {});
    await browser.close();
  }
  const dest = process.argv[2] || path.join(root, 'perf12b.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('saved', dest);
} finally {
  if (bridge) bridge.kill();
}
