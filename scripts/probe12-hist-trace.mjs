// 第十二阶段：instance-history 首屏 trace 归因（Paint/Layerize/PrePaint/Layout 谁在吃时间）
// 用法: node scripts/probe12-hist-trace.mjs out.json
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19429), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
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
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      if (cmd === 'app__instance_history_query') {
        const rows = inflateArray(body.result, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; });
        if (rows) body.result = rows;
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
  await sleep(1500);
  const cdp = await ctx.newCDPSession(page);
  const grabTrace = async () => {
    const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
    await cdp.send('Tracing.end');
    const ev = await done; let trace = '';
    if (ev.stream) {
      for (;;) { const c = await cdp.send('IO.read', { handle: ev.stream, size: 20_000_000 }); trace += c.base64Encoded ? Buffer.from(c.data, 'base64').toString() : c.data; if (c.eof) break; }
      await cdp.send('IO.close', { handle: ev.stream });
    }
    return trace;
  };
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink,cc', transferMode: 'ReturnAsStream' });
  await page.goto(base + '/#/instance-history', { waitUntil: 'domcontentloaded' });
  await sleep(5000);
  const traceStr = await grabTrace();
  fs.writeFileSync('/opt/data/cache/scratch/trace-hist-cold.json', traceStr);
  const ev = JSON.parse(traceStr).traceEvents || [];
  const threads = new Map();
  for (const e of ev) if (e.name === 'thread_name' && e.args?.name) threads.set(`${e.pid}:${e.tid}`, e.args.name);
  const mainKeys = [...threads.entries()].filter(([, n]) => n === 'CrRendererMain' || n === 'Compositor' || n === 'CrBrowserMain').map(([k]) => k);
  const out = {};
  for (const k of mainKeys) {
    const name = threads.get(k);
    const agg = {};
    for (const e of ev) {
      if (`${e.pid}:${e.tid}` !== k || !e.ph || e.ph !== 'X' || !e.dur) continue;
      const a = (agg[e.name] ||= { n: 0, ms: 0 });
      a.n++; a.ms += e.dur / 1000;
    }
    out[name] = Object.entries(agg).map(([n, v]) => ({ name: n, n: v.n, ms: Math.round(v.ms) })).sort((a, b) => b.ms - a.ms).slice(0, 18);
  }
  console.log(JSON.stringify(out, null, 1));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
} finally {
  try { await browser?.close(); } catch { }
  bridge.kill('SIGTERM');
}
