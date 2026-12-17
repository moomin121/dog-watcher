// 本地预览服务（带内存缓存）。
// 背景：用 `python3 -m http.server` 起的预览服务在对话结束后会读不到文件，所有路径都返回 404。
// 本服务启动时会把 themes/christmas 与 shared 下的文件读进内存；之后每次请求优先读磁盘上的最新文件，
// 读不到时回退到内存里的副本，所以对话结束后预览链接仍然可以打开。
// 用法（在仓库根目录）：node tools/preview-server.cjs [端口]，默认 8768。
// 预览地址：http://127.0.0.1:8768/themes/christmas/index.html
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const port = Number(process.argv[2]) || 8768;
const root = path.resolve(__dirname, '..');
const cache = new Map();
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.ico': 'image/x-icon'
};

function remember(file) {
  try { cache.set(file, fs.readFileSync(file)); } catch { /* 文件读不到时留空，等请求时再试 */ }
}

function preload(relative) {
  const dir = path.join(root, relative);
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) preload(path.join(relative, entry.name));
    else remember(file);
  }
}

for (const dir of ['themes/christmas', 'shared']) preload(dir);

const server = http.createServer((req, res) => {
  let file;
  try { file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); }
  catch { res.writeHead(400).end(); return; }
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  let body;
  try { body = fs.readFileSync(file); cache.set(file, body); }
  catch { body = cache.get(file); }
  if (!body) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 未找到：' + file.slice(root.length)); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(body);
});
server.listen(port, '127.0.0.1', () => console.log(`预览服务已启动：http://127.0.0.1:${port}/themes/christmas/index.html（已缓存 ${cache.size} 个文件）`));
