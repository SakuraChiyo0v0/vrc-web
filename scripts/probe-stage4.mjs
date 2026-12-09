// 第四阶段基线探针：六个主页面（动态/好友位置/游戏日志/房间历史/收藏/搜索）的正文、行数、控制台报错
// 用法: node scripts/probe-stage4.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19030);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
let bridgeErr = '';
bridge.stderr.on('data', (d) => { bridgeErr += d; process.stderr.write(`[bridge] ${d}`); });

const ROUTES = [
  ['动态', '#/feed'],
  ['好友位置', '#/friends-locations'],
  ['游戏日志', '#/game-log'],
  ['房间历史', '#/instance-history'],
  ['收藏', '#/favorites'],
  ['搜索', '#/search'],
];

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch { /* wait */ } await sleep(500); }
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message.slice(0, 180)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text().slice(0, 180)}`); });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 300) break; }
  for (const [label, route] of ROUTES) {
    errors.length = 0;
    await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(8000);
    const info = await page.evaluate(() => {
      const t = document.body.innerText;
      const lines = t.split('\n').map((s) => s.trim()).filter(Boolean);
      const rows = document.querySelectorAll('[role=row],tr,[data-row-id]').length;
      return { len: t.length, lines: lines.length, head: lines.slice(0, 18), rows, empty: /没有|暂无|No data|empty/i.test(t.slice(0, 400)) };
    });
    const hard = errors.filter((e) => !/ResizeObserver|React DevTools/.test(e));
    console.log(`\n=== ${label} ${route} === url=${page.url()}`);
    console.log(`text=${info.len} lines=${info.lines} rows=${info.rows}`);
    console.log(`head: ${info.head.join(' | ').slice(0, 420)}`);
    console.log(`errors(${hard.length}): ${hard.slice(0, 3).join(' ;; ').slice(0, 500)}`);
    await page.screenshot({ path: path.join(root, `s4-${label}.png`) });
  }
} catch (error) {
  console.log(`PROBE ERROR ${error.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
