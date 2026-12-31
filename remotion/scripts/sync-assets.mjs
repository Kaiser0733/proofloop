// Copies the REAL ProofLoop run artifacts into the Remotion project and builds
// src/generated/run-data.json straight from the committed Step 5 run files.
// No mock data, no invented numbers: every value comes from runs/demo/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const demo = path.join(root, 'runs', 'demo');
const pub = path.join(here, '..', 'public', 'artifacts');
const gen = path.join(here, '..', 'src', 'generated');
fs.mkdirSync(pub, { recursive: true });
fs.mkdirSync(gen, { recursive: true });

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

for (const n of [1, 2]) {
  const src = path.join(demo, `attempt-${n}`, 'video.mp4');
  fs.copyFileSync(src, path.join(pub, `attempt-${n}.mp4`));
  const shots = path.join(pub, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const shotDir = path.join(demo, `attempt-${n}`, 'screenshots');
  for (const f of fs.readdirSync(shotDir)) {
    if (f.endsWith('.jpg')) fs.copyFileSync(path.join(shotDir, f), path.join(shots, `a${n}-${f}`));
  }
}

const run = readJson(path.join(demo, 'run.json'));
const attempts = [1, 2].map((n) => {
  const dir = path.join(demo, `attempt-${n}`);
  const verdict = readJson(path.join(dir, 'verdict.json'));
  const evidence = readJson(path.join(dir, 'evidence.json'));
  const claims = readJson(path.join(dir, 'claims.json'));
  const fixJsonPath = path.join(dir, 'fix-instruction.json');
  const fixJson = fs.existsSync(fixJsonPath) ? readJson(fixJsonPath) : null;
  const runAttempt = run.attempts.find((a) => a.attempt === n);

  const claimText = new Map(claims.claims.map((c) => [c.id, c.text]));
  const fixById = new Map((fixJson?.failedClaims || []).map((c) => [c.id, c]));
  const consoleErrors = (evidence.console || []).filter((c) => c.type === 'error');
  const loginPosts = (evidence.network || []).filter((n) => n.path === '/api/login');

  return {
    attempt: n,
    overall: verdict.overall,
    mock: verdict.judge.mock,
    judgeModel: verdict.judge.model,
    judgeLatencyMs: verdict.judge.latencyMs,
    judgeApiLatencyMs: verdict.judge.apiLatencyMs,
    agentClaimContradicted: verdict.agent_claim_contradicted,
    summary: verdict.summary,
    counts: {
      pass: runAttempt.passCount,
      fail: runAttempt.failCount,
      unverified: runAttempt.unverifiedCount,
      total: verdict.claims.length,
    },
    recording: {
      durationMs: evidence.durationMs,
      videoDurationMs: evidence.video.durationMs,
      fps: evidence.video.fps,
      width: evidence.video.width,
      height: evidence.video.height,
      steps: evidence.steps.length,
      keyframes: (evidence.keyframes || []).length,
      frameFailures: evidence.video.frameFailures,
    },
    claims: verdict.claims.map((c) => ({
      id: c.id,
      verdict: c.verdict,
      confidence: c.confidence,
      timestamps: c.timestamps,
      claim: claimText.get(c.id) || c.claim,
      observed: c.observed,
      reason: c.reason,
      fixInstruction: c.fix_instruction || fixById.get(c.id)?.fix_instruction || null,
    })),
    evidence: {
      validSubmit: (() => {
        const s = evidence.steps.find((x) => x.id === 'valid-submit');
        return s ? { tMs: s.tMs, endedAtMs: s.endedAtMs, label: s.label } : null;
      })(),
      loginPosts: loginPosts.map((p) => ({
        tMs: p.tMs,
        method: p.method,
        path: p.path,
        status: p.status,
        responseBody: p.responseBody,
      })),
      consoleErrors: consoleErrors.map((c) => ({ tMs: c.tMs, text: c.text })),
      consoleErrorCount: consoleErrors.length,
      pageErrorCount: (evidence.pageErrors || []).length,
      deadClickCount: (evidence.deadClicks || []).length,
      checks: evidence.checks || [],
    },
    doneMessage: fs.readFileSync(path.join(dir, 'done.md'), 'utf8'),
    fixInstructionMd: fs.existsSync(path.join(dir, 'fix-instruction.md'))
      ? fs.readFileSync(path.join(dir, 'fix-instruction.md'), 'utf8')
      : null,
  };
});

const out = {
  runId: run.runId,
  createdAt: run.createdAt,
  finishedAt: run.finishedAt,
  scenario: run.scenario,
  scenarioPath: run.scenarioPath,
  judge: run.judge,
  maxLoops: run.maxLoops,
  appUrl: attempts.length ? readJson(path.join(demo, 'attempt-1', 'evidence.json')).appUrl : '',
  attempts,
};

fs.writeFileSync(path.join(gen, 'run-data.json'), JSON.stringify(out, null, 2) + '\n');
console.log('synced real artifacts →', path.relative(root, pub), 'and', path.relative(root, path.join(gen, 'run-data.json')));
