// 布局探针：390px 下 dump 三列结构（谁占宽、能否收合、按钮在哪）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19262);
const base = `http://127.0.0.1:${port}`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch { /* wait */ } await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }

  const dump = await page.evaluate(() => {
    const info = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className || '').replace(/\s+/g, '.').slice(0, 90)} ${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.x)},${Math.round(r.y)} pos=${cs.position} ov=${cs.overflowX}/${cs.overflowY}`;
    };
    const walk = (el, depth) => {
      if (!el || depth > 3) return [];
      const out = [];
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return [];
      out.push('  '.repeat(depth) + info(el));
      for (const c of el.children) {
        const cr = c.getBoundingClientRect();
        if (cr.width < 40 && cr.height < 40) continue;
        out.push(...walk(c, depth + 1));
      }
      return out;
    };
    const rootEl = document.getElementById('root');
    const lines = walk(rootEl, 0);
    // 顶栏按钮
    const btns = [...document.querySelectorAll('button,[role=button]')].slice(0, 40).map((b) => {
      const r = b.getBoundingClientRect();
      return { label: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40), title: b.getAttribute('title') || '', w: Math.round(r.width), x: Math.round(r.x) };
    });
    const mainEl = document.querySelector('main');
    const cs = mainEl ? getComputedStyle(mainEl) : null;
    return { lines, btns, main: mainEl ? { w: Math.round(mainEl.getBoundingClientRect().width), fs: cs.fontSize, mxw: cs.maxWidth } : null, sw: document.documentElement.scrollWidth };
  });
  console.log(dump.lines.join('\n'));
  console.log('--- buttons');
  for (const b of dump.btns) if (b.w) console.log(`${b.x}px w=${b.w} aria="${b.label}" title="${b.title}"`);
  console.log('--- main', JSON.stringify(dump.main), 'scrollWidth', dump.sw);
  await page.screenshot({ path: path.join(root, 'probe-layout-390.png') });
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
