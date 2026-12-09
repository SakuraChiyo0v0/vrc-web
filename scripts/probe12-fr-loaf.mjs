// 第十二阶段：friends 页 LoAF 归因（首屏 + 滚动），并统计头像图片规模/解码属性
// 用法: node scripts/probe12-fr-loaf.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19427, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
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

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__loaf = [];
    window.__marks = [];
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
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch(); const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflateFriends(snap, 1100);
      await route.fulfill({ response: resp, body: JSON.stringify(body) });
    } catch { try { await route.continue(); } catch { } }
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(3000);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(2000);

  const summarize = () => page.evaluate(() => {
    const all = window.__loaf || [];
    const long = all.filter((e) => e.dur > 50);
    const byFn = new Map();
    for (const e of long) for (const s of e.scripts) { const k = `${s.url} :: ${s.fn || '(anon)'} :: ${s.inv}`; byFn.set(k, (byFn.get(k) || 0) + s.dur); }
    return {
      loaf: all.length, longFrames: long.length,
      totalMs: Math.round(long.reduce((a, b) => a + b.dur, 0)),
      blockMs: Math.round(long.reduce((a, b) => a + b.block, 0)),
      styleMs: Math.round(long.reduce((a, b) => a + b.style, 0)),
      top: [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => [k, Math.round(v)]),
      worst: long.sort((a, b) => b.dur - a.dur).slice(0, 6).map((e) => ({ dur: e.dur, block: e.block, render: e.render, style: e.style, scripts: e.scripts.map((s) => `${s.url}::${s.fn}::${s.inv}:${s.dur}`).slice(0, 4) })),
    };
  });

  // 首屏：从新导航开始
  await page.goto(base + '/#/friends', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { window.__loaf = []; });
  await sleep(6000);
  const cold = await summarize();
  const imgs = await page.evaluate(() => {
    const is = [...document.images];
    return {
      count: is.length,
      loadingLazy: is.filter((i) => i.loading === 'lazy').length,
      asyncDecode: is.filter((i) => i.decoding === 'async').length,
      sized: is.filter((i) => i.hasAttribute('width') && i.hasAttribute('height')).length,
      complete: is.filter((i) => i.complete).length,
      naturalAvg: Math.round(is.filter((i) => i.naturalWidth).reduce((a, i) => a + i.naturalWidth * i.naturalHeight, 0) / Math.max(1, is.filter((i) => i.naturalWidth).length)),
      rows: document.querySelectorAll('[data-sidebar-row]').length,
      total: document.querySelectorAll('*').length,
    };
  });
  console.log('COLD', JSON.stringify(cold));
  console.log('IMGS', JSON.stringify(imgs));

  // 滚动期
  await page.evaluate(() => { window.__loaf = []; });
  const sc = await page.evaluate(async (ms) => {
    let sc = null;
    for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
    const host = sc || document.scrollingElement;
    host.scrollTop = 0;
    const frames = []; const t0 = performance.now(); let y = 0;
    await new Promise((d) => { const step = (now) => { frames.push(now); y += 40; host.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
    return { frames: frames.length, kind: sc ? 'inner' : 'window', room: Math.round(host.scrollHeight - host.clientHeight) };
  }, 2500);
  const scroll = await summarize();
  console.log('SCROLL', JSON.stringify(sc), JSON.stringify(scroll));
} finally { if (browser) await browser.close(); bridge.kill(); }
