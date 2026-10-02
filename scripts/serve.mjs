/**
 * Tiny static file server for Mazeman.
 * Usage: node scripts/serve.mjs [port]
 */

import { createServer } from 'node:http';
import { resolve, extname } from 'node:path';
import { readFile } from 'node:fs/promises';

const ROOT = resolve(import.meta.dirname, '..');
const PORT = Number(process.argv[2]) || 8080;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

const server = createServer(async (req, res) => {
  let pathname = new URL(req.url, `http://localhost/`).pathname;
  if (pathname.endsWith('/')) pathname += 'index.html';
  // Strip leading slash, decode path segments, build safe path
  if (pathname.startsWith('/')) pathname = pathname.slice(1);
  // Resolve relative to ROOT (safe since we stripped leading slash)
  const fp = resolve(ROOT, pathname);
  // Security: ensure resolved path stays within ROOT
  const normRoot = ROOT.replace(/\\/g, '/').replace(/\/+$/, '');
  const normFp = fp.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normFp.startsWith(normRoot + '/')) { res.writeHead(403); res.end(); return; }
  try {
    const buf = await readFile(fp);
    const type = TYPES[extname(fp)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length });
    res.end(buf);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

server.listen(PORT, () => console.log(`Mazeman serving at http://localhost:${PORT}/`));
