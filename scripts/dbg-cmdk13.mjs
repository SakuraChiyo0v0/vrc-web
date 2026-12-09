// 调试：⌘K 面板内部结构 + 输入焦点 + quick_search_query 参数
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = process.env.BASE || 'http://127.0.0.1:19152';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const reqs = [];
page.on('request', (r) => {
  if (!r.url().includes('/invoke')) return;
  try { const b = JSON.parse(r.postData() || '{}'); if (String(b.cmd).includes('search')) reqs.push({ cmd: b.cmd, args: JSON.stringify(b.args).slice(0, 200) }); } catch {}
});
await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  for (let i = 0; i < 60 && (await page.locator('#react-login-username').count()); i++) await sleep(500);
  await sleep(4000);
}
// 打开面板：等导航渲染完再按 Ctrl+K；headless 冷启动时快捷键监听可能还没挂，最多重试 6 次
const isOpen = () => page.evaluate(() => !!document.querySelector('[data-slot="dialog-portal"] [role="dialog"]'));
await page.waitForTimeout(1500);
for (let i = 0; i < 6; i++) {
  await page.mouse.click(700, 500);
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(700);
  if (await isOpen()) { console.log('opened at attempt', i, 'after nav ready'); break; }
}
const info = await page.evaluate(() => {
  const dlg = document.querySelector('[data-slot="dialog-portal"] [role="dialog"]');
  if (!dlg) return { open: false };
  const inp = [...dlg.querySelectorAll('input')].map((i) => ({
    ph: i.placeholder, attrs: [...i.attributes].map((a) => a.name).join(','), focused: document.activeElement === i,
  }));
  return {
    open: true, inp,
    cmdk: [...dlg.querySelectorAll('[cmdk-root],[cmdk-input],[cmdk-list],[cmdk-item],[cmdk-group],[cmdk-group-heading]')]
      .map((e) => e.tagName + ':' + [...e.attributes].map((a) => a.name).join(',')).slice(0, 12),
    text: dlg.innerText.replace(/\n+/g, '|').slice(0, 300),
  };
});
console.log('open:', JSON.stringify(info));
const inp = page.locator('[data-slot="dialog-portal"] [role="dialog"] input').first();
if (await inp.count()) {
  await inp.click();
  await inp.pressSequentially('Kaguya', { delay: 40 });
  const t0 = Date.now();
  let first = -1;
  for (let i = 0; i < 200; i++) {
    const n = await page.evaluate(() => (document.querySelector('[data-slot="dialog-portal"] [role="dialog"]')?.querySelectorAll('[cmdk-item]').length) ?? 0);
    if (n > 2 && first < 0) { first = Date.now() - t0; break; }
    await sleep(10);
  }
  await sleep(600);
  console.log('firstRealItemMs:', first);
  console.log('items:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[data-slot="dialog-portal"] [role="dialog"] [cmdk-item]')].map((x) => ({ sel: x.getAttribute('aria-selected'), t: x.innerText.replace(/\n+/g, '|').slice(0, 70) })).slice(0, 15))));
  console.log('groups:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[data-slot="dialog-portal"] [cmdk-group-heading]')].map((x) => x.innerText.trim()))));
}
console.log('reqs:', JSON.stringify(reqs).slice(0, 900));
await page.screenshot({ path: process.env.SHOT || 'dbg13-cmdk.png' });
await browser.close();
