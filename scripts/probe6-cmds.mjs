import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK6_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
await p.addInitScript(() => {
  window.__cmds = [];
  const wrap = () => {
    const T = window.__TAURI_INTERNALS__; if (!T || T.__w) return; 
    const orig = T.invoke;
    T.invoke = async (cmd, args) => { window.__cmds.push(cmd); return orig(cmd, args); };
    T.__w = 1;
  };
  const iv = setInterval(() => { wrap(); if (window.__TAURI_INTERNALS__) clearInterval(iv); }, 20);
});
await p.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(4000);
if (await p.locator('#react-login-username').count()) {
  await p.fill('#react-login-username','SakuraChiyoQAQ');
  await p.fill('#react-login-password','placeholder-password');
  await p.getByRole('button',{name:/^\s*登录\s*$/}).first().click();
}
for (let i=0;i<40;i++){ await p.waitForTimeout(1000); if (await p.evaluate(()=>document.body.innerText.length)>800) break; }
for (const route of ['#/activity','#/charts/mutual','#/my-avatars']) {
  await p.evaluate(() => { window.__cmds = []; });
  await p.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(7000);
  const cmds = await p.evaluate(() => window.__cmds);
  const uniq = [...new Set(cmds)];
  console.log('\n==', route, uniq.length);
  console.log(uniq.slice(0,60).join('\n'));
}
await b.close();
