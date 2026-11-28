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

/* ------------------------------------------------------------------ AI ---
 * Provider configuration lives ONLY here, on the server. The browser never
 * receives the key: /api/ai/status reports whether a provider is configured,
 * and /api/chat proxies the request. Nothing is written to disk or to logs.
 * ------------------------------------------------------------------------ */

const PROVIDER_CANDIDATES = [
  {
    envKey: 'OPENAI_API_KEY',
    provider: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    envKey: 'GROQ_API_KEY',
    provider: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
  },
  {
    envKey: 'AI_API_KEY',
    provider: 'Custom provider',
    baseUrl: '',
    model: '',
  },
];

function resolveProvider() {
  const candidate = PROVIDER_CANDIDATES.find((entry) =>
    Boolean(process.env[entry.envKey]?.trim()),
  );
  if (!candidate) return null;

  const baseUrl = (process.env.AI_BASE_URL || candidate.baseUrl || '').trim();
  const model = (process.env.AI_MODEL || candidate.model || '').trim();
  if (!baseUrl || !model) return null;

  return {
    provider: (process.env.AI_PROVIDER_NAME || candidate.provider).trim(),
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model,
    apiKey: process.env[candidate.envKey].trim(),
  };
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = 24;
const MAX_CONTENT_CHARS = 8000;
const MAX_SYSTEM_CHARS = 8000;
const PROVIDER_TIMEOUT_MS = 40000;

/* Simple in-memory guard so one client cannot hammer the provider. */
const RATE_LIMIT = { windowMs: 60_000, max: 24 };
const rateBuckets = new Map();

function rateLimited(address) {
  const now = Date.now();
  const bucket = rateBuckets.get(address);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(address, { count: 1, resetAt: now + RATE_LIMIT.windowMs });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT.max;
}

function clientAddress(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

/** Validates and normalises the conversation sent by the client. */
function sanitizeMessages(input) {
  if (!Array.isArray(input)) return null;
  const cleaned = [];
  for (const message of input.slice(-MAX_MESSAGES)) {
    if (!message || typeof message !== 'object') continue;
    const role = message.role;
    const content = typeof message.content === 'string' ? message.content.trim() : '';
    if ((role !== 'user' && role !== 'assistant') || !content) continue;
    cleaned.push({ role, content: content.slice(0, MAX_CONTENT_CHARS) });
  }
  if (cleaned.length === 0) return null;
  if (cleaned[cleaned.length - 1].role !== 'user') return null;
  return cleaned;
}

async function handleStatus(res) {
  const provider = resolveProvider();
  sendJson(res, 200, {
    connected: Boolean(provider),
    mode: provider ? 'provider' : 'demo',
    provider: provider ? provider.provider : 'none',
    model: provider ? provider.model : '',
    message: provider
      ? `Connected to ${provider.provider} (${provider.model}).`
      : 'No AI provider configured — JARVIS is using the clearly labelled local demo engine.',
  });
}

async function handleChat(req, res) {
  if (rateLimited(clientAddress(req))) {
    sendJson(res, 429, {
      error: 'rate',
      message: 'Too many requests. Please wait a moment and try again.',
    });
    return;
  }

  const provider = resolveProvider();
  if (!provider) {
    sendJson(res, 503, {
      error: 'not_connected',
      message: 'No AI provider is configured on the server.',
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === 'payload_too_large';
    sendJson(res, tooLarge ? 413 : 400, {
      error: tooLarge ? 'payload_too_large' : 'invalid_json',
      message: 'The request could not be read.',
    });
    return;
  }

  const messages = sanitizeMessages(body.messages);
  if (!messages) {
    sendJson(res, 400, {
      error: 'invalid_messages',
      message: 'A conversation with at least one user message is required.',
    });
    return;
  }

  const system =
    typeof body.system === 'string'
      ? body.system.slice(0, MAX_SYSTEM_CHARS)
      : 'You are JARVIS, a concise, professional personal assistant.';

  let upstream;
  try {
    upstream = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.7,
        max_tokens: 700,
        messages: [{ role: 'system', content: system }, ...messages],
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    sendJson(res, timedOut ? 504 : 502, {
      error: timedOut ? 'timeout' : 'upstream',
      message: timedOut
        ? 'The AI provider did not answer in time.'
        : 'The AI provider could not be reached.',
    });
    return;
  }

  if (!upstream.ok) {
    // Provider status is mirrored so the client can show a precise message.
    const mirrored = [401, 403, 429].includes(upstream.status) ? upstream.status : 502;
    const code =
      upstream.status === 401 || upstream.status === 403
        ? 'auth'
        : upstream.status === 429
          ? 'rate'
          : 'upstream';
    console.warn(
      `[jarvis] provider ${provider.provider} responded ${upstream.status} (${code})`,
    );
    sendJson(res, mirrored, {
      error: code,
      message:
        code === 'auth'
          ? 'The AI provider rejected the configured credentials.'
          : code === 'rate'
            ? 'The AI provider is rate limiting requests.'
            : 'The AI provider returned an error.',
    });
    return;
  }

  let payload;
  try {
    payload = await upstream.json();
  } catch {
    sendJson(res, 502, { error: 'upstream', message: 'Unreadable provider response.' });
    return;
  }

  const text =
    typeof payload?.choices?.[0]?.message?.content === 'string'
      ? payload.choices[0].message.content.trim()
      : '';

  if (!text) {
    sendJson(res, 502, { error: 'empty', message: 'The AI provider returned no text.' });
    return;
  }

  sendJson(res, 200, { text, provider: provider.provider, model: provider.model });
}

/* -------------------------------------------------------------- static --- */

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

async function serveStatic(req, res, method) {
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
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'SAMEORIGIN',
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
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'SAMEORIGIN',
  });
  res.end(method === 'HEAD' ? undefined : shell);
}

const server = createServer(async (req, res) => {
  const method = req.method ?? 'GET';
  const requestUrl = (req.url ?? '/').split('?')[0];

  try {
    if (requestUrl === '/api/ai/status') {
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' });
        res.end('Method Not Allowed');
        return;
      }
      await handleStatus(res);
      return;
    }

    if (requestUrl === '/api/chat') {
      if (method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' });
        res.end('Method Not Allowed');
        return;
      }
      await handleChat(req, res);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }

    await serveStatic(req, res, method);
  } catch (error) {
    console.error('[jarvis] request failed', error instanceof Error ? error.message : error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'server', message: 'Unexpected server error.' });
    } else {
      res.end();
    }
  }
});

server.listen(port, host, () => {
  const provider = resolveProvider();
  console.log(`JARVIS Phone Edition online at http://${host}:${port}`);
  console.log(
    provider
      ? `[jarvis] AI provider: ${provider.provider} · ${provider.model}`
      : '[jarvis] AI provider: none configured — demo mode only',
  );
});
