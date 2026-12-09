// 探针：好友位置页 → 世界视图，验证按世界分组
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19033);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(250); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(12000);
  const btns = await page.evaluate(() => [...document.querySelectorAll('button,[role=radio],[role=tab]')].map((b) => ({ t: b.innerText.replace(/\s+/g, ' ').trim().slice(0, 40), label: b.getAttribute('aria-label') || '', title: b.getAttribute('title') || '', v: b.getAttribute('data-value') || '' })).filter((b) => b.t || b.label || b.title));
  console.log('BUTTONS', JSON.stringify(btns.slice(0, 60)));
  const clicked = await page.evaluate(() => {
    const b = document.querySelector('button[aria-label="世界视图"],[role=radio][aria-label="世界视图"]');
    if (!b) return null; b.click(); return (b.outerHTML || '').slice(0, 300);
  });
  console.log('CLICKED', clicked);
  await page.waitForTimeout(6000);
  const text = await page.evaluate(() => document.body.innerText);
  console.log('---TEXT---\n' + text.slice(0, 2500));
  await page.screenshot({ path: path.join(root, 'probe-worlds.png') });
} catch (e) { console.error('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
