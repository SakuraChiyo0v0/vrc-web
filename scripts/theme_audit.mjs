// 第十一阶段：主题逐项审计（状态色 / 圆角 / 描边 / 字号 + 浅色默认）
// 用法: node scripts/theme_audit.mjs [port]
// 输出 JSON 行，最后 THEME_AUDIT OK / FAIL
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19122);
const base = `http://127.0.0.1:${port}`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);

const EXPECT = {
  status: {
    '--status-online': '#2ed319',
    '--status-active': '#f4e05e',
    '--status-busy': '#c80928',
    '--status-askme': '#e97c03',
    '--status-joinme': '#00b8ff',
    '--status-offline': '#737f8d',
  },
  radiusPx: 10,          // --radius: .625rem
  bodyFont1440: 14,      // VRCX-0 正文档位 14px（1440 视口不缩放）
  bodyFont390: 14,
};

const probe = () => {
  const html = document.documentElement;
  const cs = getComputedStyle(html);
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:-9999px;border-radius:var(--radius);border:1px solid var(--stroke-default)';
  document.body.appendChild(d);
  const ds = getComputedStyle(d);
  const out = {
    dark: html.classList.contains('dark'),
    dataTheme: html.getAttribute('data-theme'),
    bgToken: cs.getPropertyValue('--background').trim(),
    fgToken: cs.getPropertyValue('--foreground').trim(),
    radius: ds.borderTopLeftRadius,
    strokeDefault: ds.borderTopColor,
    strokeSubtle: cs.getPropertyValue('--stroke-subtle').trim(),
    strokeStrong: cs.getPropertyValue('--stroke-strong').trim(),
    htmlFont: cs.fontSize,
    bodyFont: getComputedStyle(document.body).fontSize,
    fontHist: {},
    status: {},
  };
  for (const k of ['--status-online', '--status-active', '--status-busy', '--status-askme', '--status-joinme', '--status-offline']) {
    const e = document.createElement('div');
    e.style.color = `var(${k})`;
    document.body.appendChild(e);
    out.status[k] = getComputedStyle(e).color;
    e.remove();
  }
  d.remove();
  // rgb(r,g,b) → #hex
  const hex = (v) => {
    const m = String(v).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? '#' + [1, 2, 3].map((i) => Number(m[i]).toString(16).padStart(2, '0')).join('') : v;
  };
  for (const k of Object.keys(out.status)) out.status[k] = hex(out.status[k]);
  // 正文字号分布：只统计“有直接文本且可见”的元素，看档位是否收敛在原版 14/12/11
  const hist = {};
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('#vrcx-mnav,#vrcx-mnav-btn,#vrcx-mnav-veil')) continue; // 移植层自绘控件不计入原版字号
    const t = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!t || !el.getClientRects().length) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (!fs) continue;
    hist[fs] = (hist[fs] || 0) + 1;
  }
  out.fontHist = Object.fromEntries(Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 8));
  return out;
};

const sizes = {};
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
let bridgeErr = '';
bridge.stderr.on('data', (d) => { bridgeErr += d; });

