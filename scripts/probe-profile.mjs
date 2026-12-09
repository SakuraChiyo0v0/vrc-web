// 探针：打开好友资料弹窗，记录 /invoke 调用与弹窗内图片解码状态
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19031);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
const logged = [];
let browser;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch { /* wait */ } await sleep(250); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 300)));
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/invoke')) {
      try { const b = JSON.parse(r.postData() || '{}'); logged.push({ cmd: b.cmd, args: JSON.stringify(b.args).slice(0, 300) }); } catch { /* nop */ }
    }
  });
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(14000);
  // 找好友卡片：带头像图的 a/button
  const clicked = await page.evaluate(() => {
    const cands = [...document.querySelectorAll('button,a,[role=button]')]
      .find((el) => /在线|活跃/.test(document.body.innerText) && el.querySelector('img') && (el.innerText || '').trim().length > 1 && (el.innerText || '').trim().length < 40);
    if (!cands) return null;
    const t = cands.innerText.trim().replace(/\s+/g, ' ');
    cands.click();
    return t;
  });
  console.log('CLICKED:', clicked);
  await page.waitForTimeout(9000);
  const dump = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('img')].map((i) => ({ src: (i.currentSrc || i.src || '').slice(-70), w: i.naturalWidth, h: i.naturalHeight }));
    const dlg = document.querySelector('[role=dialog]');
    return {
      dialog: !!dlg,
      dlgText: dlg ? dlg.innerText.slice(0, 900) : '',
      dlgImgs: dlg ? [...dlg.querySelectorAll('img')].map((i) => ({ src: (i.currentSrc || i.src || '').slice(-80), w: i.naturalWidth, h: i.naturalHeight })) : [],
      imgs: imgs.slice(0, 40),
      bodyLen: document.body.innerText.length,
    };
  });
  console.log('DIALOG:', JSON.stringify(dump, null, 1).slice(0, 4000));
  await page.screenshot({ path: path.join(root, 'probe-profile.png') });
  fs.writeFileSync(path.join(root, 'probe-profile-invoke.json'), JSON.stringify(logged, null, 1));
  const seen = [...new Set(logged.map((l) => l.cmd))];
  console.log('INVOKE CMDS:', seen.join(', '));
} catch (e) {
  console.error('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
