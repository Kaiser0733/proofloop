import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { chatCompletion, StepFunError, resolveStepConfig, parseRetryAfterMs } from '../src/stepfun.js';
import { extractClaims, judgeEvidence, normalizeVerdict, normalizeTimestampValue } from '../src/judge.js';
import { generateReceipt } from '../src/receipt.js';
import { assertSafeOutDir, buildErrorVerdict } from '../src/loop.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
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

test('normalizeVerdict tolerates loose shapes without hiding failures', () => {
  const claims = [
    { id: 'C1', text: 'Login works' },
    { id: 'C2', text: 'Error shown' },
    { id: 'C3', text: 'Mobile fits' },
  ];
  const verdict = normalizeVerdict({
    overall: 'pass',
    agent_claim_contradicted: 'false',
    summary: 'mixed',
    claims: {
      C1: { verdict: 'PASS', confidence: '0.9', timestamps: '00:01, 00:03', observed: 'seen', reason: 'ok' },
      C2: { verdict: 'failed', timestamps: '5s; 7 and 00:09', fix_instruction: { bad: true } },
    },
    evidence_notes: 'single note',
  }, claims);
  assert.equal(verdict.overall, 'fail');
  assert.equal(verdict.agent_claim_contradicted, true);
  assert.equal(verdict.claims[0].verdict, 'pass');
  assert.equal(verdict.claims[0].confidence, 0.9);
  assert.deepEqual(verdict.claims[0].timestamps, ['00:01', '00:03']);
  assert.equal(verdict.claims[1].verdict, 'fail');
  assert.deepEqual(verdict.claims[1].timestamps, ['00:05', '00:07', '00:09']);
  assert.equal(verdict.claims[1].fix_instruction, '{"bad":true}');
  assert.equal(verdict.claims[2].verdict, 'unverified');
  assert.ok(verdict.claims[2].fix_instruction);
  assert.deepEqual(verdict.evidence_notes, ['single note']);
  assert.ok(verdict.normalization_notes.length >= 2);

  const okVerdict = normalizeVerdict({
    overall: 'pass', agent_claim_contradicted: 'false',
    claims: [{ id: 'C1', verdict: 'pass', timestamps: ['00:01'] }],
  }, [{ id: 'C1', text: 'only claim' }]);
  assert.equal(okVerdict.overall, 'pass');
  assert.equal(okVerdict.agent_claim_contradicted, false);

  assert.deepEqual(normalizeTimestampValue(['1:99', '60', '5']), ['02:39', '01:00', '00:05']);
  assert.equal(parseRetryAfterMs('2'), 2000);
  assert.equal(parseRetryAfterMs(''), null);
  assert.ok(parseRetryAfterMs('Wed, 21 Oct 2015 07:28:00 GMT') === 0);
});

test('buildErrorVerdict never marks claims pass and labels the stage', () => {
  const verdict = buildErrorVerdict({
    runId: 'pl-err', attemptNumber: 2, stage: 'judge', message: 'HTTP 500 boom',
    claims: [{ id: 'C1', text: 'Login works' }, { id: 'C2', text: 'Mobile fits' }],
  });
  assert.equal(verdict.overall, 'error');
  assert.equal(verdict.judge_error, true);
  assert.equal(verdict.claims.every((c) => c.verdict === 'unverified'), true);
  assert.equal(verdict.claims.every((c) => c.fix_instruction === null), true);
  assert.match(verdict.summary, /HTTP 500 boom/);
});

