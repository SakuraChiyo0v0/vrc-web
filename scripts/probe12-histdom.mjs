// 第十二阶段：instance-history 首屏提交的 DOM 体量归因
// 切换后统计：每个主要子树元素数/文本节点数/文本总长度 + 该窗口内的字符级变更量
// 用法: node scripts/probe12-histdom.mjs [out.json]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19470);
const base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const HIST_TARGET = Number(process.env.PERF_HISTORY || 1200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript(() => {
    window.__loaf = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ start: Math.round(e.startTime), dur: Math.round(e.duration), block: Math.round(e.blockingDuration || 0), render: Math.round(e.renderStart > 0 ? e.startTime + e.duration - e.renderStart : 0), scripts: (e.scripts || []).map((s) => ({ fn: s.sourceFunctionName || '', inv: s.invoker || '', dur: Math.round(s.duration) })) }); }).observe({ type: 'long-animation-frame', buffered: true });
    window.__mut = { n: 0, chars: 0, added: 0, removed: 0, attrs: 0 };
  }).catch(() => { });
  let histLen = null;
  await page.route('**/invoke', async (route) => {
    try {
      const resp = await route.fetch();
      const body = await resp.json();
      const cmd = JSON.parse(route.request().postData() || '{}').cmd;
      if (cmd === 'app__instance_history_query') {
        const rows = inflateArray(body.result, HIST_TARGET, (c, i) => { c.created_at = new Date(Date.now() - i * 1800_000).toISOString(); c.time = i * 1800_000; });
        if (rows) { body.result = rows; histLen = rows.length; }
      }
      const txt = JSON.stringify(body);
      await route.fulfill({ response: resp, body: txt });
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
  await sleep(3000);
  await page.goto(base + '/#/feed', { waitUntil: 'domcontentloaded' });
  await sleep(2500);

  const res = await page.evaluate(async ({ histLen }) => {
    const counts = () => {
      const all = document.getElementsByTagName('*');
      let texts = 0, textLen = 0;
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) { texts++; textLen += walk.currentNode.nodeValue.length; }
      return { els: all.length, texts, textLen };
    };
    window.__loaf = [];
    const t0 = performance.now();
    location.hash = '#/instance-history';
    const samples = [];
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      samples.push({ t: Math.round(performance.now() - t0), ...counts() });
    }
    // 每个主要区块的体积（section/main/左侧列表/右侧详情）
    const regions = [...document.querySelectorAll('main > *, main section, [class*=resizable] > *')].slice(0, 12).map((el) => {
      const r = el.getBoundingClientRect();
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let texts = 0, textLen = 0;
      while (walk.nextNode()) { texts++; textLen += walk.currentNode.nodeValue.length; }
      return { tag: el.tagName, id: el.id || '', cls: (el.className || '').toString().slice(0, 60), els: el.getElementsByTagName('*').length + 1, texts, textLen, w: Math.round(r.width), h: Math.round(r.height) };
    });
    const lt = (window.__loaf || []).filter((e) => e.dur > 50);
    return { histLen, samples: samples.filter((s, i) => i === 0 || i === 2 || i === 5 || i === 10 || i === 20 || i === 39), regions, longFrames: lt.map((e) => ({ at: Math.round(e.start - t0), dur: e.dur, block: e.block, render: e.render, scripts: e.scripts.slice(0, 3) })) };
  }, { histLen });
  const dest = process.argv[2] || path.join(root, 'cache', 'probe12-histdom.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res.longFrames));
  console.log('samples', JSON.stringify(res.samples));
  console.log('regions'); for (const r of res.regions) console.log(' ', JSON.stringify(r));
  console.log('saved', dest);
} finally { try { await browser?.close(); } catch { } bridge.kill('SIGTERM'); }
