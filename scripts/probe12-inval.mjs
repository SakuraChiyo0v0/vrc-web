// 第十二阶段：滚动期样式失效归因（blink invalidationTracking）
// 用法: node scripts/probe12-inval.mjs '#/friends' cache/trace-inval-fr.json
// 复用 perf12b 的数据放大与登录流程，只做一次滚动 + trace，然后按
// UpdateLayoutTree 的 invalidation 原因 / 节点计数聚合。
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
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const ROUTE = process.argv[2] || '#/friends';
const OUT = process.argv[3] || path.join(root, 'cache/trace-inval.json');
const MS = Number(process.env.SCROLL_MS || 1500);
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
  const out = [...arr];
  let i = 0;
  while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; }
  return out;
};

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch {} await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch();
    const body = await resp.json();
    const cmd = JSON.parse(route.request().postData() || '{}').cmd;
    const r = body.result;
    const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflateFriends(snap, 1100);
    else if (cmd === 'app__game_log_sessions_query') { const o = inflateArray(r, 260, (c, i) => { c.id = `${c.id}-p${i}`; }); if (o) body.result = o; }
    else if (cmd === 'app__instance_history_query') { const o = inflateArray(r, 1200, (c, i) => { c.created_at = new Date(Date.now() - i * 1800e3).toISOString(); c.time = i * 1800e3; }); if (o) body.result = o; }
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(1500);
  await page.goto(base + '/' + ROUTE, { waitUntil: 'domcontentloaded' });
  await sleep(6000);

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.invalidationTracking',
    transferMode: 'ReturnAsStream',
  });
  await page.evaluate(async (ms) => {
    let sc = null;
    for (const e of document.querySelectorAll('div')) {
      const s = getComputedStyle(e);
      if (!/(auto|scroll)/.test(s.overflowY)) continue;
      const room = e.scrollHeight - e.clientHeight;
      if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e;
    }
    const host = sc || document.scrollingElement;
    host.scrollTop = 0;
    const t0 = performance.now();
    let y = 0;
    await new Promise((d) => {
      const step = (now) => { y += 40; host.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); };
      requestAnimationFrame(step);
    });
  }, MS);
  const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
  await cdp.send('Tracing.end');
  const ev = await done;
  let trace = '';
  for (;;) { const c = await cdp.send('IO.read', { handle: ev.stream, size: 20_000_000 }); trace += c.base64Encoded ? Buffer.from(c.data, 'base64').toString() : c.data; if (c.eof) break; }
  await cdp.send('IO.close', { handle: ev.stream });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, trace);

  const events = JSON.parse(trace).traceEvents || [];
  const byReason = new Map();
  const byNodeTag = new Map();
  let ult = 0, ultMs = 0, resolveCount = 0, resolveMs = 0;
  for (const e of events) {
    if (e.name === 'UpdateLayoutTree' && e.ph === 'X') { ult++; ultMs += (e.dur || 0) / 1000; }
    if (e.name === 'StyleResolver::ResolveStyle' || e.name === 'ResolveStyle') { resolveCount++; resolveMs += (e.dur || 0) / 1000; }
    if (e.name === 'StyleRecalcInvalidationTracking' || e.name === 'StyleInvalidatorInvalidationTracking') {
      const reason = e.args?.data?.reason || e.args?.data?.observedInvalidationType || 'unknown';
      byReason.set(reason, (byReason.get(reason) || 0) + 1);
      const tag = e.args?.data?.nodeName || e.args?.data?.element?.split('.').pop() || '?';
      byNodeTag.set(tag, (byNodeTag.get(tag) || 0) + 1);
    }
  }
  const top = (m, n = 12) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const summary = {
    route: ROUTE, updateLayoutTree: { count: ult, ms: Math.round(ultMs) },
    resolveStyle: { count: resolveCount, ms: Math.round(resolveMs) },
    topReasons: top(byReason), topNodes: top(byNodeTag),
  };
  console.log(JSON.stringify(summary, null, 2));
  fs.writeFileSync(OUT.replace(/\.json$/, '.summary.json'), JSON.stringify(summary, null, 2));
} finally {
  await browser?.close().catch(() => {});
  bridge.kill();
}
