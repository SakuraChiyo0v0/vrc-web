// 摸活动页/通知页 DOM 结构（找注入锚点）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 950 } });
const p = await ctx.newPage();
p.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text().slice(0, 200)); });
const open = async (hash) => {
  await p.goto('http://127.0.0.1:19121/' + hash, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 35; i++) { await p.waitForTimeout(1000); if ((await p.evaluate(() => document.body.innerText.length)) > 800) break; }
  await p.waitForTimeout(2500);
  return p.evaluate(() => {
    const main = document.querySelector('main') || document.body;
    const cls = (el) => String(el.className || '').slice(0, 90);
    const path = (el) => { const out = []; let x = el; for (let i = 0; i < 5 && x && x !== main; i++) { out.unshift(x.tagName + '.' + cls(x)); x = x.parentElement; } return out.join(' > '); };
    return {
      hash: location.hash,
      mainCls: cls(main),
      headers: [...main.querySelectorAll('h1,h2,h3')].slice(0, 10).map((h) => ({ t: (h.innerText || '').trim().slice(0, 60), p: path(h) })),
      buttons: [...main.querySelectorAll('button')].slice(0, 40).map((x) => ({ t: (x.innerText || x.getAttribute('aria-label') || '').trim().slice(0, 30), p: path(x) })),
      textHead: main.innerText.trim().slice(0, 700),
    };
  });
};
console.log('=== ACTIVITY ==='); console.log(JSON.stringify(await open('#/activity'), null, 1).slice(0, 5000));
await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe15-activity.png' });
console.log('=== NOTIFICATION ==='); console.log(JSON.stringify(await open('#/notification'), null, 1).slice(0, 5000));
await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe15-notification.png' });
await b.close();
