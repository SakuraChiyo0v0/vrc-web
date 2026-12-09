// 冷启动首屏：bridge 进程刚起、预热还在飞的时候打开页面
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import net from 'node:net';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 19141;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', ['bridge.mjs', String(PORT)], {
  cwd: process.cwd(), env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
bridge.stdout.on('data', (d) => process.stdout.write('[bridge] ' + d));
bridge.stderr.on('data', (d) => process.stderr.write('[bridge!] ' + d));

const waitPort = async () => {
  for (let i = 0; i < 100; i++) {
    const ok = await new Promise((res) => {
      const s = net.connect(PORT, '127.0.0.1');
      s.on('connect', () => { s.destroy(); res(true); });
      s.on('error', () => res(false));
    });
    if (ok) return;
    await sleep(50);
  }
  throw new Error('bridge 没起来');
};
await waitPort();
const t0 = Date.now();
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.addInitScript(() => {
  window.__t = [];
  const tick = () => {
    const n = document.body ? document.body.innerText.length : 0;
    window.__t.push([Date.now(), n]);
    if (window.__t.length < 300) setTimeout(tick, 50);
  };
  setTimeout(tick, 0);
});
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
const tDom = Date.now() - t0;
await page.waitForFunction(() => document.body.innerText.length > 400, null, { timeout: 30000 }).catch(() => {});
const tContent = Date.now() - t0;
// 好友名单真正出现：第一条好友行的名字
const tRoster = await page.waitForFunction(() => {
  const rows = document.querySelectorAll('[data-testid*="friend"],[data-friend-id]');
  return rows.length > 3 ? Date.now() : false;
}, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => -1);
const elapsed = Date.now() - t0;
const text = await page.evaluate(() => document.body.innerText.slice(0, 300).replace(/\n+/g, ' | '));
console.log('COLD first screen: dom=%dms content=%dms rosterAt=%dms (script total %dms)', tDom, tContent, tRoster === -1 ? -1 : tRoster - t0, elapsed);
console.log('body head:', text);
await page.screenshot({ path: 'probe-8-cold.png' });
await browser.close();
bridge.kill('SIGTERM');
