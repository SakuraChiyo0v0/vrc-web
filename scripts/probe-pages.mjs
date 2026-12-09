// 探针：登录后依次打开 好友 / 好友位置 / 动态 三页，记录正文摘要与控制台报错
// 用法: node scripts/probe-pages.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => {
  try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); }
})();

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19022);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

let browser;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(250); }
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message.slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text().slice(0, 200)}`); });

  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  await page.waitForTimeout(12000);

  for (const route of ['#/social/friend-list', '#/friends-locations', '#/feed']) {
    errors.length = 0;
    await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(9000);
    const body = await page.evaluate(() => document.body.innerText);
    const lines = body.split('\n').map((s) => s.trim()).filter(Boolean);
    const hard = errors.filter((e) => !/ResizeObserver|React DevTools/.test(e));
    console.log(`\n=== ${route} === url=${page.url()}`);
    console.log(`text(${lines.length} lines): ${lines.slice(0, 25).join(' | ').slice(0, 600)}`);
    console.log(`errors(${hard.length}): ${hard.slice(0, 4).join(' ;; ').slice(0, 700)}`);
    await page.screenshot({ path: path.join(root, `page${route.replace(/\//g, '-')}.png`) });
  }
} catch (error) {
  console.log(`PROBE ERROR ${error.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
