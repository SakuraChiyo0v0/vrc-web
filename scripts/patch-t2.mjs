
// 幂等：给 dist 的 T2（authenticatedRuntimePhase 应用函数）开头插一个探针，
// 记录每次 phase 到达时的 revision / 门禁结果 / 当前 roster 计数。
// 只插入一个平衡的花括号块，不改原函数体，避免上次那种整行替换把 bundle 弄坏。
import fs from 'node:fs';
const file = process.argv[2] || 'dist/assets/App-D7OW_8gj.js';
let s = fs.readFileSync(file, 'utf8');
const anchor = 'function T2(e){';
if (!s.includes(anchor)) { console.error('anchor not found'); process.exit(1); }
const probe = 'function T2(e){try{window.__t2=(window.__t2||[]);const __rs=Lv.getState();window.__rstate=()=>Lv.getState();window.__t2.push({rev:e.revision,fbr:e.friendBaselineRevision,uid:e.userId,acc:e.authScopeGeneration,prev:u2?{fbr:u2.friendBaselineRevision,rev:u2.revision,runId:u2.runId}:null,ok:_2(e),eue:Eue(e),fs:e.friends&&e.friends.status,d2,runId:e.runId,online:(__rs.rows||__rs.friends||[]).length,counts:Object.fromEntries(Object.entries(__rs).filter(([k])=>Array.isArray(__rs[k])).map(([k,v])=>[k,v.length]))});}catch(__e){window.__t2err=String(__e&&__e.stack||__e);}';
if (s.includes('window.__t2=(window.__t2||[])')) { console.log('already patched'); process.exit(0); }
s = s.replace(anchor, probe);
fs.writeFileSync(file, s);
console.log('patched', file);
