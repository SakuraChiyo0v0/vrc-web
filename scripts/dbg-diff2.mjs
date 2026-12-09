import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19048);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
const uid = 'usr_fe778bfb-0552-47db-b41a-ad6f2622a76a';
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(4000);
  console.log('names', JSON.stringify((await page.evaluate(() => window.__listenerNames?.() || [])).filter((n) => /runtime|friend|realtime/i.test(n))));
  await fetch(`${base}/debug/presence?userId=${uid}&location=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:99999`);
  for (let i = 0; i < 5; i++) {
    await sleep(2500);
    const info = await page.evaluate(() => {
      const l = (window.__emitLog || []).filter((e) => e.name === 'authenticatedRuntimePhase');
      const last = l[l.length - 1];
      return { n: l.length, last, errors: (window.__emitErrors || []).slice(-3), text: document.body.innerText.match(/在线\s*\n?\s*\d+|离线\s*\n?\s*\d+|活跃中\s*\n?\s*\d+/g) };
    });
    console.log(`t${i}`, JSON.stringify(info));
  }
  await fetch(`${base}/debug/presence?userId=${uid}&location=reset`);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