let browser;
try {
  let up = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/`)).ok) { up = true; break; } } catch { /* wait */ } await sleep(500); }
  if (!up) throw new Error(`bridge 未就绪 ${base}\n${bridgeErr}`);
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const open = async (ctx) => {
    const page = await ctx.newPage();
    await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
    if (await page.locator('#react-login-username').count()) {
      await page.fill('#react-login-username', 'SakuraChiyoQAQ');
      await page.fill('#react-login-password', 'placeholder-password');
      await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
    }
    for (let i = 0; i < 45; i++) {
      await sleep(1000);
      const st = await page.evaluate(() => ({
        len: document.body.innerText.length,
        spin: !!document.querySelector('main .animate-spin, main [class*=spinner]'),
      }));
      if (st.len > 800 && !st.spin) return page;
    }
    throw new Error('登录后正文仍 < 800 字或主区仍在加载');
  };

  // 1) 默认主题：无任何存储 + 系统偏好深色，仍应渲染浅色
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, colorScheme: 'dark' });
    const page = await open(ctx);
    const r = await page.evaluate(probe);
    console.log('DEFAULT', JSON.stringify(r));
    if (r.dark) fail('默认主题跟随系统渲染成了深色（要求浅色默认）');
    else ok('默认浅色（系统 prefers dark 下仍未进 .dark）');
    if (!/oklch\(100%/.test(r.bgToken) && !/oklch\(1\s/.test(r.bgToken)) fail(`默认背景不是浅色 token: ${r.bgToken}`);
    await ctx.close();
  }

  // 2) 三档视口 × 浅/深
  for (const mode of ['light', 'dark']) {
    for (const [w, h] of [[390, 844], [1440, 950], [3840, 2160]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      await ctx.addInitScript((m) => { try { localStorage.setItem('vrcx-config:config:vrcx_thememode', m); } catch { /* ignore */ } }, mode);
      const page = await open(ctx);
      const r = await page.evaluate(probe);
      const tag = `${mode}@${w}`;
      await page.screenshot({ path: path.join(root, `theme-${mode}-${w}.png`) });
      console.log(`VIEW ${tag} ${JSON.stringify({ dark: r.dark, dataTheme: r.dataTheme, bg: r.bgToken, radius: r.radius, body: r.bodyFont, html: r.htmlFont, stroke: r.strokeDefault })}`);
      if (r.dark !== (mode === 'dark')) fail(`${tag} html.dark=${r.dark}`);
      for (const [k, v] of Object.entries(EXPECT.status)) if (r.status[k] !== v) fail(`${tag} ${k}=${r.status[k]} 期望 ${v}`);
      if (w < 2560 && parseFloat(r.radius) !== EXPECT.radiusPx) fail(`${tag} 圆角 ${r.radius} 期望 ${EXPECT.radiusPx}px`);
      // 字号：390/1440 必须保持原版 16px 基准且档位一致；3840 允许按根字号等比放大
      sizes[mode] ??= {};
      sizes[mode][w] = r.fontHist;
      const ladder = Object.keys(r.fontHist).map(Number).sort((a, b) => b - a);
      if (w < 2560 && parseFloat(r.htmlFont) !== 16) fail(`${tag} 根字号 ${r.htmlFont}（原版 16px）`);
      if (w === 3840) {
        const scale = parseFloat(r.htmlFont) / 16;
        const baseEntry = Object.entries(sizes[mode][1440] || {}).sort((a, b) => b[1] - a[1])[0];
        const baseV = Number(baseEntry?.[0] || 14);
        if (!ladder.some((x) => Math.abs(x - baseV * scale) <= 0.3)) fail(`${tag} 主字号 ${baseV}px 未按 ${scale} 放大（实测 ${ladder.join('/')}）`);
        if (Math.max(...ladder) > parseFloat(r.htmlFont) + 0.3) fail(`${tag} 出现大于根字号的文本 ${ladder.join('/')}`);
      } else if (sizes[mode][1440] && w === 390) {
        const base = Object.keys(sizes[mode][1440]).map(Number).sort((a, b) => a - b).join(',');
        const cur = ladder.slice().sort((a, b) => a - b).join(',');
        if (base !== cur) fail(`390 字号档位与 1440 不一致 ${cur} vs ${base}`);
      }
      // 描边随主题变化：浅色用深墨 8%，深色用亮白 12%
      const isDarkStroke = /0\.985/.test(r.strokeDefault);
      const isLightStroke = /0\.145/.test(r.strokeDefault);
      if (mode === 'dark' ? !isDarkStroke : !isLightStroke) fail(`${tag} 描边 token 与主题不符: ${r.strokeDefault}`);
      // 3840 允许整体字号放大，但必须 ≥1440 档（4K 可读性）
      if (w === 3840 && parseFloat(r.htmlFont) < 16) fail(`${tag} 4K 根字号 ${r.htmlFont} 未放大`);
      if (w === 3840) {
        const scale = parseFloat(r.htmlFont) / 16;
        if (Math.abs(parseFloat(r.radius) - 10 * scale) > 0.3) fail(`${tag} 圆角未随根字号等比: ${r.radius}`);
      }
      await ctx.close();
    }
  }
} catch (e) {
  fail(`异常：${e.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill();
}
console.log(fails.length ? `THEME_AUDIT FAIL ${fails.length}` : 'THEME_AUDIT OK');
process.exit(fails.length ? 1 : 0);
