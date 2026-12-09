// dist 补丁：让前端的事件订阅在页面存活期间不被 React effect 清理掉。
//
// 原因（2026-12-07 定位）：App bundle 的 q0e() 用引用计数管理 runtime bootstrap：
//   WC+=1；首次挂载 K0e() 订阅 74 个 Tauri 事件；卸载时 WC-=1，归零就 qC() → 逐个 unlisten。
// 登录页卸载那一刻 WC 归零，把 shell 正在用的 74 个订阅一起拆了；此后 T2（authenticatedRuntimePhase
// 处理函数）再也收不到事件，好友上下线不刷新（SSE 依旧到达 __emit，只是前端 map 里已经没有 handler）。
// 这在真实 Tauri 里也许因为时序不同不会触发，web 垫片下每次登录都触发。
//
// 补丁：卸载时不再拆订阅（只减计数）。订阅随页面生命周期存在，登出时复用同一批 handler 无副作用
//       （每个 handler 内部都有登录态/用户校验）。
// 幂等：重复跑不会二次替换。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '..', 'dist', 'assets');
const file = fs.readdirSync(assets).filter((f) => /^App-.*\.js$/.test(f))[0];
if (!file) { console.error('找不到 App-*.js'); process.exit(1); }
const p = path.join(assets, file);
let s = fs.readFileSync(p, 'utf8');

const before = 'WC=Math.max(0,WC-1),WC>0||KC&&qC()';
const after = 'WC=Math.max(0,WC-1),WC>0||KC&&0';
const before2 = 'KC=()=>{for(let t of e)t?.()},WC===0&&qC()';
const after2 = 'KC=()=>{for(let t of e)t?.()},WC===0&&0';

let n = 0;
if (s.includes(before)) { s = s.split(before).join(after); n++; }
if (s.includes(before2)) { s = s.split(before2).join(after2); n++; }
if (!n) {
  console.log(s.includes(after) ? '已打过补丁（幂等跳过）' : '未找到目标片段，需人工核对 bundle 结构');
  process.exit(s.includes(after) ? 0 : 2);
}
fs.writeFileSync(p, s);
console.log(`patched ${file} · ${n} 处`);
