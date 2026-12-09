import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK6_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
let errs = [];
p.on('pageerror', e => errs.push('[pageerror] '+e.message.slice(0,200)));
p.on('console', m => { if (m.type()==='error') errs.push('[console] '+m.text().slice(0,200)); });
await p.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(4000);
if (await p.locator('#react-login-username').count()) {
  await p.fill('#react-login-username','SakuraChiyoQAQ');
  await p.fill('#react-login-password','placeholder-password');
  await p.getByRole('button',{name:/^\s*登录\s*$/}).first().click();
}
for (let i=0;i<40;i++){ await p.waitForTimeout(1000); if (await p.evaluate(()=>document.body.innerText.length)>800) break; }
for (const route of ['#/activity','#/charts/mutual','#/my-avatars','#/groups','#/group']) {
  errs = [];
  await p.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(6000);
  const st = await p.evaluate(() => {
    const t=document.body.innerText; const main=document.querySelector('main');
    return { len:t.length, main:(main?.innerText||'').slice(0,500).replace(/\n+/g,' / '), imgs:[...document.querySelectorAll('main img')].filter(i=>i.naturalWidth>0).length, skel:(main?.querySelectorAll('[class*=skeleton],[class*=Skeleton]').length)||0, url:location.hash };
  });
  console.log(route, JSON.stringify(st));
  console.log('  errs:', errs.filter(e=>!/ResizeObserver|favicon|ERR_HTTP2|Failed to load resource/i.test(e)).slice(0,3).join(' | ') || 'none');
}
await b.close();
