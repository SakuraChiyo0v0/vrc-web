// 打印 emitLog / t2 记录 / listen 日志
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19098);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.addInitScript(() => {
    const patch = () => {
      const TI = window.__TAURI_INTERNALS__;
      if (!TI || TI.__patched) return;
      const orig = TI.invoke;
      TI.invoke = (cmd, args) => {
        if (/plugin:event\|(listen|unlisten)/.test(cmd)) (window.__listenLog ||= []).push({ cmd, ev: args?.event, handler: args?.handler, id: args?.eventId, t: Date.now() });
        return orig(cmd, args);
      };
      TI.__patched = true;
    };
    // 等 shim 定义后再包
    let tries = 0;
    const iv = setInterval(() => { patch(); if (window.__TAURI_INTERNALS__?.__patched || ++tries > 200) clearInterval(iv); }, 5);
  });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(6000);
  const out = await page.evaluate(() => ({
    emits: (window.__emitLog || []).map((e) => `${e.name}:${e.listeners}`),
    t2: (window.__t2 || []).map((r) => `${r.rev}/${r.runId}/${r.phase}`),
    listeners: window.__listenerIds ? window.__listenerIds('authenticatedRuntimePhase') : null,
    listenLog: (window.__listenLog || []).filter((l) => /authenticatedRuntimePhase|realtime|^plugin:event\|listen$/.test(l.ev || '')).slice(-20),
  }));
  console.log('EMITS', out.emits.join(' | '));
  console.log('T2', out.t2.join(' | '));
  console.log('LISTENERS', JSON.stringify(out.listeners));
  console.log('LISTENLOG', JSON.stringify(out.listenLog, null, 0));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
