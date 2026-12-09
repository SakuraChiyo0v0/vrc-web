// 实时上下线探针：登录 → 记录在线数 → /debug/presence 注入一条上线 → 不刷新页面看 DOM 是否更新
// 用法: VRCX_DEBUG_EVENTS=1 node scripts/probe-rt.mjs [port] [userId] [wrld]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = '/opt/data/apps/vrcx-web';
const port = Number(process.argv[2] || 19060);
const userId = process.argv[3] || 'usr_3b0a3869-20fa-4f31-b852-6c43db90de3a';
const wrld = process.argv[4] || 'wrld_75af1a4d-9ade-419c-b33b-4f91d826c921';
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, VRCX_DEBUG_EVENTS: '1' } });
bridge.stderr.on('data', () => {});
const browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 300) break; }
await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const snapshot = () => page.evaluate(() => {
  const t = document.body.innerText;
  const m = t.match(/在线\s*\n?(\d+)/) || t.match(/在线[^\d]{0,4}(\d+)/);
  return { online: m ? Number(m[1]) : null, text: t };
});
const before = await snapshot();
const mark = await page.evaluate(() => { window.__navCount = performance.getEntriesByType('navigation').length; return window.__navCount; });
console.log(`BEFORE online=${before.online}`);
const r = await fetch(`${base}/debug/presence?userId=${userId}&location=${encodeURIComponent(wrld + ':12345~region(us)')}`);
console.log(`INJECT ${r.status} ${await r.text()}`);
let after = before, waited = 0;
for (let i = 0; i < 20; i++) {
  await page.waitForTimeout(1000); waited++;
  after = await snapshot();
  if (after.online !== before.online) break;
}
const nav = await page.evaluate(() => performance.getEntriesByType('navigation').length);
console.log(`AFTER online=${after.online} waited=${waited}s navEntries=${nav} (before ${mark})`);
console.log(`ONLINE ROW visible=${/仙贝010|四针之上|Ant1Axxi0n|天天咕咕身体棒|雪云_Karo/.test(after.text)}`);
console.log(`emits=${JSON.stringify(await page.evaluate(() => (window.__emitLog ?? []).filter((e) => /RuntimePhase/.test(e.name)).slice(-4)))}`);
console.log(`errs=${errs.filter((e) => !/ResizeObserver|DevTools/.test(e)).join(' | ') || 'none'}`);
await fetch(`${base}/debug/presence?userId=${userId}&location=reset`).catch(() => {});
const ok = after.online !== before.online && nav === mark;
console.log(ok ? 'RESULT PASS' : 'RESULT FAIL');
await browser.close(); bridge.kill();
process.exit(ok ? 0 : 1);
