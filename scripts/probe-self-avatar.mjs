// 探针：自己资料弹窗里的头像到底从哪来
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19061);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
const unwrap = (r) => { const d = r?.result; if (typeof d === 'string') { try { return JSON.parse(d); } catch { return {}; } } if (d && typeof d === 'object') { if (typeof d.data === 'string') { try { return JSON.parse(d.data); } catch { return d; } } return d; } return {}; };
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const me = unwrap(await invoke('app__vrchat_auth_current_user_get', {}));
  console.log('ME', JSON.stringify({ id: me.id, displayName: me.displayName, thumb: me.currentAvatarThumbnailImageUrl, icon: me.iconUrl, avatarImg: me.currentAvatarImageUrl, bio: me.bio, tags: me.tags, status: me.status }, null, 1));
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.evaluate((name) => {
    const btn = [...document.querySelectorAll('button,a,[role=button]')].filter((e) => (e.innerText || '').includes(name) && (e.innerText || '').length < 80)
      .sort((a, b) => a.innerText.length - b.innerText.length)[0];
    btn?.click();
  }, me.displayName);
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('[role=menuitem],button,div[tabindex]')]
      .find((e) => /查看资料|View Profile/.test(e.innerText || '') && (e.innerText || '').length < 30);
    item?.click();
  });
  await page.waitForTimeout(8000);
  const st = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    return d ? { text: d.innerText.slice(0, 500), imgs: [...d.querySelectorAll('img')].map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight })) } : null;
  });
  console.log('DIALOG', JSON.stringify(st, null, 1));
  await page.screenshot({ path: path.join(root, 'probe-self-avatar.png') });
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
