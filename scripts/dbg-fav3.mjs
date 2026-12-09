// 收藏页 DOM 结构 dump：看骨架到底是什么元素、卡片有没有世界名/封面
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19161);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
const calls = [];
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/invoke')) {
      let cmd = '', body = null; try { body = JSON.parse(req.postData() || '{}'); cmd = body.cmd; } catch {}
      calls.push({ cmd, keys: body ? Object.keys(body).join(',') : '' });
    }
  });
  page.on('response', async (res) => {
    if (res.request().method() === 'POST' && res.url().endsWith('/invoke')) {
      try { const txt = await res.text(); const j = JSON.parse(txt); const cmd = JSON.parse(res.request().postData()||'{}').cmd;
        if (cmd.includes('favorite') || cmd.includes('world')) console.log('[res]', cmd, res.status(), txt.slice(0, 300));
      } catch {}
    }
  });
  await page.goto(`${base}/#/favorites/worlds`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(15000);
  const dump = await page.evaluate(() => {
    const main = document.querySelector('main');
    const sk = [...main.querySelectorAll('[class*=skeleton],[class*=Skeleton],[data-slot=skeleton]')];
    const skSample = sk.slice(0, 3).map((n) => ({ tag: n.tagName, cls: n.className, html: n.outerHTML.slice(0, 400) }));
    // 找 main 里出现 wrld_ 的元素
    const wrld = [...main.querySelectorAll('*')].filter((n) => /wrld_/.test(n.getAttribute && (n.getAttribute('href') || '') || '') || /wrld_/.test(n.getAttribute && (n.getAttribute('data-world-id') || '')));
    const imgs = [...main.querySelectorAll('img')].slice(0, 8).map((i) => ({ src: i.src.slice(0, 120), w: i.naturalWidth, alt: i.alt }));
    return { skel: sk.length, skSample, wrldCount: wrld.length,
      wrldSample: wrld.slice(0, 5).map((n) => n.outerHTML.slice(0, 300)),
      imgs, mainText: main.innerText.slice(0, 1200) };
  });
  console.log(JSON.stringify(dump, null, 1));
  const counts = {}; for (const c of calls) counts[c.cmd] = (counts[c.cmd] || 0) + 1;
  console.log('invokes', JSON.stringify(counts));
  await page.screenshot({ path: path.join(root, 'dbg-fav3.png'), fullPage: true });
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
