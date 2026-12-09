// 第十二阶段：路由切换帧的 CPU 归因（CDP Profiler，按自耗时聚合）
// 用法: node scripts/probe12-switchprof.mjs '#/instance-history' [out.json]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19461);
const base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const ROUTE = process.argv[2] || '#/instance-history';
const FRIEND_TARGET = 1100, LOG_TARGET = 260, HIST_TARGET = 1200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const inflateFriends = (snap, target) => {
  const src = Object.values(snap.friendsById || {});
  if (!src.length) return 0;
  let i = 0;
  while (Object.keys(snap.friendsById).length < target) {
    const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(6, '0')}`;
    snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 === 0 ? 'offline' : 'online' } };
    snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++;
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
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch(); const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
      const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
      if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflateFriends(snap, FRIEND_TARGET);
      else if (cmd === 'app__game_log_sessions_query') { const rows = inflateArray(r, LOG_TARGET, (c, i) => { c.id = `${c.id}-p${i}`; c.created_at = new Date(Date.now() - i * 3600_000).toISOString(); }); if (rows) body.result = rows; }
      else if (cmd === 'app__instance_history_query') { const rows = inflateArray(r, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; }); if (rows) body.result = rows; }
      await route.fulfill({ response: resp, body: JSON.stringify(body) });
    } catch { try { await route.continue(); } catch { } }
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(3000);

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
  await cdp.send('Profiler.start');
  const t0 = Date.now();
  await page.evaluate((r) => { location.hash = r; }, ROUTE);
  await sleep(1400);
  console.log('hashAtMs', Date.now() - t0);
  const { profile } = await cdp.send('Profiler.stop');

  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const total = profile.endTime - profile.startTime;
  const dt = profile.timeDeltas || [];
  profile.samples.forEach((id, i) => {
    const n = nodes.get(id); if (!n) return;
    const cf = n.callFrame;
    const key = `${(cf.url || '').split('/').pop() || '(native)'} :: ${cf.functionName || '(anon)'} :${cf.lineNumber}`;
    self.set(key, (self.get(key) || 0) + (dt[i] || 0));
  });
  const rows = [...self.entries()].map(([k, v]) => [k, Math.round(v / 1000)]).sort((a, b) => b[1] - a[1]);
  console.log('route', ROUTE, 'profileMs', Math.round(total / 1000));
  for (const [k, v] of rows.slice(0, 22)) console.log(String(v).padStart(6), k);
  // 调用方归因：对热点 native 函数，按「父帧」聚合自耗时
  const parentOf = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parentOf.set(c, n.id);
  const callerAgg = {};
  profile.samples.forEach((id, i) => {
    const n = nodes.get(id); if (!n) return;
    const name = n.callFrame.functionName || '(anon)';
    if (!/scrollTop|scrollHeight|offsetHeight|getBoundingClientRect|(program)/.test(name)) return;
    let p = nodes.get(parentOf.get(id)); const chain = [];
    for (let k = 0; k < 4 && p; k++) { const cf = p.callFrame; chain.push(`${(cf.url || '').split('/').pop()}:${cf.functionName || '(anon)'}:${cf.lineNumber}`); p = nodes.get(parentOf.get(p.id)); }
    const key = `${name} <= ${chain.join(' < ')}`;
    callerAgg[key] = (callerAgg[key] || 0) + (dt[i] || 0);
  });
  const callers = Object.entries(callerAgg).map(([k, v]) => [k, Math.round(v / 1000)]).sort((a, b) => b[1] - a[1]).slice(0, 10);
  console.log('-- callers --');
  for (const [k, v] of callers) console.log(String(v).padStart(6), k);
  if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify({ route: ROUTE, total: Math.round(total / 1000), rows: rows.slice(0, 60), callers }, null, 1));
} finally { try { await browser?.close(); } catch { } bridge.kill('SIGTERM'); }