test('generateReceipt escapes injected HTML and omits missing video/keyframe references', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-receipt-stress-'));
  const attemptDir = path.join(tmp, 'attempt-1');
  fs.mkdirSync(path.join(attemptDir, 'screenshots'), { recursive: true });
  fs.writeFileSync(path.join(attemptDir, 'screenshots', 'ok.jpg'), 'fake-jpeg');
  fs.writeFileSync(path.join(attemptDir, 'evidence.json'), '{"schema":"proofloop.evidence.v1"}');
  const evidence = {
    schema: 'proofloop.evidence.v1',
    runId: 'pl-x',
    scenario: '<script>alert("scenario")</script>',
    startedAt: new Date().toISOString(),
    durationMs: 1000,
    video: { mode: 'frames', width: 400, height: 300, fps: 5, size: 0, durationMs: 0 },
    browser: { version: '<img src=x onerror=alert(1)>' },
    steps: [{ index: 1, id: 's1', label: '<img src=x onerror=alert(2)>', action: { type: 'click' }, tMs: 100, url: '/<script>', dom: { visibleText: 'x', horizontalOverflow: false }, error: null, result: {} }],
    keyframes: [
      { id: 'K1', stepId: 's1', label: 'Missing', tMs: 100, file: 'screenshots/missing.jpg' },
      { id: 'K2', stepId: 's1', label: 'Present <b>x</b>', tMs: 200, file: 'screenshots/ok.jpg' },
    ],
    console: [{ tMs: 100, type: 'log', text: '<script>evil()</script>' }],
    pageErrors: [],
    network: [{ tMs: 100, method: 'GET', url: '/x?token=secret', path: '/x', status: 500, ok: false, responseBody: '<script>resp</script>' }],
    deadClicks: [],
    checks: [],
    errors: [],
  };
  const verdict = {
    schema: 'proofloop.verdict.v1',
    runId: 'pl-x',
    attemptNumber: 1,
    judge: { mode: 'error', model: 'none', mock: false, error: { stage: 'judge', message: '<b>boom</b>' } },
    judge_error: true,
    error_message: '<b>boom</b>',
    overall: 'error',
    agent_claim_contradicted: false,
    summary: '<script>summary()</script>',
    claims: [
      { id: 'C1', claim: '<img src=x onerror=alert(3)>', verdict: 'unverified', confidence: 0, timestamps: ['<bad>'], observed: '<script>obs</script>', reason: '<script>reason</script>', fix_instruction: null },
      { id: 'C2', claim: 'Safe claim', verdict: 'unverified', confidence: 0, timestamps: [], observed: 'n/a', reason: 'n/a', fix_instruction: null },
    ],
    evidence_notes: ['<script>note</script>'],
  };
  const res = generateReceipt({
    attemptDir, attemptNumber: 1, runId: 'pl-x', evidence, verdict,
    claims: [{ id: 'C1', text: '<img src=x onerror=alert(3)>' }], request: '<script>request</script>', doneMessage: '<script>done</script>',
    judgeMeta: verdict.judge, fixInstruction: null,
  });
  const html = fs.readFileSync(res.htmlFile, 'utf8');
  assert.match(html, /VERIFICATION ERROR/);
  assert.doesNotMatch(html, /MOCK JUDGE/);
  for (const raw of ['<script>summary()', '<script>alert("scenario")', '<img src=x onerror=alert(3)>', '<img src=x onerror=alert(2)>', '<script>evil()', '<script>resp', '<b>boom</b>']) {
    assert.ok(!html.includes(raw), `unescaped payload present: ${raw}`);
  }
  assert.match(html, /&lt;script&gt;summary\(\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(3\)&gt;/);
  assert.match(html, /1 keyframe screenshot\(s\) were missing/);
  assert.match(html, /No video was recorded/);
  assert.doesNotMatch(html, /<video id="proof-video"/);
  assert.match(html, /assets\/screenshots\/ok\.jpg/);
  assert.doesNotMatch(html, /missing\.jpg/);
  assert.match(html, /data\/evidence\.json/);
  assert.match(html, /data\/verdict\.json/);
  assert.doesNotMatch(html, /data\/claims\.json/);
  assert.ok(fs.existsSync(path.join(res.receiptDir, 'assets', 'screenshots', 'ok.jpg')));
  assert.ok(fs.existsSync(path.join(res.receiptDir, 'data', 'verdict.json')));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('assertSafeOutDir blocks destructive --out targets', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-safe-out-'));
  const cwd = path.join(tmp, 'project');
  const scenario = path.join(cwd, 'demo', 'scenario.json');
  fs.mkdirSync(path.dirname(scenario), { recursive: true });
  fs.writeFileSync(scenario, '{}');
  assert.throws(() => assertSafeOutDir('.', cwd), /contains the current working directory/);
  assert.throws(() => assertSafeOutDir(tmp, cwd), /contains the current working directory/);
  assert.throws(() => assertSafeOutDir(path.join(cwd, 'demo'), cwd, [scenario]), /contains an input file/);
  assert.throws(() => assertSafeOutDir('/', cwd), /filesystem root/);
  const good = assertSafeOutDir(path.join(cwd, 'runs', 'proof'), cwd, [scenario]);
  assert.equal(good, path.join(cwd, 'runs', 'proof'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('chatCompletion retries 429 with Retry-After, reads reasoning_content/content parts and redacts keys', async () => {
  let calls = 0;
  const { server, url } = await startServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls += 1;
      if (calls === 1) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
        return res.end(JSON.stringify({ error: { message: 'slow down' } }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'resp_ok',
        model: 'step-5',
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: [{ type: 'text', text: '{"ok":true}' }], reasoning_content: 'thought' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }));
    });
  });
  try {
    await withEnv({ PROOFLOOP_RETRY_BASE_MS: '1' }, async () => {
      const cfg = resolveStepConfig({ apiBase: `${url}/v1`, apiKey: 'sk-test-secret', model: 'step-5' });
      const result = await chatCompletion(cfg, { model: 'step-5', messages: [{ role: 'user', content: 'hi' }] });
      assert.equal(calls, 2);
      assert.equal(result.content, '{"ok":true}');
      assert.equal(result.reasoning, 'thought');
      assert.equal(result.usage.total_tokens, 15);
    });

    // Non-retryable 500 with key echo is redacted; maxRetries 0 -> one call.
    let badCalls = 0;
    const bad = await startServer((req, res) => {
      badCalls += 1;
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('upstream echoed sk-test-secret in body');
    });
    try {
      await withEnv({ PROOFLOOP_RETRY_BASE_MS: '1' }, async () => {
        const cfg = resolveStepConfig({ apiBase: `${bad.url}/v1`, apiKey: 'sk-test-secret', model: 'step-5' });
        await assert.rejects(
          () => chatCompletion(cfg, { messages: [] }, { maxRetries: 0 }),
          (err) => err instanceof StepFunError && !err.message.includes('sk-test-secret') && err.message.includes('<redacted-api-key>'),
        );
        assert.equal(badCalls, 1);
      });
    } finally {
      await closeServer(bad.server);
    }

    // Timeout produces a clear retryable StepFunError.
    const slow = await startServer((req, res) => {
      setTimeout(() => {
        try { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}'); } catch { /* ignore */ }
      }, 400);
    });
    try {
      const cfg = resolveStepConfig({ apiBase: `${slow.url}/v1`, apiKey: 'sk-test-secret', model: 'step-5' });
      await assert.rejects(
        () => chatCompletion(cfg, { messages: [] }, { timeoutMs: 80, maxRetries: 0 }),
        (err) => err instanceof StepFunError && err.timeout === true && /timed out after 80ms/.test(err.message),
      );
    } finally {
      await closeServer(slow.server);
    }
  } finally {
    await closeServer(server);
  }
});

