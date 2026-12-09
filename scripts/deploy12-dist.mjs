// 第十二阶段：把 /opt/data/cache/vrcx0-src 的构建产物部署到 apps/vrcx-web/dist。
// 保留 dist 独有的 shim.js 与 deco/；index.html 里插回 <script src="/shim.js">。
// 用法: node scripts/deploy12-dist.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SRC = process.env.SRC || '/opt/data/cache/vrcx0-src';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const srcDist = path.join(SRC, 'dist');

if (!fs.existsSync(path.join(srcDist, 'index.html'))) {
  console.error('缺少构建产物，先跑 vite build');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const bak = path.join('/opt/data/cache', `dist-bak-${stamp}`);
fs.cpSync(dist, bak, { recursive: true });
console.log('backup', bak);

// assets 全量替换（文件名带哈希，旧 chunk 留着只会膨胀）
fs.rmSync(path.join(dist, 'assets'), { recursive: true, force: true });
fs.cpSync(path.join(srcDist, 'assets'), path.join(dist, 'assets'), { recursive: true });
fs.rmSync(path.join(dist, 'licenses'), { recursive: true, force: true });
if (fs.existsSync(path.join(srcDist, 'licenses'))) {
  fs.cpSync(path.join(srcDist, 'licenses'), path.join(dist, 'licenses'), { recursive: true });
}

// index.html：保留 shim 注入
let html = fs.readFileSync(path.join(srcDist, 'index.html'), 'utf8');
if (!html.includes('/shim.js')) {
  html = html.replace(/<head>/i, '<head>\n    <script src="/shim.js"></script>');
}
fs.writeFileSync(path.join(dist, 'index.html'), html);

const asset = (html.match(/assets\/index-[A-Za-z0-9_-]+\.js/) || [null])[0];
console.log('deployed index chunk:', asset);
console.log('shim.js kept:', fs.existsSync(path.join(dist, 'shim.js')), 'deco kept:', fs.existsSync(path.join(dist, 'deco')));

// 注入型补丁（幂等）
for (const p of ['patch12-nofade-anim.mjs', 'patch12-quant-scroll.mjs', 'patch12-nohas.mjs']) {
  try {
    console.log(execFileSync('node', [path.join(root, 'scripts', p)], { encoding: 'utf8' }).trim());
  } catch (e) {
    console.log(p, 'failed:', e.message.split('\n')[0]);
  }
}
