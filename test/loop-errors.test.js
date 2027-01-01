import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { runVerify } from '../src/loop.js';
import { findChromeExecutable } from '../src/recorder.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_APP = path.join(ROOT, 'test', 'fixtures', 'stress-app.mjs');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
let chromePath = null;
try { chromePath = findChromeExecutable(); } catch { chromePath = null; }
const bundledCache = path.join(os.homedir(), '.cache', 'ms-playwright');
const skipBrowser = !hasFfmpeg
  ? 'ffmpeg not available'
  : (!chromePath && !fs.existsSync(bundledCache) ? 'Chromium not available' : false);

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function closeServer(server) {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

function withEnv(vars, fn) {
  const prev = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = String(v);
  }
  const restore = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') return out.finally(restore);
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function prepareRunDir() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-loop-'));
  const requestFile = path.join(tmp, 'request.md');
  const doneFile = path.join(tmp, 'done.md');
  fs.writeFileSync(requestFile, 'Build a small app.\n');
  fs.writeFileSync(doneFile, '- Login works\n');
  return { tmp, requestFile, doneFile };
}

function makeScenario(port, { start = true } = {}) {
  return {
    name: 'tiny-stress',
    app: {
      url: `http://127.0.0.1:${port}`,
      readyPath: '/api/health',
      ...(start ? {
        start: {
          command: `${JSON.stringify(process.execPath)} ${JSON.stringify(FIXTURE_APP)} --port ${port}`,
          cwd: ROOT,
          timeoutMs: 10000,
        },
      } : { start: { command: `${JSON.stringify(process.execPath)} -e "process.exit(3)"`, cwd: ROOT, timeoutMs: 5000 } }),
    },
    video: { mode: 'frames', width: 320, height: 180, fps: 5 },
    actions: [{ id: 'open', label: 'Open basic', type: 'goto', path: '/basic', settleMs: 50 }],
    mockClaims: [{ id: 'C1', text: 'Login works', category: 'flow' }],
  };
}

function writeScenario(tmp, scenario) {
  const file = path.join(tmp, 'scenario.json');
  fs.writeFileSync(file, JSON.stringify(scenario, null, 2));
  return file;
}

