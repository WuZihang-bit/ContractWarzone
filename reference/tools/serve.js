// 极简只读静态文件服务，仅用于在浏览器里查看本地生成的俯视示意图。
// 用法: node serve.js <目录> <端口>
const http = require("http");
const fs = require("fs");
const path = require("path");

const [, , root, portArg] = process.argv;
if (!root || !portArg) {
  console.error("用法: node serve.js <目录> <端口>");
  process.exit(1);
}
const rootDir = path.resolve(root);
const types = { ".svg": "image/svg+xml", ".html": "text/html; charset=utf-8", ".png": "image/png", ".json": "application/json; charset=utf-8" };

http
  .createServer((req, res) => {
    // 只认 GET，且只提供 rootDir 内的文件；根路径与以 / 结尾的目录指向该目录下的 index.html
    const rel = decodeURIComponent((req.url || "/").split("?")[0]);
    const file = path.resolve(rootDir, "." + (rel.endsWith("/") ? rel + "index.html" : rel));
    if (req.method !== "GET" || !file.startsWith(rootDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(portArg), "127.0.0.1", () => console.log(`serving ${rootDir} on http://127.0.0.1:${portArg}`));
