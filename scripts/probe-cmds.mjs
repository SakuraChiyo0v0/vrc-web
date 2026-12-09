// 探针：抓好友位置页调用的 /invoke 命令与参数
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => {
  try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); }
})();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19026);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(250); }
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const calls = [];
  page.on('request', (req) => {
    if (!req.url().endsWith('/invoke')) return;
    try {
      const body = JSON.parse(req.postData() || '{}');
      calls.push({ cmd: body.cmd, args: JSON.stringify(body.args ?? {}).slice(0, 200) });
    } catch { calls.push({ cmd: '?', args: '' }); }
  });
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(15000);
  await page.evaluate(() => {
    [...document.querySelectorAll('button,[role=tab]')].find((b) => /^活跃中\s*\d+$/.test(b.innerText.replace(/\s+/g, ' ').trim()))?.click();
  });
  await page.waitForTimeout(4000);
  const seen = new Map();
  for (const c of calls) seen.set(c.cmd, (seen.get(c.cmd) || 0) + 1);
  console.log('COMMANDS:');
  for (const [cmd, n] of seen) console.log(`${n}x ${cmd}`);
  console.log('\nSAMPLE ARGS:');
  for (const c of calls.slice(0, 60)) console.log(`${c.cmd} ${c.args}`);
} catch (e) {
  console.error('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
