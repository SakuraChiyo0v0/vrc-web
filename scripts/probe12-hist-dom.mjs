// instance-history 首屏：请求体量 + DOM 行数 + invoke 耗时分布
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19430), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const inflateArray = (arr, target, tweak) => { if (!Array.isArray(arr) || !arr.length) return null; const out = [...arr]; let i = 0; while (out.length < target) { const c = JSON.parse(JSON.stringify(arr[i % arr.length])); tweak(c, i); out.push(c); i++; } return out; };
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser; const stats = { payloads: [] };
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/invoke', async (route) => {
    try {
      const t0 = Date.now();
      const resp = await route.fetch(); const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      if (cmd === 'app__instance_history_query') {
        const rows = inflateArray(body.result, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; });
        if (rows) body.result = rows;
      }
      const s = JSON.stringify(body);
      if (/history|activity/.test(cmd)) stats.payloads.push({ cmd, bytes: s.length, ms: Date.now() - t0, rows: Array.isArray(body.result) ? body.result.length : null });
      await route.fulfill({ response: resp, body: s });
    } catch { try { await route.continue(); } catch { } }
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(1500);
  await page.evaluate(() => { window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true }); });
  const t0 = Date.now();
  await page.goto(base + '/#/instance-history', { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  const dom = await page.evaluate(() => ({
    elements: document.querySelectorAll('*').length,
    rows: document.querySelectorAll('tbody tr, [data-sidebar-row], [data-virtual-row-key], [role="row"]').length,
    canvases: [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height })),
    textLen: (document.body.innerText || '').length,
    long: window.__long || [],
  }));
  console.log(JSON.stringify({ ms: Date.now() - t0, dom: { ...dom, long: dom.long.slice(0, 12) }, payloads: stats.payloads }, null, 1));
} finally { try { await browser?.close(); } catch { } bridge.kill('SIGTERM'); }
