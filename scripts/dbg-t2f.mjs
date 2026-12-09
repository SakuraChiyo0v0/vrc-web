// 诊断 F：谁调用了 unregisterListener（拿调用栈）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19078);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.addInitScript(() => {
    let _e;
    Object.defineProperty(window, '__TAURI_EVENT_PLUGIN_INTERNALS__', {
      configurable: true,
      get() { return _e; },
      set(v) {
        _e = v;
        window.__unregLog = [];
        v.unregisterListener = (name, id) => {
          if (name === 'authenticatedRuntimePhase') window.__unregLog.push({ t: Date.now(), id, stack: String(new Error().stack).split('\n').slice(1, 8).join(' | ') });
        };
      },
    });
  });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(8000);
  console.log(JSON.stringify(await page.evaluate(() => window.__unregLog), null, 1).slice(0, 3000));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
