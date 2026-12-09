// 幂等：把 bundle 里的运行时事件分发器 P_e 暴露到 window.__rtDispatch。
// 原因：web 垫片下 App 的 Tauri 事件订阅会在登录时被 bootstrap 的卸载副作用拆掉，
// 之后 SSE 到达也没有 handler。直接调分发器即可走与原生事件完全相同的分支（T2 等）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '..', 'dist', 'assets');
const file = fs.readdirSync(assets).filter((f) => /^App-.*\.js$/.test(f))[0];
const p = path.join(assets, file);
let s = fs.readFileSync(p, 'utf8');
if (s.includes('window.__rtDispatch=')) { console.log('already patched'); process.exit(0); }
const anchor = 'function P_e(e){';
const i = s.indexOf(anchor);
if (i < 0) { console.error('anchor not found'); process.exit(1); }
s = s.slice(0, i) + 'window.__rtDispatch=(__x)=>{try{return P_e(__x)}catch(__e){window.__rtDispatchErr=String(__e&&__e.stack||__e);return null}};' + s.slice(i);
fs.writeFileSync(p, s);
console.log('patched', file);
