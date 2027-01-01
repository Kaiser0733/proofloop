#!/usr/bin/env node
/**
 * Stress-test fixture app for ProofLoop recorder/loop tests.
 * Routes cover: delayed UI, inert (dead) button, password form, duplicate
 * Set-Cookie headers, redirects, a flaky 503-first route, query/body secret
 * redaction and a hanging API request.
 */
import http from 'node:http';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
const port = Number(arg('--port', process.env.PORT || 4311));
const flakyFails = Number(arg('--flaky-fails', 1));
let flakyRequests = 0;

const basicHtml = `<!doctype html>
<html><head><meta charset="utf-8"><title>Stress basic</title></head>
<body>
  <button id="inert" type="button">Inert</button>
  <button id="live" type="button" onclick="document.getElementById('msg').textContent='clicked'">Live</button>
  <div id="msg"></div>
  <form id="f">
    <input id="username" name="username" autocomplete="username" />
    <input id="password" name="password" type="password" autocomplete="current-password" />
    <button id="send" type="submit">Send</button>
  </form>
  <script>
    document.getElementById('f').addEventListener('submit', async (e) => {
      e.preventDefault();
      await fetch('/api/form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(new FormData(e.target)).toString(),
      });
      document.getElementById('msg').textContent = 'sent';
    });
    setTimeout(() => {
      const b = document.createElement('button');
      b.id = 'late';
      b.type = 'button';
      b.textContent = 'Late';
      b.onclick = () => { document.getElementById('msg').textContent = 'late clicked'; };
      document.body.appendChild(b);
    }, 600);
  </script>
</body></html>`;

const cookieHtml = `<!doctype html>
<html><body>
  <div id="out">loading</div>
  <script>
    fetch('/api/whoami').then((r) => r.json()).then((j) => {
      document.getElementById('out').textContent = 'cookie:' + j.cookie;
    }).catch((e) => { document.getElementById('out').textContent = 'err:' + e.message; });
  </script>
</body></html>`;

const secretHtml = `<!doctype html>
<html><body>
  <div id="out">loading</div>
  <script>
    fetch('/api/secret?token=query-secret&x=1').then((r) => r.json()).then((j) => {
      document.getElementById('out').textContent = 'secret-ok:' + j.ok;
    });
  </script>
</body></html>`;

const hangHtml = `<!doctype html>
<html><body>
  <h1 id="hang-title">Hang page</h1>
  <script>
    fetch('/api/hang').then((r) => r.text()).catch(() => {});
  </script>
</body></html>`;

const sockets = new Set();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const method = req.method || 'GET';

  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end('{"ok":true}');
  }
  if (url.pathname === '/basic') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(basicHtml);
  }
  if (url.pathname === '/flaky') {
    flakyRequests += 1;
    if (flakyRequests <= flakyFails) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html><body><h1>Busy</h1></body></html>');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<!doctype html><html><body><h1 id="ok">Flaky recovered</h1></body></html>');
  }
  if (url.pathname === '/cookie') {
    res.setHeader('Set-Cookie', ['a=1; Path=/; SameSite=Lax', 'b=2; Path=/; HttpOnly']);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(cookieHtml);
  }
  if (url.pathname === '/redirect') {
    res.writeHead(302, { Location: '/basic' });
    return res.end();
  }
  if (url.pathname === '/secret-page') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(secretHtml);
  }
  if (url.pathname === '/hang-page') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(hangHtml);
  }
  if (url.pathname === '/api/form' && method === 'POST') {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const payload = JSON.stringify({ seen: raw.length });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      res.end(payload);
    });
    return;
  }
  if (url.pathname === '/api/whoami') {
    const payload = JSON.stringify({ cookie: req.headers.cookie || '' });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
    return res.end(payload);
  }
  if (url.pathname === '/api/secret') {
    const payload = JSON.stringify({
      ok: true,
      access_token: 'secret-token-value',
      password: 'secret-password-value',
      safe: 'keep-me',
    });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
    return res.end(payload);
  }
  if (url.pathname === '/api/hang') {
    return; // deliberately never sends headers or a body
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});
server.on('connection', (socket) => {
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
});

server.listen(port, '127.0.0.1', () => console.log(`stress fixture listening on http://127.0.0.1:${port}`));

function shutdown() {
  for (const socket of sockets) {
    try { socket.destroy(); } catch { /* ignore */ }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
