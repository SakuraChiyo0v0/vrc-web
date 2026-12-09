
// 第十阶段探针3：点开我的群组卡片 → 抓详情对话的 invoke / 文本 / 标签
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const base = process.env.PROBE_BASE || 'http://192.168.31.254:8730/vrcx';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await ctx.newPage();
const invokes = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { const j = JSON.parse(r.postData()||'{}'); invokes.push(j); } catch {} } });
const errors = [];
page.on('pageerror', e => errors.push('[pageerror] '+e.message.slice(0,300)));
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i=0;i<40;i++){ await page.waitForTimeout(1000); if ((await page.evaluate(()=>document.body.innerText.length))>800) break; }
invokes.length = 0;
await page.goto(`${base}/#/tools/my-groups`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);
console.log('TEXT>>>', (await page.evaluate(()=> (document.querySelector('main')||document.body).innerText)).slice(0,1200).replace(/\n{2,}/g,'\n'));
console.log('INVOKE', JSON.stringify([...new Set(invokes.map(i=>i.cmd))]));
const cands = await page.evaluate(() => [...document.querySelectorAll('main *')].filter(n=>{const t=(n.innerText||'').trim(); return t && t.length<60 && /Arima|RELIFE|Kaguya|Cat|Club|Group/i.test(t) && n.children.length<=2;}).slice(0,10).map(n=>{const r=n.getBoundingClientRect(); return {tag:n.tagName, text:(n.innerText||'').trim().slice(0,40), x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2)};}));
console.log('CANDS', JSON.stringify(cands));
invokes.length = 0;
if (cands[0]) { await page.mouse.click(cands[0].x, cands[0].y); await page.waitForTimeout(1500); }
// 若出现菜单，再点详情
const menuItems = await page.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].map(n=>(n.innerText||'').trim()).filter(Boolean));
console.log('MENU', JSON.stringify(menuItems));
if (menuItems.length) {
  const it = page.getByRole('menuitem').filter({ hasText: /详情|查看|群组/ }).first();
  if (await it.count()) { await it.click(); await page.waitForTimeout(2500); }
}
console.log('DLG INVOKE', JSON.stringify([...new Set(invokes.map(i=>i.cmd))]));
console.log('DIALOG', JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].map(d=>(d.innerText||'').slice(0,1800)))));
console.log('TABS', JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('[role=tab], [role=dialog] button')].map(b=>(b.innerText||'').trim()).filter(Boolean).slice(0,30))));
await page.screenshot({ path: path.join(root,'probe12-group-dialog.png') });
console.log('ERRORS', errors.slice(0,4).join(' | '));
await browser.close();
