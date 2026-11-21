// Static server for the e2e tests. Python's http.server drops connections when several
// test workers load the workbench at once; Node's server handles that load.
// Serves the workbench folder on 127.0.0.1 only. Usage: node e2e/serve.mjs [port]
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 4181);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.pdf': 'application/pdf', '.csv': 'text/csv; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

createServer((req, res) => {
  let file;
  try {
    const url = new URL(req.url, 'http://localhost');
    file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep) && file !== root) throw Object.assign(Error('outside root'), { code: 403 });
    if (statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (path.relative(root, file).split(path.sep).some(p => p === 'node_modules' || p.startsWith('.')))
      throw Object.assign(Error('hidden'), { code: 404 });
    const size = statSync(file).size;
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Content-Length': size, 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(e.code === 403 ? 403 : 404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`workbench test server on http://127.0.0.1:${port}`));
