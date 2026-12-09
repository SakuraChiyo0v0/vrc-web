import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19030);
const base = `http://127.0.0.1:${port}`;
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { const r = await fetch(`${base}/`); if (r.ok) break; } catch {} await sleep(250); }
const browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const cmds = [];
page.on('request', (req) => {
  if (req.url().endsWith('/invoke')) { try { const b = JSON.parse(req.postData() || '{}'); cmds.push(b.cmd); } catch {} }
});
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
await page.fill('#react-login-username', 'SakuraChiyoQAQ');
await page.fill('#react-login-password', 'placeholder-password');
await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
await page.waitForTimeout(15000);
const body = await page.evaluate(() => document.body.innerText);
console.log('BODY_SNIP', body.match(/(在线|活跃中|离线|好友)[\s\S]{0,30}/g)?.slice(0, 6));
const freq = {};
for (const c of cmds) freq[c] = (freq[c] || 0) + 1;
console.log('CMDS', Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v}x ${k}`).join('\n'));
await browser.close();
bridge.kill('SIGTERM');