test('claims API failure writes run.json, usage.json and an error receipt', async () => {
  const { tmp, requestFile, doneFile } = prepareRunDir();
  let calls = 0;
  const { server, port } = await startServer((req, res) => {
    calls += 1;
    req.resume();
    req.on('end', () => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'claims upstream down' } }));
    });
  });
  try {
    await withEnv({ PROOFLOOP_RETRY_BASE_MS: '1', PROOFLOOP_CLAIMS_RETRIES: '0' }, async () => {
      const scenarioPath = writeScenario(tmp, makeScenario(port, { start: false }));
      const outDir = path.join(tmp, 'out');
      const res = await runVerify({
        scenarioPath, requestFile, doneFile, outDir, judgeMode: 'step-5',
        apiBase: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key',
        maxLoops: 2, force: true, cwd: ROOT, log: () => {},
      });
      assert.equal(res.exitCode, 1);
      assert.equal(calls, 1);
      assert.equal(res.run.overall, 'error');
      assert.equal(res.run.error.stage, 'claims');
      assert.equal(res.run.attempts.length, 0);
      assert.ok(fs.existsSync(path.join(outDir, 'run.json')));
      assert.ok(fs.existsSync(path.join(outDir, 'usage.json')));
      assert.ok(fs.existsSync(path.join(outDir, 'final-receipt', 'index.html')));
      const html = fs.readFileSync(path.join(outDir, 'final-receipt', 'index.html'), 'utf8');
      assert.match(html, /VERIFICATION ERROR/);
      assert.match(html, /claims upstream down/);
      assert.doesNotMatch(html, /MOCK JUDGE/);
      const runJson = JSON.parse(fs.readFileSync(path.join(outDir, 'run.json'), 'utf8'));
      assert.ok(runJson.finishedAt);
      assert.equal(runJson.finalReceipt, 'final-receipt/index.html');
    });
  } finally {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('recording failure (app exits) writes a fail-closed error receipt with evidence', async () => {
  const { tmp, requestFile, doneFile } = prepareRunDir();
  try {
    const port = await getFreePort();
    const scenarioPath = writeScenario(tmp, makeScenario(port, { start: false }));
    const outDir = path.join(tmp, 'out');
    const res = await runVerify({
      scenarioPath, requestFile, doneFile, outDir, judgeMode: 'mock',
      maxLoops: 2, force: true, cwd: ROOT, log: () => {},
    });
    assert.equal(res.exitCode, 1);
    assert.equal(res.run.overall, 'error');
    assert.equal(res.run.error.stage, 'recording');
    assert.match(res.run.error.message, /exited before becoming ready/);
    const attemptDir = path.join(outDir, 'attempt-1');
    assert.ok(fs.existsSync(path.join(attemptDir, 'evidence.json')));
    assert.ok(fs.existsSync(path.join(attemptDir, 'server.log')));
    const verdict = JSON.parse(fs.readFileSync(path.join(attemptDir, 'verdict.json'), 'utf8'));
    assert.equal(verdict.judge_error, true);
    assert.equal(verdict.overall, 'error');
    assert.equal(verdict.claims.every((c) => c.verdict === 'unverified'), true);
    assert.ok(fs.existsSync(path.join(attemptDir, 'receipt', 'index.html')));
    assert.ok(fs.existsSync(path.join(outDir, 'final-receipt', 'index.html')));
    const html = fs.readFileSync(path.join(outDir, 'final-receipt', 'index.html'), 'utf8');
    assert.match(html, /VERIFICATION ERROR/);
    assert.match(html, /No video was recorded/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('judge timeout writes an error verdict/receipt and exits 1 without retrying into a fix loop', { skip: skipBrowser, timeout: 120000 }, async () => {
  const { tmp, requestFile, doneFile } = prepareRunDir();
  let claimsCalls = 0;
  let judgeCalls = 0;
  let appPort;
  const { server, port } = await startServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let json = {};
      try { json = JSON.parse(body); } catch { /* ignore */ }
      const system = json.messages?.[0]?.content;
      if (typeof system === 'string' && system.includes('claim extractor')) {
        claimsCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          id: 'claims_resp', model: 'step-5',
          choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ claims: [{ id: 'C1', text: 'Login works', category: 'flow' }] }) } }],
          usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
        }));
      }
      judgeCalls += 1;
      return; // deliberately hang the judge request past the timeout
    });
  });
  try {
    appPort = await getFreePort();
    const scenarioPath = writeScenario(tmp, makeScenario(appPort));
    const outDir = path.join(tmp, 'out');
    await withEnv({
      PROOFLOOP_RETRY_BASE_MS: '1',
      PROOFLOOP_JUDGE_RETRIES: '0',
      PROOFLOOP_JUDGE_TIMEOUT_MS: '150',
    }, async () => {
      const res = await runVerify({
        scenarioPath, requestFile, doneFile, outDir, judgeMode: 'step-5',
        apiBase: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key',
        maxLoops: 3, fixCmd: 'exit 0', force: true, cwd: ROOT,
        chrome: chromePath || undefined, headless: true, log: () => {},
      });
      assert.equal(res.exitCode, 1);
      assert.equal(claimsCalls, 1);
      assert.equal(judgeCalls, 1);
      assert.equal(res.run.overall, 'error');
      assert.equal(res.run.error.stage, 'judge');
      assert.match(res.run.error.message, /timed out after 150ms/);
      assert.equal(res.run.fixLoopsUsed, 0);
      assert.equal(res.run.attempts.length, 1);
      const attemptDir = path.join(outDir, 'attempt-1');
      const verdict = JSON.parse(fs.readFileSync(path.join(attemptDir, 'verdict.json'), 'utf8'));
      assert.equal(verdict.overall, 'error');
      assert.equal(verdict.judge_error, true);
      assert.equal(verdict.claims.every((c) => c.verdict === 'unverified'), true);
      assert.ok(fs.existsSync(path.join(attemptDir, 'video.mp4')));
      assert.ok(fs.existsSync(path.join(attemptDir, 'receipt', 'index.html')));
      assert.ok(fs.existsSync(path.join(outDir, 'final-receipt', 'index.html')));
      const html = fs.readFileSync(path.join(outDir, 'final-receipt', 'index.html'), 'utf8');
      assert.match(html, /VERIFICATION ERROR/);
      assert.match(html, /timed out after 150ms/);
      assert.doesNotMatch(html, /MOCK JUDGE/);
      assert.ok(!fs.existsSync(path.join(attemptDir, 'fix-instruction.md')));
      const usage = JSON.parse(fs.readFileSync(path.join(outDir, 'usage.json'), 'utf8'));
      assert.equal(usage.calls.length, 1);
      assert.equal(usage.calls[0].call, 'claims');
    });
  } finally {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('fix command timeout stops the loop, records the error and keeps the receipt', { skip: skipBrowser, timeout: 120000 }, async () => {
  const { tmp, requestFile, doneFile } = prepareRunDir();
  try {
    const port = await getFreePort();
    const scenarioPath = writeScenario(tmp, makeScenario(port));
    const outDir = path.join(tmp, 'out');
    await withEnv({ PROOFLOOP_FIX_TIMEOUT_MS: '200' }, async () => {
      const res = await runVerify({
        scenarioPath, requestFile, doneFile, outDir, judgeMode: 'mock',
        mockOutcomes: 'fail,pass', fixCmd: 'sleep 5',
        maxLoops: 2, force: true, cwd: ROOT,
        chrome: chromePath || undefined, headless: true, log: () => {},
      });
      assert.equal(res.exitCode, 1);
      assert.equal(res.run.overall, 'fail');
      assert.equal(res.run.error.stage, 'fix');
      assert.match(res.run.error.message, /ETIMEDOUT|timed out|exit null/i);
      assert.equal(res.run.attempts.length, 1);
      assert.equal(res.run.fixLoopsUsed, 1);
      const fixLog = fs.readFileSync(path.join(outDir, 'fix-attempt-1.log'), 'utf8');
      assert.match(fixLog, /error:|ETIMEDOUT|timed out/i);
      assert.ok(fs.existsSync(path.join(outDir, 'final-receipt', 'index.html')));
      const html = fs.readFileSync(path.join(outDir, 'final-receipt', 'index.html'), 'utf8');
      assert.match(html, /MOCK JUDGE/);
      assert.match(html, /Fix instruction sent back/);
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
