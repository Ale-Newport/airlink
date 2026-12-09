// A tiny static server for site/dist that mirrors GitHub Pages: the site lives
// under the base path (/airlink/), directories serve index.html, and anything
// missing gets 404.html with a 404 status.
//
//   pnpm site:serve            http://localhost:4321/airlink/
//   PORT=5000 pnpm site:serve
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};

export function startServer({ root, base = '/airlink', port = 4321, host = '127.0.0.1' } = {}) {
  const dist = resolve(root);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path = decodeURIComponent(url.pathname);
    if (path === '/' || path === base) {
      res.writeHead(301, { location: `${base}/` });
      return res.end();
    }
    if (!path.startsWith(`${base}/`)) return notFound(res);
    let file = normalize(join(dist, path.slice(base.length)));
    if (!file.startsWith(dist)) return notFound(res);
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!path.endsWith('/')) {
        res.writeHead(301, { location: `${path}/${url.search}` });
        return res.end();
      }
      file = join(file, 'index.html');
    }
    if (!existsSync(file) || !statSync(file).isFile()) return notFound(res);
    send(res, file, 200, req);
  });
  function notFound(res) {
    const page = join(dist, '404.html');
    if (existsSync(page)) return send(res, page, 404, res.req);
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
  function send(res, file, status, req) {
    const size = statSync(file).size;
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    const range = req?.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (range && status === 200) {
      // `bytes=-500` is the last 500 bytes; anything past the end (a browser
      // still holding the length of a file that has since been re-encoded
      // smaller) is a 416, not a crash.
      const start = range[1] ? Number(range[1]) : range[2] ? Math.max(0, size - Number(range[2])) : 0;
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        res.writeHead(416, { 'content-range': `bytes */${size}` });
        return res.end();
      }
      res.writeHead(206, {
        'content-type': type,
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes',
        'content-length': end - start + 1,
      });
      return createReadStream(file, { start, end }).pipe(res);
    }
    // GitHub Pages compresses text; do the same so Lighthouse measures the real thing.
    if (/text|json|xml|svg|javascript|manifest/.test(type) && /gzip/.test(req?.headers['accept-encoding'] ?? '')) {
      res.writeHead(status, { 'content-type': type, 'content-encoding': 'gzip', vary: 'accept-encoding', 'cache-control': 'no-cache' });
      return createReadStream(file).pipe(createGzip()).pipe(res);
    }
    res.writeHead(status, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' });
    createReadStream(file).pipe(res);
  }
  return new Promise((ok) => server.listen(port, host, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4321);
  const root = process.argv[2] ?? join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
  await startServer({ root, port });
  console.log(`site: serving ${root} at http://localhost:${port}/airlink/`);
}
