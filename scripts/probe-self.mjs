// 探针：怎么打开自己的资料弹窗
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19057);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
const unwrap = (r) => { const d = r?.result; if (typeof d === 'string') { try { return JSON.parse(d); } catch { return {}; } } if (d && typeof d === 'object') { if (typeof d.data === 'string') { try { return JSON.parse(d.data); } catch { return d; } } return d; } return {}; };
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const me = unwrap(await invoke('app__vrchat_auth_current_user_get', {}));
  console.log('me', me.displayName, me.id);
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  const cands = await page.evaluate((name) => {
    const out = [];
    for (const el of document.querySelectorAll('*')) {
      if (el.children.length) continue;
      if (!(el.innerText || '').includes(name)) continue;
      const clickable = el.closest('button,a,[role=button]');
      out.push({ tag: el.tagName, text: el.innerText.slice(0, 40), clickable: clickable ? `${clickable.tagName}.${(clickable.className || '').toString().slice(0, 60)}` : null });
    }
    return out.slice(0, 10);
  }, me.displayName);
  console.log('cands', JSON.stringify(cands, null, 1));
  const clicked = await page.evaluate((name) => {
    const btn = [...document.querySelectorAll('button,a,[role=button]')].filter((e) => (e.innerText || '').includes(name) && (e.innerText || '').length < 80)
      .sort((a, b) => a.innerText.length - b.innerText.length)[0];
    if (!btn) return null;
    btn.click();
    return `${btn.tagName}.${(btn.className || '').toString().slice(0, 80)}`;
  }, me.displayName);
  console.log('clicked', clicked);
  await page.waitForTimeout(6000);
  const state = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    return { dialog: !!d, text: d ? d.innerText.slice(0, 200) : '', url: location.hash, imgs: d ? [...d.querySelectorAll('img')].map(i => ({ src: i.src.slice(0, 80), w: i.naturalWidth })).slice(0, 6) : [] };
  });
  console.log('state', JSON.stringify(state, null, 1));
  await page.screenshot({ path: path.join(root, 'probe-self.png') });
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
