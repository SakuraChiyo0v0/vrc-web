
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
await p.goto('http://127.0.0.1:19121/#/activity', { waitUntil: 'domcontentloaded' });
for (let i=0;i<30;i++){ await p.waitForTimeout(1000); if ((await p.evaluate(()=>document.body.innerText.length))>800) break; }
await p.waitForTimeout(2000);
const info = await p.evaluate(() => {
  const mc = document.querySelector('main .vrcx-0-main-content');
  const walk = (el, d) => ({ tag: el.tagName, cls: String(el.className||'').slice(0,90), of: getComputedStyle(el).overflowY, text: (el.innerText||'').trim().slice(0,30), kids: d<3 ? [...el.children].map(c=>walk(c,d+1)) : el.children.length });
  return mc ? [...mc.children].map(c=>walk(c,0)) : null;
});
console.log(JSON.stringify(info, null, 1).slice(0,3000));
await b.close();
