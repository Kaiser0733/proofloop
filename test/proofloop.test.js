import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { extractJson, normalizeClaims, mockExtractClaims } from '../src/claims.js';
import { normalizeVerdict, mockJudge, buildFixInstruction, normalizeTimestampValue } from '../src/judge.js';
import { generateReceipt } from '../src/receipt.js';
import { parseArgs, formatMMSS, truncate } from '../src/util.js';
import { resolveStepConfig } from '../src/stepfun.js';
import { stitchFramesToMp4 } from '../src/video.js';

test('extractJson handles raw JSON, fences, and prose', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"claims":[]}\n```'), { claims: [] });
  assert.deepEqual(extractJson('Here you go:\n{"overall":"pass"}\nDone.'), { overall: 'pass' });
  assert.throws(() => extractJson('not json'));
});

test('normalizeClaims renumbers ids and dedupes', () => {
  const claims = normalizeClaims({ claims: [
    { id: 'X', text: 'First claim', category: 'Auth!' },
    { id: 'Y', text: '  First   claim ' },
    'Second claim',
  ] });
  assert.equal(claims.length, 2);
  assert.deepEqual(claims.map((c) => c.id), ['C1', 'C2']);
  assert.equal(claims[0].category, 'flow');
  assert.equal(claims[1].text, 'Second claim');
});

test('mock extractor prefers bullet claims over intro prose', () => {
  const claims = mockExtractClaims({
    doneMessage: 'Done! Login is fixed and verified end-to-end.\n\n- Valid credentials sign in.\n- Invalid credentials show an error.\n',
  });
  assert.equal(claims.length, 2);
  assert.equal(claims[0].text, 'Valid credentials sign in.');
  assert.equal(claims[1].text, 'Invalid credentials show an error.');
});

test('normalizeVerdict enforces per-claim contract and normalizes overall', () => {
  const claims = [
    { id: 'C1', text: 'Login works' },
    { id: 'C2', text: 'Invalid creds error' },
  ];
  const verdict = normalizeVerdict({
    overall: 'pass',
    claims: [
      { id: 'c1', verdict: 'passed', confidence: 1.7, timestamps: ['00:05'], observed: 'x', reason: 'y' },
      { id: 'C2', verdict: 'failed', timestamps: [12], fix_instruction: 'show error' },
    ],
  }, claims);
  assert.equal(verdict.overall, 'fail');
  assert.equal(verdict.claims[0].confidence, 1);
  assert.equal(verdict.claims[0].verdict, 'pass');
  assert.equal(verdict.claims[0].fix_instruction, null);
  assert.equal(verdict.claims[1].verdict, 'fail');
  assert.equal(verdict.claims[1].timestamps[0], '00:12');
  assert.equal(verdict.overall, 'fail');
  assert.ok(verdict.normalization_notes.length >= 1);
  assert.equal(verdict.agent_claim_contradicted, true);
});

test('normalizeVerdict marks omitted claims unverified and overall fail', () => {
  const claims = [{ id: 'C1', text: 'A' }, { id: 'C2', text: 'B' }];
  const verdict = normalizeVerdict({ overall: 'pass', claims: [{ id: 'C1', verdict: 'pass' }] }, claims);
  assert.equal(verdict.overall, 'fail');
  assert.equal(verdict.claims[1].verdict, 'unverified');
  assert.ok(verdict.claims[1].fix_instruction);
});

test('mockJudge honors failIds and returns a consistent verdict', () => {
  const claims = [{ id: 'C1', text: 'A' }, { id: 'C2', text: 'B' }];
  const v = mockJudge({ claims, outcome: 'fail', failIds: ['C1'] });
  assert.equal(v.overall, 'fail');
  assert.equal(v.claims.find((c) => c.id === 'C1').verdict, 'fail');
  assert.equal(v.claims.find((c) => c.id === 'C2').verdict, 'pass');
});

test('normalizeTimestampValue formats seconds, ms and MM:SS', () => {
  assert.deepEqual(normalizeTimestampValue(['0:7', '00:12', 5, '1500ms']), ['00:07', '00:12', '00:05', '00:02']);
});

test('buildFixInstruction includes failed claims and loop policy', () => {
  const verdict = mockJudge({
    claims: [{ id: 'C1', text: 'Login works' }],
    outcome: 'fail',
    failIds: ['C1'],
  });
  verdict.mock = false;
  const fix = buildFixInstruction({
    runId: 'pl-test', attemptNumber: 1, request: 'Fix login', doneMessage: 'Done',
    claims: [{ id: 'C1', text: 'Login works' }], verdict, maxLoops: 3,
  });
  assert.match(fix.markdown, /### C1 — FAIL/);
  assert.match(fix.markdown, /Required fix:/);
  assert.match(fix.markdown, /maximum of 3 verification attempts total/);
  assert.equal(fix.structured.maxLoops, 3);
  assert.equal(fix.structured.maxFixLoops, 2);
  assert.equal(fix.structured.failedClaims.length, 1);
});

test('parseArgs and helpers', () => {
  const { opts, positional } = parseArgs(['verify', '--scenario', 'a.json', '--force', '--fps=8', '--bridge', 'on'], new Set(['force']));
  assert.equal(positional[0], 'verify');
  assert.equal(opts.scenario, 'a.json');
  assert.equal(opts.force, true);
  assert.equal(opts.fps, '8');
  assert.equal(opts.bridge, 'on');
  assert.equal(formatMMSS(67000), '01:07');
  assert.match(truncate('abcdef', 3), /^abc…/);
});

test('resolveStepConfig defaults and never embeds a key', () => {
  const cfg = resolveStepConfig({});
  assert.equal(cfg.apiBase, 'https://api.stepfun.ai/v1');
  assert.equal(cfg.model, 'step-5');
  assert.equal(typeof cfg.apiKey, 'string');
  const custom = resolveStepConfig({ apiBase: 'http://127.0.0.1:9999/v1/', apiKey: 'test-key', model: 'step-5' });
  assert.equal(custom.apiBase, 'http://127.0.0.1:9999/v1');
  assert.equal(custom.apiKey, 'test-key');
});

test('stitchFramesToMp4 produces CFR video matching requested duration', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-video-'));
  const frames = [];
  for (let i = 0; i < 2; i++) {
    const file = path.join(tmp, `cap_${i}.jpg`);
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${i ? 'blue' : 'red'}:s=160x90:d=0.1`, '-frames:v', '1', file];
    assert.equal(spawnSync('ffmpeg', args).status, 0);
    frames.push({ file, tMs: i === 0 ? 0 : 900 });
  }
  const outFile = path.join(tmp, 'video.mp4');
  const info = await stitchFramesToMp4({ frames, outFile, width: 160, height: 90, fps: 10, durationMs: 1500 });
  assert.ok(fs.existsSync(outFile));
  assert.ok(Math.abs(info.durationMs - 1500) <= 100, `duration ${info.durationMs}`);
});

