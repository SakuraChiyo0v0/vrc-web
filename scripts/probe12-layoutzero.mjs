// 第十二阶段：布局标定 —— 在 about:blank 里插入与历史页同规模的 DOM，量首次全文档布局耗时
// 用法: node scripts/probe12-layoutzero.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto('about:blank');
const res = await page.evaluate(() => {
  const run = (rows) => {
    document.body.innerHTML = '';
    const shell = document.createElement('div');
    shell.style.cssText = 'display:flex;flex-direction:column;height:900px;width:1440px';
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:8px;padding:8px;height:48px';
    for (let i = 0; i < 30; i++) { const b = document.createElement('div'); b.textContent = 'toolbar ' + i; b.style.cssText = 'padding:4px 10px;border-radius:6px;background:#eef'; bar.appendChild(b); }
    shell.appendChild(bar);
    const body = document.createElement('div');
    body.style.cssText = 'display:flex;flex:1;min-height:0;gap:8px;padding:8px';
    const left = document.createElement('div');
    left.style.cssText = 'width:34%;overflow:auto;display:flex;flex-direction:column;gap:4px';
    const right = document.createElement('div');
    right.style.cssText = 'flex:1;overflow:auto;display:flex;flex-direction:column;gap:6px';
    for (let i = 0; i < rows; i++) {
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;align-items:center;gap:8px;min-height:36px;padding:4px 8px;border-radius:6px;background:#f7f7fa';
      const a = document.createElement('span'); a.textContent = `行 ${i}`; a.style.cssText = 'font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      const b = document.createElement('span'); b.textContent = '· 某世界 · 1h20m'; b.style.cssText = 'font-size:12px;color:#666';
      r.append(a, b);
      (i % 2 ? right : left).appendChild(r);
    }
    body.append(left, right); shell.appendChild(body); document.body.appendChild(shell);
    const t = performance.now();
    void document.body.offsetHeight;   // 强制同步布局
    return Math.round((performance.now() - t) * 10) / 10;
  };
  const out = {};
  for (const n of [50, 200, 1000, 1200]) out[n] = [run(n), run(n)];
  out.els = document.getElementsByTagName('*').length;
  return out;
});
console.log(JSON.stringify(res));
await browser.close();
