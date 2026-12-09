// 诊断 C：listener 是否被调用 / 直接调用 listener 会不会进 T2
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19072);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env }, stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(6000);
  const info = await page.evaluate(() => ({
    t2: (window.__t2 || []).length,
    ids: window.__listenerIds ? window.__listenerIds('authenticatedRuntimePhase') : null,
    allNames: window.__listenerNames ? window.__listenerNames().length : null,
    someNames: window.__listenerNames ? window.__listenerNames().slice(0, 8) : null,
  }));
  console.log('info', JSON.stringify(info));
  // 1) 直接以函数形式调 listener（不经过 __emit），记录调用
  const direct = await page.evaluate(() => {
    const ids = window.__listenerIds('authenticatedRuntimePhase') ?? [];
    const out = [];
    const phase = { revision: 500, friendBaselineRevision: 500, runId: 'bridge-1', userId: '', authScopeGeneration: 1, endpoint: 'https://api.vrchat.cloud/api/1', websocket: 'wss://pipeline.vrchat.cloud', phase: 'ready', updatedAt: new Date().toISOString(), friends: { status: 'ready', attempt: 1, detail: 'x', lastError: null }, favorites: { status: 'ready', attempt: 1, detail: '', lastError: null }, realtime: { status: 'ready', attempt: 1, detail: '', lastError: null }, realtimeHealth: { interrupted: false, disconnectedAt: null, retryAt: null }, profile: { status: 'ready', attempt: 1, detail: '', user: null }, friendProfileLoad: { runId: 0, status: 'idle', totalFriends: 0 }, mutualGraph: { runId: 0, revision: 0, status: 'idle' }, transport: { websocketConnected: true, websocketDomain: 'wss://pipeline.vrchat.cloud' } };
    for (const { id } of ids) {
      const before = (window.__t2 || []).length;
      try { window['_' + id]({ event: 'authenticatedRuntimePhase', id, payload: phase }); out.push({ id, ok: true, before, after: (window.__t2 || []).length }); }
      catch (e) { out.push({ id, ok: false, err: String(e).slice(0, 200), before, after: (window.__t2 || []).length }); }
    }
    return out;
  });
  console.log('direct', JSON.stringify(direct));
  console.log('t2 now', await page.evaluate(() => (window.__t2 || []).length));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
