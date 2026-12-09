
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK6_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
p.on('response', async (r) => {
  const u = r.url();
  if (!u.includes('/invoke')) return;
  try { const req = r.request().postDataJSON(); const j = await r.json();
    if (String(req?.cmd||'').includes('group')) console.log('INVOKE', req.cmd, JSON.stringify(j).slice(0, 260));
  } catch {}
});
p.on('pageerror', e => console.log('PAGEERROR', String(e.stack||e.message).slice(0,600)));
p.on('console', m => { if (m.type()==='error') console.log('CONSOLE', m.text().slice(0,400)); });
await p.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(3500);
if (await p.locator('#react-login-username').count()) {
  await p.fill('#react-login-username','SakuraChiyoQAQ');
  await p.fill('#react-login-password','placeholder-password');
  await p.getByRole('button',{name:/^\s*登录\s*$/}).first().click();
}
for (let i=0;i<40;i++){ await p.waitForTimeout(1000); if (await p.evaluate(()=>document.body.innerText.length)>800) break; }
await p.goto(`${base}/#/tools/my-groups`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(8000);
console.log('TEXT', await p.evaluate(()=>document.body.innerText.slice(0,800).replace(/\n+/g,' / ')));
await b.close();
