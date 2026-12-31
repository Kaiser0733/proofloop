#!/usr/bin/env node
/**
 * Ledgerly demo app — a small expense-tracking web app used as ProofLoop's
 * proof target. It has a realistic login bug in the `broken` variant:
 * POST /api/login mints a session token server-side but omits `token` from
 * the JSON response, so the browser cannot establish a session even though
 * the agent's "done" message claims the login flow was fixed.
 *
 * Variant selection (read at startup):
 *   1. contents of demo/app/.variant ("broken" or "fixed") if the file exists
 *   2. LEDGERLY_VARIANT env var
 *   3. default: "broken"
 *
 * `fixed` returns the token in the login response so the browser reaches
 * /dashboard and the session survives refresh.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const VARIANT_FILE = path.join(__dirname, '.variant');

function readArg(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && process.argv[idx + 1] !== undefined) return process.argv[idx + 1];
  return fallback;
}

function resolveVariant() {
  try {
    const v = fs.readFileSync(VARIANT_FILE, 'utf8').trim().toLowerCase();
    if (v === 'broken' || v === 'fixed') return v;
  } catch { /* no variant file */ }
  const env = String(process.env.LEDGERLY_VARIANT || 'broken').trim().toLowerCase();
  return env === 'fixed' ? 'fixed' : 'broken';
}

const PORT = Number(readArg('--port', process.env.PORT || 4173));
const HOST = readArg('--host', process.env.HOST || '127.0.0.1');
const variant = resolveVariant();

const USERS = [
  {
    email: 'demo@ledgerly.test',
    password: 'ledger123',
    name: 'Demo User',
    plan: 'Pro',
    balance: 4250.0,
    currency: 'USD',
    transactions: [
      { date: '2026-12-29', merchant: 'Northwind Cloud', category: 'Software', amount: -89.0 },
      { date: '2026-12-28', merchant: 'Acme Co. payout', category: 'Income', amount: 5200.0 },
      { date: '2026-12-27', merchant: 'Blue Bottle Coffee', category: 'Meals', amount: -18.5 },
      { date: '2026-12-26', merchant: 'Metro Transit', category: 'Travel', amount: -42.0 },
    ],
  },
  {
    email: 'alex@ledgerly.test',
    password: 'sunshine42',
    name: 'Alex Rivera',
    plan: 'Starter',
    balance: 1180.25,
    currency: 'USD',
    transactions: [
      { date: '2026-12-29', merchant: 'Paper Supply', category: 'Office', amount: -64.2 },
      { date: '2026-12-24', merchant: 'Consulting invoice', category: 'Income', amount: 1500.0 },
    ],
  },
];

/** token -> email */
const sessions = new Map();

function makeToken(user) {
  const payload = Buffer.from(JSON.stringify({ sub: user.email, iat: Date.now() })).toString('base64url');
  return `pl.${payload}.${crypto.randomBytes(12).toString('hex')}`;
}

function publicUser(user) {
  return { email: user.email, name: user.name, plan: user.plan };
}

function publicAccount(user) {
  return {
    balance: user.balance,
    currency: user.currency,
    plan: user.plan,
    transactions: user.transactions,
  };
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendFile(res, file, contentType) {
  try {
    const data = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'Content-Length': data.length,
    });
    res.end(data);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
  }
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > limit) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const method = req.method || 'GET';
  const pathname = url.pathname;
  const started = Date.now();
  const logLine = (status) => console.log(`[ledgerly] ${method} ${pathname} -> ${status} (${Date.now() - started}ms)`);

  try {
    if (method === 'GET' && pathname === '/api/health') {
      logLine(200);
      return sendJson(res, 200, { ok: true, service: 'ledgerly', variant });
    }

    if (method === 'POST' && pathname === '/api/login') {
      const raw = await readBody(req);
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { return sendJson(res, 400, { error: 'Invalid JSON body.' }); }
      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      if (!email || !password) {
        logLine(400);
        return sendJson(res, 400, { error: 'Email and password are required.' });
      }
      const user = USERS.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (!user || user.password !== password) {
        logLine(401);
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const token = makeToken(user);
      sessions.set(token, user.email);

      if (variant === 'broken') {
        // BUG (broken demo variant): the token is minted and stored server-side,
        // but this response omits `token`. The browser then throws while reading
        // data.token.split('.')[1] and shows "Something went wrong."
        logLine(200);
        return sendJson(res, 200, { ok: true, user: publicUser(user) });
      }

      // FIXED variant: return the session token so the browser can store it.
      logLine(200);
      return sendJson(res, 200, { ok: true, token, user: publicUser(user) });
    }

    if (method === 'GET' && pathname === '/api/me') {
      const token = bearerToken(req);
      const email = token ? sessions.get(token) : null;
      if (!email) {
        logLine(401);
        return sendJson(res, 401, { error: 'Not signed in.' });
      }
      const user = USERS.find((u) => u.email === email);
      if (!user) {
        logLine(401);
        return sendJson(res, 401, { error: 'Not signed in.' });
      }
      logLine(200);
      return sendJson(res, 200, { user: publicUser(user), account: publicAccount(user) });
    }

    if (method === 'POST' && pathname === '/api/logout') {
      const token = bearerToken(req);
      if (token) sessions.delete(token);
      logLine(200);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && (pathname === '/' || pathname === '/login')) {
      logLine(200);
      return sendFile(res, path.join(PUBLIC_DIR, 'login.html'), MIME['.html']);
    }
    if (method === 'GET' && pathname === '/dashboard') {
      logLine(200);
      return sendFile(res, path.join(PUBLIC_DIR, 'dashboard.html'), MIME['.html']);
    }
    if (method === 'GET') {
      const safe = pathname.replace(/^\/+/, '');
      if (safe && !safe.includes('..') && !safe.includes('/')) {
        const file = path.join(PUBLIC_DIR, safe);
        if (fs.existsSync(file) && fs.statSync(file).isFile()) {
          logLine(200);
          return sendFile(res, file, MIME[path.extname(file)] || 'application/octet-stream');
        }
      }
    }

    if (pathname.startsWith('/api/')) {
      logLine(404);
      return sendJson(res, 404, { error: 'Not found' });
    }
    logLine(404);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  } catch (err) {
    console.error('[ledgerly] unhandled error:', err?.message || err);
    logLine(500);
    if (!res.headersSent) return sendJson(res, 500, { error: 'Internal Server Error' });
    try { res.end(); } catch { /* ignore */ }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[ledgerly] listening on http://${HOST}:${PORT} variant=${variant}`);
});

function shutdown() {
  console.log('[ledgerly] shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
