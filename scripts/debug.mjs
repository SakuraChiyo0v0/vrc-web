// 调试：记录登录后所有 invoke 命令、未处理命令、控制台报错堆栈
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = require('/opt/data/cache/hermes-daily-template/package.json') && createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19041);
const base = `http://127.0.0.1:${port}`;
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(250); }
const browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const calls = [];
page.on('request', (r) => {
  if (r.url().endsWith('/invoke') && r.method() === 'POST') {
    try { const b = JSON.parse(r.postData() || '{}'); calls.push({ cmd: b.cmd, args: b.args }); } catch {}
  }
});
page.on('response', async (r) => {
  if (r.url().endsWith('/invoke') && r.request().method() === 'POST') {
    try { const b = JSON.parse(r.request().postData() || '{}'); const j = await r.json(); if (!j.ok) calls.push({ UNHANDLED: b.cmd, err: j.error }); } catch {}
  }
});
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 6).join('\n')));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 300)); });
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
await page.fill('#react-login-username', 'SakuraChiyoQAQ');
await page.fill('#react-login-password', 'placeholder-password');
await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
await page.waitForTimeout(12000);
const overlay = await page.locator('.vrcx-0-app-overlay').count();
const missing = await page.evaluate(() => window.__missing?.() ?? []);
console.log('OVERLAY', overlay);
console.log('MISSING', JSON.stringify(missing));
console.log('CALLS');
const seen = new Set();
for (const c of calls) { const k = JSON.stringify(c); if (seen.has(k)) continue; seen.add(k); console.log(k.slice(0, 300)); }
console.log('ERRORS');
for (const e of errors) console.log('---\n' + e);
await browser.close();
bridge.kill('SIGTERM');
