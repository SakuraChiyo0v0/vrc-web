// 探针 v2：精确点击「活跃中」标签并 dump 分组结构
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
const port = Number(process.argv[2] || 19024);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(250); }
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 900) ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(12000);
  const info = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button,[role=tab]')].filter((b) => /^活跃中\s*\d+$/.test(b.innerText.replace(/\s+/g, ' ').trim()));
    const btn = btns[0];
    if (!btn) return { found: false };
    return { found: true, tag: btn.tagName, html: btn.outerHTML.slice(0, 500) };
  });
  console.log('TAB NODE:', JSON.stringify(info));
  await page.evaluate(() => {
    [...document.querySelectorAll('button,[role=tab]')].find((b) => /^活跃中\s*\d+$/.test(b.innerText.replace(/\s+/g, ' ').trim()))?.click();
  });
  await page.waitForTimeout(6000);
  const state = await page.evaluate(() => [...document.querySelectorAll('button,[role=tab]')].map((b) => `${b.innerText.replace(/\s+/g, ' ').trim()}|sel=${b.getAttribute('aria-selected') ?? b.getAttribute('data-state') ?? ''}`));
  console.log('TABS STATE:', JSON.stringify(state));
  const text = await page.evaluate(() => document.body.innerText);
  console.log('---TEXT---\n' + text.slice(0, 2000));
  await page.screenshot({ path: path.join(root, 'probe-active.png') });
} catch (e) {
  console.error('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
