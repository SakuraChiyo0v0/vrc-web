// 诊断实时链路：登录后看 __rtEvents 状态、__emitLog、listeners、window.__emit 是否还是 shim 的
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = '/opt/data/apps/vrcx-web';
const port = Number(process.argv[2] || 19097);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
const net = [];
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('request', (r) => { if (/events|runtime-phase|invoke/.test(r.url())) net.push(`REQ ${r.url()}`); });
  page.on('response', (r) => { if (/events|runtime-phase/.test(r.url())) net.push(`RES ${r.status()} ${r.url()}`); });
  page.on('console', (m) => net.push(`CONSOLE ${m.type()} ${m.text().slice(0, 120)}`));
  page.on('pageerror', (e) => net.push(`PAGEERROR ${e.message.slice(0, 200)}`));
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const hasLogin = await page.locator('#react-login-username').count();
  console.log('login form:', hasLogin);
  if (hasLogin) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 800) break; }
  await page.waitForTimeout(4000);
  const diag = await page.evaluate(() => ({
    hasEmit: typeof window.__emit, emitLen: (window.__emitLog || []).length,
    names: [...new Set((window.__emitLog || []).map((e) => e.name))],
    last: (window.__emitLog || []).slice(-5),
    es: window.__rtEvents ? { readyState: window.__rtEvents.readyState, url: window.__rtEvents.url } : null,
    listeners: window.__listenerNames ? window.__listenerNames() : null,
  }));
  console.log(JSON.stringify(diag, null, 1));
  console.log('NET:', net.slice(0, 40).join('\n'));
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
