// 第十二阶段：通用 CPU Profiler 归因（不按 chunk 过滤，聚合滚动期 self time）
// 用法: node scripts/probe12-prof2.mjs [#/friends,#/game-log,...] [out.json]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19431), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROUTES = (process.argv[2] || '#/friends,#/game-log,#/instance-history').split(',');
const OUT = process.argv[3] || path.join(root, 'perf12-profile2.json');
const inflateFriends = (snap, target) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < target) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(6, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const inflateArray = (arr, target, tweak) => { if (!Array.isArray(arr) || !arr.length) return null; const out = [...arr]; let i = 0; while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; } return out; };
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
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
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  const profile = async (route) => {
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' }); await sleep(6000);
    const scrollInfo = await page.evaluate(() => {
      let sc = null;
      for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
      const host = sc || document.scrollingElement;
      return { kind: sc ? 'inner' : 'window', room: Math.round(host.scrollHeight - host.clientHeight), rows: document.querySelectorAll('tbody tr,[data-sidebar-row],[data-virtual-row-key],[role="row"]').length };
    });
    await cdp.send('Profiler.start');
    const r = await page.evaluate(async () => {
      let sc = null;
      for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
      const host = sc || document.scrollingElement;
      host.scrollTop = 0;
      const frames = []; const t0 = performance.now(); let y = 0;
      await new Promise((d) => { const step = (now) => { frames.push(now); y += 40; host.scrollTop = y; if (now - t0 < 2500) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
      return { frames: frames.length, ms: Math.round(performance.now() - t0), landed: Math.round(host.scrollTop) };
    });
    const { profile: p } = await cdp.send('Profiler.stop');
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    const self = new Map(); const byUrl = new Map(); let total = 0;
    const dt = (p.timeDeltas || []); const samples = p.samples || [];
    for (let i = 0; i < samples.length; i++) {
      const n = byId.get(samples[i]); if (!n) continue; const d = (dt[i] || 0) / 1000; total += d;
      const cf = n.callFrame; const file = (cf.url || '').split('/').pop() || '(native)';
      byUrl.set(file, (byUrl.get(file) || 0) + d);
      const k = `${file} :: ${cf.functionName || '(anon)'} @${cf.lineNumber}`;
      self.set(k, (self.get(k) || 0) + d);
    }
    const rnd = (m) => [...m.entries()].map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1]);
    return { scrollInfo, r, total: Math.round(total), byUrl: rnd(byUrl).slice(0, 8), top: rnd(self).slice(0, 18) };
  };
  const report = {};
  for (const route of ROUTES) { report[route] = await profile(route); console.log(route, report[route].total, 'ms', JSON.stringify(report[route].scrollInfo)); }
  fs.writeFileSync(OUT, JSON.stringify(report, null, 1));
  console.log('saved', OUT);
  for (const [k, v] of Object.entries(report)) { console.log('\n==' + k + '== total ' + v.total); for (const [f, ms] of v.top) console.log('  ' + ms + 'ms  ' + f); }
} finally { if (browser) await browser.close(); bridge.kill(); }
