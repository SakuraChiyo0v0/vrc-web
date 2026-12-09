// 第十二阶段：LoAF（long-animation-frame）归因 + game-log 结构/变体测量
// 用法: node scripts/probe12-loaf.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19426, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflateFriends = (snap, target) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < target) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(6, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const inflateArray = (arr, target, tweak) => { if (!Array.isArray(arr) || !arr.length) return null; const out = [...arr]; let i = 0; while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; } return out; };
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__loaf = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ start: Math.round(e.startTime), dur: Math.round(e.duration), block: Math.round(e.blockingDuration), render: Math.round(e.renderStart - e.startTime), style: Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0), scripts: (e.scripts || []).map((s) => ({ fn: s.sourceFunctionName || '', url: (s.sourceURL || '').split('/').pop(), inv: s.invoker || '', dur: Math.round(s.duration), char: s.sourceCharPosition })) }); }).observe({ type: 'long-animation-frame', buffered: true }); } catch { }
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
    window.__loaf = [];
    const frames = []; const t0 = performance.now(); let y = 0;
    await new Promise((d) => { const step = (now) => { frames.push(now); y += 40; if (sc) sc.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
    const del = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
    return { fps: Math.round(frames.length / (performance.now() - t0) * 1000), p95: Math.round(del[Math.floor(del.length * .95)] || 0), max: Math.round(del[del.length - 1] || 0) };
  }, ms);

  const loafTop = () => page.evaluate(() => {
    const all = window.__loaf || [];
    const byFn = new Map();
    for (const e of all) for (const s of e.scripts) { const k = `${s.url} :: ${s.fn || '(anon)'} :: ${s.inv || ''}`; byFn.set(k, (byFn.get(k) || 0) + s.dur); }
    return { frames: all.length, totalMs: all.reduce((a, b) => a + b.dur, 0), maxDur: all.reduce((a, b) => Math.max(a, b.dur), 0), styleMs: all.reduce((a, b) => a + b.style, 0), top: [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8) };
  });

  for (const route of ['#/game-log', '#/instance-history']) {
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' }); await sleep(6000);
    const info = await page.evaluate(() => {
      const sticky = [...document.querySelectorAll('div.bg-muted')].filter((e) => getComputedStyle(e).position === 'sticky');
      const st = sticky[0] ? getComputedStyle(sticky[0]) : null;
      return {
        els: document.querySelectorAll('*').length,
        sections: document.querySelectorAll('section').length,
        cvDivs: document.querySelectorAll('[style*="content-visibility"]').length,
        sticky: sticky.length,
        stickyStyle: st ? { bf: st.backdropFilter, wc: st.willChange, tf: st.transform, z: st.zIndex } : null,
      };
    });
    const r0 = await scroll(2500); const l0 = await loafTop();
    const tag = await page.addStyleTag({ content: 'div.bg-muted.sticky, div.sticky.top-0 { transform: translateZ(0); will-change: transform; }' });
    await sleep(400);
    const r1 = await scroll(2500); const l1 = await loafTop();
    await tag.evaluate((n) => n.remove()); await sleep(300);
    console.log(route, 'info', JSON.stringify(info));
    console.log(route, 'base', JSON.stringify(r0), JSON.stringify(l0));
    console.log(route, 'compositedSticky', JSON.stringify(r1), JSON.stringify(l1));
  }
} finally { if (browser) await browser.close(); bridge.kill(); }