test('generateReceipt creates static page with video, claims, timestamps and mock banner', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-receipt-'));
  const attemptDir = path.join(tmp, 'attempt-1');
  fs.mkdirSync(path.join(attemptDir, 'screenshots'), { recursive: true });
  fs.writeFileSync(path.join(attemptDir, 'video.mp4'), 'fake');
  fs.writeFileSync(path.join(attemptDir, 'screenshots', '01.jpg'), 'fake');
  const evidence = {
    scenario: 'demo', startedAt: new Date().toISOString(), durationMs: 12000,
    video: { mode: 'frames+ffmpeg', width: 1280, height: 720, fps: 10, size: 2048, durationMs: 12000 },
    browser: { version: 'test' }, steps: [], keyframes: [{ id: 'K1', stepId: 's1', label: 'Open', tMs: 1000, file: 'screenshots/01.jpg' }],
    console: [], pageErrors: [], network: [], deadClicks: [], checks: [],
  };
  const verdict = mockJudge({ claims: [{ id: 'C1', text: 'Login works' }], outcome: 'fail', failIds: ['C1'] });
  verdict.mock = true;
  const res = generateReceipt({
    attemptDir, attemptNumber: 1, runId: 'pl-x', evidence, verdict: { ...verdict, mock: true },
    claims: [{ id: 'C1', text: 'Login works' }], request: 'Fix login', doneMessage: 'Done',
    judgeMeta: { mock: true, model: 'mock' }, fixInstruction: '# fix',
  });
  const html = fs.readFileSync(res.htmlFile, 'utf8');
  assert.match(html, /MOCK JUDGE/);
  assert.match(html, /Done is a claim, video is proof/);
  assert.match(html, /data-seek="0"/);
  assert.ok(fs.existsSync(path.join(res.receiptDir, 'assets', 'video.mp4')));
  assert.ok(fs.existsSync(path.join(res.receiptDir, 'assets', 'screenshots', '01.jpg')));
  assert.ok(fs.existsSync(path.join(res.receiptDir, 'data', 'verdict.json')));
});
