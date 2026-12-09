// 快速路由探针：打印指定 hash 路由的正文与报错
// 用法: node scripts/probe-routes.mjs [port] '#/a' '#/b' ...
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19072);
const base = `http://127.0.0.1:${port}`;
const routes = process.argv.slice(3).length ? process.argv.slice(3) : ['#/favorites/worlds', '#/favorites/avatars', '#/favorites/friends'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message.slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text().slice(0, 200)}`); });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 300) break; }
  for (const route of routes) {
    errors.length = 0;
    await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(7000);
    const info = await page.evaluate(() => {
      const t = document.body.innerText;
      const main = document.querySelector('main')?.innerText || '';
      return { len: t.length, url: location.hash, main: main.slice(0, 900), body: t.slice(0, 1500) };
    });
    const hard = errors.filter((e) => !/ResizeObserver|React DevTools/.test(e));
    console.log(`\n=== ${route} === actual=${info.url} text=${info.len}`);
    console.log(`main: ${info.main.replace(/\n/g, ' | ').slice(0, 700)}`);
    console.log(`errors(${hard.length}): ${hard.slice(0, 3).join(' ;; ').slice(0, 400)}`);
  }
} catch (e) {
  console.log(`PROBE ERROR ${e.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