test('claims extraction repair records both API calls in usage and sends repair prompt', async () => {
  let calls = 0;
  const requests = [];
  const { server, url } = await startServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls += 1;
      requests.push(JSON.parse(body));
      const content = calls === 1 ? 'not json at all' : JSON.stringify({ claims: [{ id: 'C1', text: 'Login works', category: 'flow' }] });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: `resp_${calls}`, model: 'step-5',
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }));
    });
  });
  try {
    await withEnv({ PROOFLOOP_RETRY_BASE_MS: '1' }, async () => {
      const cfg = resolveStepConfig({ apiBase: `${url}/v1`, apiKey: 'test-key', model: 'step-5' });
      const usage = [];
      const res = await extractClaims({
        judgeMode: 'step-5', stepCfg: cfg, request: 'build login', doneMessage: 'login works',
        onUsage: (...args) => usage.push(args),
      });
      assert.equal(res.claims.length, 1);
      assert.equal(res.meta.repairAttempts, 1);
      assert.equal(calls, 2);
      assert.equal(usage.length, 2);
      assert.deepEqual(usage.map((u) => u[0]), ['claims', 'claims-repair']);
      assert.equal(requests[1].messages.at(-2).role, 'assistant');
      assert.match(requests[1].messages.at(-1).content, /not valid JSON/i);
    });
  } finally {
    await closeServer(server);
  }
});

