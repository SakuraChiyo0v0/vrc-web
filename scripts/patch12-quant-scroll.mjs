// 幂等补丁：虚拟列表 hook（useVirtualSidebarRows）的滚动量化 + overscan 行数。
// QUANT 默认 320（每 320px 才更新一次可见窗口）；OVERSCAN 默认 8 行。
// 约束：OVERSCAN*行高(48) 必须 >= QUANT，否则窗口跳动时会露出空白。
// 用法: QUANT=192 OVERSCAN=4 node scripts/patch12-quant-scroll.mjs
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const q = Number(process.env.QUANT || 320);
const over = Number(process.env.OVERSCAN || 8);
if (over * 48 < q) console.warn(`warn: OVERSCAN=${over} (${over * 48}px) < QUANT=${q}px，可能露空白`);
const dir = path.join(root, 'dist/assets');
const files = fs.readdirSync(dir).filter((f) => /^useVirtualSidebarRows-.*\.js$/.test(f));
if (!files.length) { console.error('找不到 useVirtualSidebarRows chunk'); process.exit(1); }
let changed = 0;
for (const f of files) {
  const p = path.join(dir, f);
  let s = fs.readFileSync(p, 'utf8');
  const before = s;
  s = s.replace(/var n=t\(e\(\),1\),r=\d+,i=\d+/, `var n=t(e(),1),r=48,i=${over}`);
  s = s.replace(/let n=Math\.round\(e\.scrollTop\/\d+\)\*\d+,r=e\.clientHeight\|\|0;/, `let n=Math.round(e.scrollTop/${q})*${q},r=e.clientHeight||0;`);
  if (s === before) s = s.replace(/let n=e\.scrollTop,r=e\.clientHeight\|\|0;/, `let n=Math.round(e.scrollTop/${q})*${q},r=e.clientHeight||0;`);
  if (s !== before) { fs.writeFileSync(p, s); changed++; console.log('patched', f, `quant=${q}`, `overscan=${over}`); }
  else console.log('already', f, `quant=${q}`, `overscan=${over}`);
}
console.log('done, changed', changed);
