// 列出前端注册的事件监听器名，并采样已触发的事件
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19074);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 500) break; }
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const names = await page.evaluate(() => window.__listenerNames?.() ?? []);
  console.log('LISTENERS:\n' + names.join('\n'));
  const emits = await page.evaluate(() => window.__emitLog?.map((e) => e.name) ?? []);
  console.log('EMITTED:', [...new Set(emits)].join(', '));
  const miss = await page.evaluate(() => window.__missing?.() ?? []);
  console.log('MISSING(' + miss.length + '):', miss.slice(0, 40).join(', '));
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
