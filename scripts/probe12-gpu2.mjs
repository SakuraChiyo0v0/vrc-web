// 第十二阶段：闸门仪器校准 —— 谁能跑满 60fps（多浏览器/多光栅开关 A/B）
// 用法: node scripts/probe12-gpu2.mjs [out.json]
// 参照页选 #/feed（轻页面）：如果连它都到不了 60fps，说明是仪器上限，不能拿来判应用。
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19445);
const base = (process.env.BASE || `http://127.0.0.1:${port}/vrcx`).replace(/\/+$/, '');
const SHELL = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const FULL = '/opt/data/cache/pw-browsers/chromium-1248/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const C = ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'];
const SW = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'];
const NOVSYNC = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];

const VARIANTS = (process.env.VARIANTS || 'shell,shell+sw,shell+sw+novsync,full,full+sw,full+sw+novsync').split(',');
const ARGS = {
  shell: { exe: SHELL, args: C },
  'shell+sw': { exe: SHELL, args: [...C, ...SW] },
  'shell+sw+novsync': { exe: SHELL, args: [...C, ...SW, ...NOVSYNC] },
  full: { exe: FULL, args: C },
  'full+sw': { exe: FULL, args: [...C, ...SW] },
  'full+sw+novsync': { exe: FULL, args: [...C, ...SW, ...NOVSYNC] },
};
const ROUTES = (process.env.ROUTES || '#/feed').split(',');

const bridge = process.env.BASE ? null : spawn('node', [path.join(root, 'bridge.mjs'), String(port)], {
  env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'],
});
const out = { base, routes: ROUTES, variants: {} };

const scrollJs = (ms) => `(async (ms) => {
  let sc = null;
  for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
  if (sc) sc.scrollTop = 0;
  const frames = []; const t0 = performance.now(); let y = sc ? sc.scrollTop : 0;
  await new Promise((d) => { const step = (now) => { frames.push(now); y += sc && sc.scrollHeight - sc.clientHeight < 6000 ? 20 : 40; if (sc) sc.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
  const del = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
  const p = (q) => Math.round(del[Math.floor(del.length * q)] || 0);
  return { fps: Math.round(frames.length / (performance.now() - t0) * 1000), frames: frames.length, p50: p(.5), p95: p(.95), max: Math.round(del[del.length - 1] || 0), scroller: !!sc, scrollRoom: sc ? sc.scrollHeight - sc.clientHeight : 0 };
})(${ms})`;

try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { /* wait */ } await sleep(400); }
  for (const name of VARIANTS) {
    const cfg = ARGS[name];
    const rec = { exe: path.basename(cfg.exe), args: cfg.args, routes: {} };
    let browser;
    try {
      browser = await pw.chromium.launch({ executablePath: cfg.exe, args: cfg.args, timeout: 60000 });
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      rec.gpu = await page.evaluate(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl');
        const d = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return { renderer: d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : null };
      });
      await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
      await sleep(2500);
      if (await page.locator('#react-login-username').count()) {
        await page.fill('#react-login-username', 'SakuraChiyoQAQ');
        await page.fill('#react-login-password', 'placeholder-password');
        await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
      }
      for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
      await sleep(1500);
      for (const route of ROUTES) {
        await page.goto(base + '/' + decodeURIComponent(route), { waitUntil: 'domcontentloaded' });
        await sleep(5000);
        await page.evaluate(scrollJs(800));  // 预热
        rec.routes[route] = { a: await page.evaluate(scrollJs(2000)), b: await page.evaluate(scrollJs(2000)) };
      }
    } catch (e) {
      rec.error = String(e).slice(0, 300);
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
    out.variants[name] = rec;
    console.log(name, JSON.stringify({ gpu: rec.gpu?.renderer, routes: rec.routes, error: rec.error }));
  }
  const dest = process.argv[2] || path.join(root, 'perf12-gpu2.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('saved', dest);
} finally {
  if (bridge) bridge.kill();
}
