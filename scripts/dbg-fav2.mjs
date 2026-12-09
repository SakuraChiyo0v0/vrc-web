// 收藏页远程世界详情为何不水合：记录 /invoke 命令与响应，统计骨架/卡片
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19160);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
const calls = [];
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/invoke')) {
      let cmd = ''; try { cmd = JSON.parse(req.postData() || '{}').cmd; } catch {}
      calls.push({ cmd, at: Date.now() });
    }
  });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
  await page.goto(`${base}/#/favorites/worlds`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(10000);
  const st = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      text: document.body.innerText.length,
      skel: main ? main.querySelectorAll('[class*=skeleton],[class*=Skeleton],[data-slot=skeleton]').length : 0,
      cards: main ? main.querySelectorAll('[data-favorite-item], a[href*="wrld_"], [data-world-id]').length : 0,
      imgs: main ? [...main.querySelectorAll('img')].filter((i) => i.naturalWidth > 0).length : 0,
      head: document.body.innerText.split('\n').filter(Boolean).slice(0, 25),
    };
  });
  const counts = {};
  for (const c of calls) counts[c.cmd] = (counts[c.cmd] || 0) + 1;
  console.log('URL', page.url());
  console.log('stats', JSON.stringify(st));
  console.log('invokes', JSON.stringify(counts));
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
