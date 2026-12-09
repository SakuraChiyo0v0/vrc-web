// 第五阶段闸门：配置持久化（localStorage）+ 浅/深色主题渲染 + 窄屏截图
// 用法: CHECK5_BASE=http://192.168.31.254:8793/vrcx node scripts/check5.mjs
// 断言：预置 vrcx-config:config:thememode 后刷新仍保持；html.dark 与背景亮度随主题变化。
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const base = (process.env.CHECK5_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);

const themeState = (page) => page.evaluate(() => {
  const html = document.documentElement;
  const cs = getComputedStyle(html);
  const bg = getComputedStyle(document.body).backgroundColor;
  const varBg = cs.getPropertyValue('--background').trim();
  // 主题色用 oklch：直接取亮度分量 L（0..1 → 0..100）；rgb(a) 退回相对亮度
  const ok = (bg.match(/oklch\(\s*([\d.]+)/) || varBg.match(/oklch\(\s*([\d.]+)/) || [])[1];
  let lum;
  if (ok != null) lum = Number(ok) * 100;
  else {
    const [r, g, b] = (bg.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return { dark: html.classList.contains('dark'), dataTheme: html.getAttribute('data-theme'), bg, lum, varBg };
});

let browser;
try {
  let up = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/`)).ok) { up = true; break; } } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }
  if (!up) throw new Error(`未就绪：${base}`);

  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const login = async (page) => {
    await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3500);
    if (await page.locator('#react-login-username').count()) {
      await page.fill('#react-login-username', 'SakuraChiyoQAQ');
      await page.fill('#react-login-password', 'placeholder-password');
      await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
    }
    for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 800) return; }
    throw new Error('登录后正文始终 < 800 字');
  };

  const waitReady = async (page, ms = 30000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const st = await page.evaluate(() => ({ len: document.body.innerText.length, spin: !!document.querySelector('.animate-spin, [class*=spinner]') }));
      if (st.len > 800 && !st.spin) return;
      await page.waitForTimeout(1000);
    }
  };

  const seen = {};
  for (const mode of ['dark', 'light']) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
    // 预置主题：模拟用户上次选择（键名与 shim 的 cfgSet 一致）
    await ctx.addInitScript((m) => { try { localStorage.setItem('vrcx-config:config:vrcx_thememode', m); } catch { /* ignore */ } }, mode);
    const page = await ctx.newPage();
    await login(page);
    await page.waitForTimeout(2500);
    // 同一 context 新开页面 = 刷新等价（localStorage/cookie 都保留），验证设置真的落了盘而不是内存态
    const page2 = await ctx.newPage();
    await page2.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
    await page2.waitForTimeout(4000);
    if (await page2.locator('#react-login-username').count()) {
      await page2.fill('#react-login-username', 'SakuraChiyoQAQ');
      await page2.fill('#react-login-password', 'placeholder-password');
      await page2.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
    }
    await waitReady(page2);
    await page2.waitForTimeout(2000);
    const st = await themeState(page2);
    seen[mode] = st;
    const expectDark = mode === 'dark';
    if (st.dark !== expectDark) fail(`${mode} 主题：html.dark=${st.dark}（期望 ${expectDark}）bg=${st.bg}`);
    else ok(`${mode} 主题生效 html.dark=${st.dark} bg=${st.bg}`);
    await page2.screenshot({ path: path.join(root, `check5-${mode}-1400.png`) });
    await page2.setViewportSize({ width: 390, height: 844 });
    await page2.waitForTimeout(1500);
    const sw = await page2.evaluate(() => document.documentElement.scrollWidth);
    if (sw > 392) fail(`390px ${mode} 横向溢出 scrollWidth=${sw}`);
    else ok(`390px ${mode} 无横向溢出 (scrollWidth=${sw})`);
    await page2.screenshot({ path: path.join(root, `check5-${mode}-390.png`) });
    await ctx.close();
  }

  if (seen.dark && seen.light) {
    const delta = Math.abs(seen.dark.lum - seen.light.lum);
    if (delta < 40) fail(`浅深色背景亮度差过小 ${seen.dark.lum.toFixed(1)} vs ${seen.light.lum.toFixed(1)}`);
    else ok(`浅深色背景亮度差 ${delta.toFixed(1)}（dark ${seen.dark.lum.toFixed(1)} / light ${seen.light.lum.toFixed(1)}）`);
  }
} catch (e) {
  fail(`异常 ${e.message}`);
} finally {
  await browser?.close().catch(() => {});
  console.log(fails.length ? `\nCHECK5 FAIL (${fails.length})\n - ${fails.join('\n - ')}` : '\nCHECK5 OK 全绿');
  process.exit(fails.length ? 1 : 0);
}
