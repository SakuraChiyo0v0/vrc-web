// 探针：抓取指定页面期间 /invoke 的 cmd 与响应形状，找出返回 null 的命令
// 用法: node scripts/probe-invoke.mjs [port] [route]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19031);
const route = process.argv[3] || '#/game-log';
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch { /* wait */ } await sleep(500); }
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 300) break; }

  const calls = new Map();
  page.on('request', (r) => {
    if (!r.url().endsWith('/invoke') || r.method() !== 'POST') return;
    try { const b = JSON.parse(r.postData() || '{}'); r.__cmd = b.cmd; r.__args = JSON.stringify(b.args || {}).slice(0, 120); } catch { /* ignore */ }
  });
  page.on('response', async (r) => {
    const cmd = r.request().__cmd;
    if (!cmd) return;
    let shape = '';
    try {
      const j = await r.json();
      const v = j.result;
      shape = j.unhandled ? 'UNHANDLED' : v === null ? 'null' : Array.isArray(v) ? `array(${v.length})` : typeof v === 'object' ? `obj{${Object.keys(v).slice(0, 6).join(',')}}` : `${typeof v}`;
    } catch { shape = 'nojson'; }
    const key = `${cmd} ${r.request().__args}`;
    const prev = calls.get(key);
    if (prev) prev.n++;
    else calls.set(key, { n: 1, shape });
  });
  await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(9000);
  const body = await page.evaluate(() => document.body.innerText.slice(0, 500));
  console.log(`--- ${route} body: ${body.replace(/\n/g, ' | ').slice(0, 400)}`);
  for (const [key, v] of calls) console.log(`${v.n}x ${v.shape} :: ${key}`);
} catch (error) {
  console.log(`PROBE ERROR ${error.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
