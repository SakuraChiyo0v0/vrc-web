// 抓 unlisten 调用栈 + console.warn
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19099);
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
    window.__warnLog = [];
    const ow = console.warn.bind(console);
    console.warn = (...a) => { window.__warnLog.push(a.map(String).join(' ').slice(0, 300)); ow(...a); };
    const patch = () => {
      const TI = window.__TAURI_INTERNALS__;
      if (!TI || TI.__patched) return;
      const orig = TI.invoke;
      TI.invoke = (cmd, args) => {
        if (cmd === 'plugin:event|unlisten' && args?.event === 'authenticatedRuntimePhase') {
          (window.__unStack ||= []).push(String(new Error().stack).split('\n').slice(1, 12).join(' | '));
        }
        return orig(cmd, args);
      };
      TI.__patched = true;
    };
    let tries = 0;
    const iv = setInterval(() => { patch(); if (window.__TAURI_INTERNALS__?.__patched || ++tries > 400) clearInterval(iv); }, 5);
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
  const out = await page.evaluate(() => ({ stack: (window.__unStack || []).slice(-1)[0], warns: window.__warnLog.slice(-12) }));
  console.log('STACK', out.stack);
  for (const w of out.warns) console.log('WARN', w);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
