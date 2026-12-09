// 诊断 E：记录 plugin:event|listen / unlisten 的完整时序
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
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
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.addInitScript(() => {
    let _i;
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      get() { return _i; },
      set(v) {
        _i = v;
        const log = (window.__invokeLog = []);
        const orig = v.invoke;
        v.invoke = (cmd, args) => {
          if (/plugin:event\|\w+/.test(cmd) || cmd === 'plugin:event|emit') log.push({ t: Date.now(), cmd, event: args?.event, handler: args?.handler, eventId: args?.eventId });
          return orig(cmd, args);
        };
        const ot = v.transformCallback;
        v.transformCallback = (cb, once) => { const id = ot(cb, once); log.push({ t: Date.now(), cmd: 'transformCallback', id, once }); return id; };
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
  const l = await page.evaluate(() => (window.__invokeLog || []).filter((x) => x.cmd.includes('listen')));
  console.log('LISTENLOG', JSON.stringify(l.filter(x=>x.t>Math.min(...l.map(y=>y.t))+10000)));
  const rp = await page.evaluate(() => (window.__invokeLog || []).filter((x) => x.event === 'authenticatedRuntimePhase'));
  console.log('RTPHASE', JSON.stringify(rp));
  console.log('t2', await page.evaluate(() => (window.__t2 || []).length));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
