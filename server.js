import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const distDir = join(rootDir, 'dist');
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Resolve a request path inside dist, refusing directory traversal. */
function resolvePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const relative = normalize(clean).replace(/^([/\\])+/, '');
  if (relative.startsWith('..') || relative.includes(`..${sep}`)) return null;
  return join(distDir, relative);
}

async function readFileIfExists(filePath) {
  try {
    return await readFile(filePath);
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  const requestUrl = req.url && req.url !== '' ? req.url : '/';
  const filePath = resolvePath(requestUrl);

  if (filePath) {
    const body = await readFileIfExists(filePath);
    if (body) {
      const ext = extname(filePath).toLowerCase();
      const isHashedAsset = /\/assets\//.test(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : body);
      return;
    }
  }

  // Single-page app fallback: always serve the shell for navigation requests.
  const shell = await readFileIfExists(join(distDir, 'index.html'));
  if (!shell) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('JARVIS build output not found. Run "npm run build" first.');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(method === 'HEAD' ? undefined : shell);
});

server.listen(port, host, () => {
  console.log(`JARVIS Phone Edition online at http://${host}:${port}`);
});