test('judge repair records both calls and returns the normalized verdict', async () => {
  let calls = 0;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-judge-repair-'));
  const video = path.join(tmp, 'video.mp4');
  fs.writeFileSync(video, 'fake-video');
  const img = path.join(tmp, 'k.jpg');
  fs.writeFileSync(img, 'fake-image');
  const { server, url } = await startServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls += 1;
      const content = calls === 1
        ? 'I think it failed maybe'
        : JSON.stringify({
          overall: 'pass', agent_claim_contradicted: false, summary: 'all good',
          claims: [{ id: 'C1', claim: 'Login works', verdict: 'pass', confidence: 0.95, timestamps: ['00:02'], observed: 'dashboard', reason: 'visible', fix_instruction: null }],
          evidence_notes: [],
        });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: `resp_${calls}`, model: 'step-5',
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
      }));
    });
  });
  try {
    await withEnv({ PROOFLOOP_RETRY_BASE_MS: '1' }, async () => {
      const cfg = resolveStepConfig({ apiBase: `${url}/v1`, apiKey: 'test-key', model: 'step-5' });
      const usage = [];
      const res = await judgeEvidence({
        judgeMode: 'step-5', stepCfg: cfg, request: 'build login', doneMessage: 'login works',
        claims: [{ id: 'C1', text: 'Login works' }],
        evidence: { schema: 'proofloop.evidence.v1', runId: 'pl-x', scenario: 'demo', steps: [], console: [], pageErrors: [], network: [], deadClicks: [], checks: [], keyframes: [] },
        keyframes: [{ id: 'K1', stepId: 's1', label: 'Dashboard', tMs: 2000, file: img }],
        videoFile: video,
        onUsage: (...args) => usage.push(args),
      });
      assert.equal(res.verdict.overall, 'pass');
      assert.equal(res.verdict.claims[0].verdict, 'pass');
      assert.equal(res.meta.repairAttempts, 1);
      assert.equal(calls, 2);
      assert.equal(usage.length, 2);
      assert.deepEqual(usage.map((u) => u[0]), ['judge', 'judge-repair']);
    });
  } finally {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('CLI rejects malformed flags before touching the browser', () => {
  const cases = [
    { args: ['verify', '--max-loops', 'abc'], re: /--max-loops/ },
    { args: ['verify', '--max-loops', '0'], re: /--max-loops/ },
    { args: ['verify', '--fps'], re: /--fps/ },
    { args: ['verify', '--fps', '99'], re: /--fps/ },
    { args: ['verify', '--bridge', 'maybe'], re: /--bridge/ },
    { args: ['verify', '--video-mode', 'gif'], re: /--video-mode/ },
    { args: ['record', '--scenario'], re: /Error/ },
  ];
  for (const c of cases) {
    const res = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'proofloop.js'), ...c.args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(res.status, 1, `args ${c.args.join(' ')} exit ${res.status}`);
    assert.match(res.stderr + res.stdout, c.re);
  }
});
