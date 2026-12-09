
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 950 } });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:19121/#/activity', { waitUntil: 'domcontentloaded' });
for (let i=0;i<30;i++){ await p.waitForTimeout(1000); if ((await p.evaluate(()=>document.body.innerText.length))>800) break; }
await p.waitForTimeout(2500);
const info = await p.evaluate(() => {
  const main = document.querySelector('main') || document.body;
  const walk = (el, d) => ({ tag: el.tagName, cls: String(el.className||'').slice(0,80), text: (el.innerText||'').trim().slice(0,50), kids: d<2 ? [...el.children].map(c=>walk(c,d+1)) : el.children.length });
  return { hash: location.hash, mainCls: String(main.className||''), top: [...main.children].map(c=>walk(c,0)), textLen: main.innerText.length };
});
console.log(JSON.stringify(info, null, 1).slice(0, 4000));
await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe14-activity.png', fullPage: false });
await b.close();
