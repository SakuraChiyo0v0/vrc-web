// 第十二阶段：instance-history 首屏归因 —— LoAF 明细 + canvas 清单（是否 echarts 光栅是主因）
// 用法: node scripts/probe12-hist-cold.mjs [out.json]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19428), base = `http://127.0.0.1:${port}/vrcx`;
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
const out = { base, histTarget: HIST_TARGET };
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__loaf = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__loaf.push({
          start: Math.round(e.startTime), dur: Math.round(e.duration), block: Math.round(e.blockingDuration),
          render: Math.round(e.renderStart > 0 ? e.renderStart - e.startTime : 0),
          styleLayout: Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0),
          scripts: (e.scripts || []).map((s) => ({ fn: s.sourceFunctionName || '', url: (s.sourceURL || '').split('/').pop(), inv: (s.invoker || '').split('(')[0], dur: Math.round(s.duration) })),
        });
      }).observe({ type: 'long-animation-frame', buffered: true });
    } catch { }
  });
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch(); const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      if (cmd === 'app__instance_history_query') {
        const rows = inflateArray(body.result, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; });
        if (rows) { body.result = rows; out.historyRows = rows.length; }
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

  await page.evaluate(() => { window.__loaf = []; window.__t0 = performance.now(); });
  await page.goto(base + '/#/instance-history', { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  out.cold = await page.evaluate(() => {
    const paint = performance.getEntriesByType('paint').map((p) => ({ n: p.name, t: Math.round(p.startTime) }));
    const canvases = [...document.querySelectorAll('canvas')].map((c) => {
      const r = c.getBoundingClientRect();
      return { w: c.width, h: c.height, cssW: Math.round(r.width), cssH: Math.round(r.height), inView: r.top < 900 && r.bottom > 0, cls: (c.className && String(c.className).slice(0, 40)) || '' };
    });
    const long = (window.__loaf || []).filter((e) => e.dur > 50);
    return { paint, canvasCount: canvases.length, canvases, longFrames: long.length,
      totalMs: Math.round(long.reduce((a, b) => a + b.dur, 0)),
      blockingMs: Math.round(long.reduce((a, b) => a + Math.max(0, b.dur - 50), 0)), long };
  });
  // 二次访问（同 SPA 内再进一次），看有缓存后的首屏
  await page.goto(base + '/#/feed', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  await page.evaluate(() => { window.__loaf = []; });
  await page.goto(base + '/#/instance-history', { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  out.warm = await page.evaluate(() => {
    const long = (window.__loaf || []).filter((e) => e.dur > 50);
    return { longFrames: long.length, blockingMs: Math.round(long.reduce((a, b) => a + Math.max(0, b.dur - 50), 0)), long };
  });
  console.log(JSON.stringify(out, null, 1).slice(0, 12000));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
} finally {
  try { await browser?.close(); } catch { }
  bridge.kill('SIGTERM');
}
