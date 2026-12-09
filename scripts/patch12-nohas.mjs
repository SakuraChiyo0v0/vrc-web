// 幂等补丁：删除 dist CSS 里「行内/子组件级」的 :has() 规则。
// 依据（perf12b A/B，同一构建、同一数据量 1100 好友 / 1200 历史）：
//   基线            friends style 1149ms / longTask 6，history style 735ms / lt 1
//   删全部 :has()   friends style  138ms / longTask 0 PASS，history style 126ms / lt 0 PASS
//   只删 body/#root friends style 1180ms FAIL（无收益）
// ⇒ 触发点不是宿主级规则，而是行内按钮/卡片上的 tailwind `has-data-[...]` 一类选择器：
//   Blink 的 :has() 失效会把祖先子树整体标记重解样式，滚动时行 class 变动即全窗重算。
// 保留宿主级（body/html/#root/:root 开头）的 :has() 规则，窗口边框/停靠等行为不变。
// 用法: node scripts/patch12-nohas.mjs [cssFile]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const postcss = (() => {
  try {
    return require('postcss');
  } catch {
    return createRequire('/opt/data/cache/vrcx0-src/package.json')('postcss');
  }
})();

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = path.join(root, 'dist/assets');
const explicit = process.argv[2];
const files = explicit
  ? [path.resolve(explicit)]
  : fs.readdirSync(dir).filter((f) => /^index-.*\.css$/.test(f)).map((f) => path.join(dir, f));

const HOST_RE = /^(body|html|#root|:root)\b/;
let total = 0;

for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error('missing', file);
    process.exit(1);
  }
  const css = fs.readFileSync(file, 'utf8');
  const ast = postcss.parse(css);
  const doomed = [];
  ast.walkRules((rule) => {
    const sel = rule.selector || '';
    if (!sel.includes(':has(')) return;
    const keepHost = sel.split(',').every((part) => HOST_RE.test(part.trim()));
    if (keepHost) return;
    doomed.push(rule);
  });
  for (const rule of doomed) {
    // 规则体为空且父级是 @media 等：直接 remove 即可，postcss 会清理空容器代价可忽略
    rule.remove();
  }
  const out = ast.toString();
  if (doomed.length) {
    fs.writeFileSync(file, out);
  }
  total += doomed.length;
  // 统计剩余 :has() 数，用于幂等校验
  const left = (out.match(/:has\(/g) || []).length;
  console.log(
    `${path.basename(file)}: removed ${doomed.length} non-host :has() rules, left ${left}, bytes ${css.length}->${out.length}`
  );
}
console.log('done, total removed', total);
