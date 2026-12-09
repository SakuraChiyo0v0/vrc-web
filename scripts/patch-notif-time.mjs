// dist 补丁：通知列表的本地筛选加上「时段」条件。
//
// 通知页的筛选链路是：store 拉全量（默认 500 行）→ 组件里 h(rows,types,search) 再按 quickFilter
// 走 $() 过滤。上游 $() 只认 all/action/unread，没有时间维度；shim 注入的时段按钮把窗口写进
// window.__notifSince，这里让 $() 顺带把更早的行剔掉，点「刷新」触发的 reload 就会重新计算
// 列表、分组标题和三个计数。
//
// 幂等：已打过直接跳过。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '..', 'dist', 'assets');
const file = fs.readdirSync(assets).find((f) => /^VrcNotificationPage-.*\.js$/.test(f));
if (!file) { console.error('找不到 VrcNotificationPage-*.js'); process.exit(1); }
const p = path.join(assets, file);
let s = fs.readFileSync(p, 'utf8');

const marker = 'window.__notifSince';
const before = 'function $(e,t){return t===`unread`';
const after = 'function $(e,t){if(window.__notifSince){var _nts=Date.parse(String(e.createdAt||``));if(Number.isFinite(_nts)&&_nts<window.__notifSince)return!1}return t===`unread`';

if (s.includes(marker)) { console.log('已打过时段补丁（幂等跳过）'); process.exit(0); }
if (!s.includes(before)) { console.error('未找到通知过滤函数 $() 片段，需人工核对 bundle'); process.exit(2); }
s = s.replace(before, after);
fs.writeFileSync(p, s);
console.log(`patched ${file} · 通知时段过滤已注入`);
