// 搜索页验证：热门/发现两栏要有真实世界；users/worlds/groups 搜索接口可用
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19071);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
let browser, fail = 0;
const check = (ok, label, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` · ${extra}` : ''}`); if (!ok) fail++; };
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const act = (await invoke('app__vrchat_instances_active_get', {})).result;
  check(Array.isArray(act) && act.length > 0 && act[0].world?.id, 'instances_active 有带 world 的实例', `n=${act?.length}`);
  const disc = (await invoke('app__vrchat_instances_discover_get', {})).result;
  check(Array.isArray(disc) && disc.length > 0 && disc[0].world?.id, 'instances_discover 有带 world 的实例', `n=${disc?.length}`);
  const us = (await invoke('app__vrchat_search_users_get', { params: { search: 'lemilca', n: 5 } })).result;
  check(us?.status === 200 && JSON.parse(us.data).length > 0, 'search_users 200 且有结果');
  const wo = (await invoke('app__vrchat_search_worlds_get', { params: { search: 'chill', n: 5, offset: 0 } })).result;
  check(wo?.status === 200 && JSON.parse(wo.data).length > 0, 'search_worlds 200 且有结果');

  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 300) break; }
  await page.goto(`${base}/#/search`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(12000);
  const info = await page.evaluate(() => {
    const t = document.body.innerText;
    return { len: t.length, empty: /暂时没有可显示的世界/.test(t), imgs: document.querySelectorAll('img').length, head: t.split('\n').filter(Boolean).slice(0, 25) };
  });
  console.log(`search text=${info.len} imgs=${info.imgs} empty=${info.empty}`);
  console.log(info.head.join(' | '));
  check(!info.empty, '搜索页「探索」不再空');
  const hard = errors.filter((e) => !/ResizeObserver|React DevTools/.test(e));
  check(hard.length === 0, '搜索页无控制台报错', hard.slice(0, 2).join(' | '));
  await page.screenshot({ path: path.join(root, 's4-搜索.png') });
} catch (e) { console.log(`ERROR ${e.message}`); fail++; }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); console.log(fail ? `SEARCH FAIL (${fail})` : 'SEARCH OK'); process.exit(fail ? 1 : 0); }
