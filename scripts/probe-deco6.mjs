// 资料卡五层装饰探针：打开指定好友的资料卡，列出 [data-profile-decoration-asset] 各层 + 背景/封面
// 用法: BASE=http://127.0.0.1:19271 node scripts/probe-deco6.mjs 卡姆多
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.env.BASE || 'http://127.0.0.1:19271').replace(/\/+$/, '');
const who = process.argv[2] || '卡姆多';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

let browser;
try {
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  if (await box.count()) { await box.click(); await box.fill(who); await page.waitForTimeout(2500); }
  const clicked = await page.evaluate((n) => {
    const els = [...document.querySelectorAll('button,a,[role=button],[data-slot]')].filter((e) => (e.innerText || '').includes(n) && (e.innerText || '').length < 120);
    els.sort((a, b) => a.innerText.length - b.innerText.length);
    els[0]?.click();
    return els.length;
  }, who);
  await page.waitForTimeout(12000);
  const st = await page.evaluate(() => {
    const layers = [...document.querySelectorAll('[data-profile-decoration-asset]')].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { kind: el.dataset.profileDecorationAsset, tag: el.tagName, src: (el.currentSrc || el.src || '').slice(-60), nw: el.naturalWidth ?? null, w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity, vis: cs.visibility, z: cs.zIndex };
    });
    // 对话框里所有 img / 带 background-image 的层
    const dlg = document.querySelector('[role=dialog]') || document.querySelector('[data-state=open]');
    const imgs = dlg ? [...dlg.querySelectorAll('img')].map((i) => ({ src: (i.currentSrc || i.src || '').slice(-50), w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height), visible: i.getBoundingClientRect().width > 8 })) : [];
    const bgs = dlg ? [...dlg.querySelectorAll('*')].map((e) => getComputedStyle(e).backgroundImage).filter((b) => b && b !== 'none' && b.includes('url(')).map((b) => b.slice(0, 120)) : [];
    const skeleton = [...document.querySelectorAll('[class*=skeleton],[class*=Skeleton]')].length;
    return { dialog: !!dlg, text: (dlg?.innerText || '').slice(0, 300), layers, imgs, bgs, skeleton };
  });
  console.log('clickCandidates', clicked, 'dialog', st.dialog, 'skeleton', st.skeleton);
  console.log('dialogText:', st.text.replace(/\n/g, ' | ').slice(0, 250));
  console.log('--- decoration layers', st.layers.length);
  for (const l of st.layers) console.log(`  ${l.kind} ${l.tag} ${l.w}x${l.h} nw=${l.nw} op=${l.op} vis=${l.vis} z=${l.z} ${l.src}`);
  console.log('--- dialog imgs', st.imgs.length);
  for (const i of st.imgs.filter((x) => x.visible)) console.log(`  ${i.w}x${i.h} ${i.src}`);
  console.log('--- bg url layers', st.bgs.length);
  for (const b of st.bgs.slice(0, 6)) console.log('  ' + b);
  if (st.dialog) {
    const dlg = page.locator('[role=dialog]').first();
    await dlg.screenshot({ path: path.join(root, 'probe-deco6-dialog.png') }).catch(async () => { await page.screenshot({ path: path.join(root, 'probe-deco6-dialog.png') }); });
  } else {
    await page.screenshot({ path: path.join(root, 'probe-deco6-dialog.png') });
  }
} catch (e) {
  console.log('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
}
