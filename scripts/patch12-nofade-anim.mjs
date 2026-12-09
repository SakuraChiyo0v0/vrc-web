// 幂等补丁：把「滚动驱动动画」关掉，保留 mask 渐变本身。
// 依据：perf12b trace 口径 A/B —— cache/css-maskstatic.css 让 friends style 1647→856、
// history 1459→590、longTask 32→11，视觉上渐变常驻（不再随滚动展开），外观几乎不变。
// 用法: node scripts/patch12-nofade-anim.mjs
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const shim = path.join(root, 'dist/shim.js');
const MARK = 'vrcx-scrollfade-static';
const CSS = `*,*::before,*::after{animation-timeline:auto !important}[class*="scroll-fade"]{animation:none !important}`;
const BLOCK = `
/* ${MARK}：关掉滚动时间轴驱动的淡入淡出动画（每帧重分层），保留 mask 渐变外观。
   证据：perf12b-nofade.json / perf12b-maskstatic.json */
(() => {
  const inject = () => {
    if (document.getElementById('${MARK}')) return;
    const s = document.createElement('style');
    s.id = '${MARK}';
    s.textContent = '${CSS}';
    document.head.appendChild(s);
  };
  if (document.head) inject();
  else document.addEventListener('DOMContentLoaded', inject);
})();
`;
let src = fs.readFileSync(shim, 'utf8');
if (src.includes(MARK)) {
  console.log('already', path.relative(root, shim));
} else {
  fs.writeFileSync(shim, src.replace(/\s*$/, '\n') + BLOCK);
  console.log('patched', path.relative(root, shim));
}
