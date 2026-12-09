// 诊断：好友列表实际调用哪些 invoke 命令（命令名 + 结果形状/行数）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19431, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
const shape = (v) => Array.isArray(v) ? `arr(${v.length})` : v && typeof v === 'object' ? `obj{${Object.keys(v).slice(0, 8).join(',')}}` : typeof v;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const seen = new Map();
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch();
    const req = JSON.parse(route.request().postData() || '{}');
    const body = await resp.json();
    const shapeStr = shape(body?.result);
    const key = `${req.cmd} :: ${shapeStr}`;
    seen.set(key, (seen.get(key) || 0) + 1);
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
  seen.clear();
  await page.goto(base + '/#/social/friend-list', { waitUntil: 'domcontentloaded' });
  await sleep(7000);
  const dom = await page.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll('div')) {
      const s = getComputedStyle(e);
      if (!/(auto|scroll)/.test(s.overflowY)) continue;
      out.push({ cls: (e.getAttribute('class') || '').slice(0, 100), sh: e.scrollHeight, ch: e.clientHeight, kids: e.children.length });
    }
    return { scrollers: out, els: document.querySelectorAll('*').length, rows: document.querySelectorAll('[data-virtual-row-key],[data-index],[role="row"]').length, text: document.body.innerText.slice(0, 300) };
  });
  console.log(JSON.stringify(dom, null, 1));
  console.log('=== invoke cmds ===');
  for (const [k, v] of [...seen.entries()].sort((a, b) => b[1] - a[1])) console.log(v + 'x ' + k);
} finally { if (browser) await browser.close(); bridge.kill(); }
