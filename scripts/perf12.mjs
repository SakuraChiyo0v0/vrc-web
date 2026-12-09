// 第十二阶段：长列表性能闸门（1000+ 行好友/游戏日志/房间历史）
// 用法: node scripts/perf12.mjs [输出json路径]
// 做法：本地起 bridge，登录后把好友/会话/房间历史响应放大到 1000+ 行（克隆真实行，形状不变），
//      用 PerformanceObserver 统计 long task（>50ms）与滚动帧间隔，输出首屏/滚动指标。
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19420);
const base = (process.env.BASE || `http://127.0.0.1:${port}/vrcx`).replace(/\/+$/, '');
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const FRIEND_TARGET = Number(process.env.PERF_FRIENDS || 1100);
const LOG_TARGET = Number(process.env.PERF_SESSIONS || 260);
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const inflateFriends = (snap, target) => {
  const src = Object.values(snap.friendsById || {});
  if (!src.length) return { added: 0 };
  let i = 0;
  while (Object.keys(snap.friendsById).length < target) {
    const s = src[i % src.length];
    const id = `usr_perf${String(i).padStart(6, '0')}`;
    snap.friendsById[id] = {
      ...s, id,
      displayName: `${s.displayName}·${i}`,
      $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' },
    };
    snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence };
    i++;
  }
  return { added: i };
};

const inflateArray = (arr, target, tweak) => {
  if (!Array.isArray(arr) || !arr.length) return { added: 0 };
  const out = [...arr];
  let i = 0;
  while (out.length < target) {
    const c = JSON.parse(JSON.stringify(arr[i % arr.length]));
    tweak(c, i);
    out.push(c);
    i++;
  }
  return { rows: out, added: i };
};

let browser;
const bridge = process.env.BASE ? null : spawn('node', [path.join(root, 'bridge.mjs'), String(port)], {
  env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'],
});
const out = { base, targets: { friends: FRIEND_TARGET, sessions: LOG_TARGET, history: HIST_TARGET }, pages: {} };
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch { /* wait */ } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__lt = [];
    try {
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__lt.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true });
    } catch { /* 老浏览器 */ }
  });
  const inflateStats = { friends: 0, sessions: 0, history: 0 };
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch();
    const body = await resp.json();
    const cmd = JSON.parse(route.request().postData() || '{}').cmd;
    const r = body.result;
    const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) {
      inflateStats.friends = inflateFriends(snap, FRIEND_TARGET).added || inflateStats.friends;
    } else if (cmd === 'app__game_log_sessions_query') {
      const res = inflateArray(r, LOG_TARGET, (c, i) => {
        c.id = `${c.id}-perf${i}`;
        c.created_at = new Date(Date.now() - i * 3600_000).toISOString();
        c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-perf${i}-${j}`, created_at: new Date(Date.now() - i * 3600_000 - j * 60_000).toISOString() }));
      });
      if (res.rows) { body.result = res.rows; inflateStats.sessions = res.added; }
    } else if (cmd === 'app__instance_history_query') {
      const res = inflateArray(r, HIST_TARGET, (c, i) => {
        c.created_at = new Date(Date.now() - i * 1800_000).toISOString();
        c.time = i * 1800_000;
      });
      if (res.rows) { body.result = res.rows; inflateStats.history = res.added; }
    }
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await sleep(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(2000);
  out.inflate = inflateStats;

  const measure = async (route) => {
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' });
    // 首屏：等列表行出现后再等 2.5s 稳定，统计导航以来的 long task
    await sleep(6000);
    return await page.evaluate(async () => {
      const findScroller = () => {
        let best = null;
        for (const e of document.querySelectorAll('div')) {
          const s = getComputedStyle(e);
          if (!/(auto|scroll)/.test(s.overflowY)) continue;
          const room = e.scrollHeight - e.clientHeight;
          if (room > 200 && (!best || room > best.scrollHeight - best.clientHeight)) best = e;
        }
        return best;
      };
      const rowsIn = (el) => (el ? el.querySelectorAll('[data-virtual-row-key],[data-sidebar-row],[role="row"],[data-vrcx-0-list-row],[data-friend-list-row],[data-index]').length : document.querySelectorAll('tbody tr').length);
      const sc = findScroller();
      const info = {
        route: location.hash,
        els: document.querySelectorAll('*').length,
        rowsInDom: rowsIn(sc),
        tableRows: document.querySelectorAll('tbody tr').length,
        scrollHeight: sc ? sc.scrollHeight : 0,
        clientHeight: sc ? sc.clientHeight : 0,
        virtHeight: sc ? [...sc.querySelectorAll(':scope > div[style*="height"]')].map((d) => d.style.height)[0] ?? null : null,
        spacerKids: sc ? [...sc.querySelectorAll(':scope > div[style*="height"]')].map((d) => d.children.length)[0] ?? 0 : 0,
        longTasks: (window.__lt || []).length,
        blockingMs: Math.round((window.__lt || []).reduce((a, b) => a + Math.max(0, b.dur - 50), 0)),
        worst: (window.__lt || []).reduce((a, b) => Math.max(a, b.dur), 0),
      };
      // 滚动：每帧推进 ~40px，滚 3s，统计帧间隔与滚动期间的 long task
      const before = (window.__lt || []).length;
      const frames = [];
      const t0 = performance.now();
      let scrolled = 0;
      await new Promise((done) => {
        const step = (now) => {
          frames.push(now);
          scrolled += 40;
          if (sc) sc.scrollTop = scrolled;
          if (now - t0 < 3000) requestAnimationFrame(step); else done();
        };
        requestAnimationFrame(step);
      });
      const deltas = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
      const p = (q) => (deltas.length ? Math.round(deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * q))]) : -1);
      info.scroll = {
        frames: frames.length,
        fps: Math.round((frames.length / (performance.now() - t0)) * 1000),
        p50: p(0.5), p95: p(0.95), max: deltas.length ? Math.round(deltas[deltas.length - 1]) : -1,
        over33: deltas.filter((d) => d > 33).length,
        longTasks: (window.__lt || []).length - before,
        rowsAfter: rowsIn(findScroller()),
        landedTop: sc ? Math.round(sc.scrollTop) : 0,
      };
      return info;
    });
  };

  for (const route of ['#/social/friend-list', '#/game-log', '#/instance-history']) {
    out.pages[route] = await measure(route);
    console.log(route, JSON.stringify(out.pages[route]));
  }
  const dest = process.argv[2] || path.join(root, 'perf12.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('saved', dest);
} finally {
  if (browser) await browser.close();
  if (bridge) bridge.kill();
}
