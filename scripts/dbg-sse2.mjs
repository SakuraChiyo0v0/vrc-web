import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19046);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  const state = () => page.evaluate(() => ({ rs: window.__rtEvents?.readyState, started: !!window.__rtStarted, logs: (window.__emitLog || []).length, phases: (window.__emitLog || []).filter((e) => e.name === 'authenticatedRuntimePhase').length, listeners: (window.__listenerNames?.() || []).length }));
  console.log('state0', JSON.stringify(await state()));
  const r = await fetch(`${base}/debug/presence?userId=usr_fe778bfb-0552-47db-b41a-ad6f2622a76a&location=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:99999`);
  console.log('inject', r.status, await r.text());
  for (let i = 0; i < 6; i++) { await sleep(2500); console.log(`t${i}`, JSON.stringify(await state())); }
  await fetch(`${base}/debug/presence?userId=usr_fe778bfb-0552-47db-b41a-ad6f2622a76a&location=reset`);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
