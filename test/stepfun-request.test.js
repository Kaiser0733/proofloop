import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chatCompletion } from '../src/stepfun.js';
import { extractClaims, judgeEvidence, buildJudgeMessages } from '../src/judge.js';
import { resolveStepConfig } from '../src/stepfun.js';

test('buildJudgeMessages places video before text and includes keyframes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-judge-'));
  const video = path.join(tmp, 'video.mp4');
  fs.writeFileSync(video, 'fake-video-bytes');
  const img = path.join(tmp, 'k.jpg');
  fs.writeFileSync(img, 'fake-image-bytes');
  const msgs = buildJudgeMessages({
    request: 'Fix login', doneMessage: 'Done: login works',
    claims: [{ id: 'C1', text: 'Login works' }],
    evidence: { schema: 'proofloop.evidence.v1', runId: 'pl-x', scenario: 'demo', steps: [], console: [], pageErrors: [], network: [], deadClicks: [], checks: [], keyframes: [] },
    keyframes: [{ id: 'K1', stepId: 's1', label: 'Dashboard', tMs: 12000, file: img }],
    videoFile: video,
  });
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs[1].role, 'user');
  assert.equal(msgs[1].content[0].type, 'video_url');
  assert.match(msgs[1].content[0].video_url.url, /^data:video\/mp4;base64,/);
  assert.equal(msgs[1].content[1].type, 'text');
  assert.match(msgs[1].content[1].text, /ORIGINAL USER REQUEST/);
  assert.equal(msgs[1].content[3].type, 'image_url');
  assert.match(msgs[1].content[3].image_url.url, /^data:image\/jpeg;base64,/);
});

test('extractClaims and judgeEvidence send documented StepFun request shape and parse verdicts', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-judge-'));
  const video = path.join(tmp, 'video.mp4');
  fs.writeFileSync(video, 'fake-video-bytes');
  const img = path.join(tmp, 'k.jpg');
  fs.writeFileSync(img, 'fake-image-bytes');
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const json = JSON.parse(body);
      requests.push({ url: req.url, headers: req.headers, body: json });
      let content;
      if (req.url.endsWith('/chat/completions') && json.messages?.[0]?.content?.includes('claim extractor')) {
        content = JSON.stringify({ claims: [{ id: 'C1', text: 'Login works', category: 'flow' }] });
      } else {
        content = JSON.stringify({
          overall: 'fail', agent_claim_contradicted: true, summary: 'Login did not land on dashboard.',
          claims: [{ id: 'C1', claim: 'Login works', verdict: 'fail', confidence: 0.95, timestamps: ['00:05'], observed: 'Stayed on login with toast', reason: 'No dashboard', fix_instruction: 'Return session token' }],
          evidence_notes: ['saw toast'],
        });
      }
      const payload = JSON.stringify({
        id: 'resp_test', model: json.model,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content, reasoning: 'brief reasoning' } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(payload);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const cfg = resolveStepConfig({ apiBase: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key', model: 'step-5' });
  try {
    const claimsRes = await extractClaims({ judgeMode: 'step-5', stepCfg: cfg, request: 'Fix login', doneMessage: 'Done: login works' });
    assert.equal(claimsRes.claims.length, 1);
    assert.equal(claimsRes.claims[0].id, 'C1');
    assert.equal(claimsRes.meta.model, 'step-5');

    const judgeRes = await judgeEvidence({
      judgeMode: 'step-5', stepCfg: cfg, request: 'Fix login', doneMessage: 'Done: login works',
      claims: claimsRes.claims,
      evidence: { schema: 'proofloop.evidence.v1', runId: 'pl-x', scenario: 'demo', steps: [], console: [], pageErrors: [], network: [], deadClicks: [], checks: [], keyframes: [] },
      keyframes: [{ id: 'K1', stepId: 's1', label: 'Login', tMs: 5000, file: img }],
      videoFile: video,
    });
    assert.equal(judgeRes.verdict.overall, 'fail');
    assert.equal(judgeRes.verdict.claims[0].verdict, 'fail');
    assert.equal(judgeRes.verdict.claims[0].timestamps[0], '00:05');
    assert.equal(judgeRes.verdict.claims[0].fix_instruction, 'Return session token');
    assert.equal(judgeRes.meta.usage.total_tokens, 150);

    assert.equal(requests.length, 2);
    for (const r of requests) {
      assert.equal(r.url, '/v1/chat/completions');
      assert.equal(r.headers.authorization, 'Bearer test-key');
      assert.equal(r.body.model, 'step-5');
      assert.deepEqual(r.body.response_format, { type: 'json_object' });
    }
    assert.equal(requests[0].body.reasoning_effort, 'low');
    assert.equal(requests[1].body.reasoning_effort, 'medium');
    assert.equal(requests[1].body.messages[1].content[0].type, 'video_url');
    assert.ok(requests[1].body.max_tokens >= 8192);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
