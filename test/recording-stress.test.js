import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordAttempt, findChromeExecutable, loadScenario } from '../src/recorder.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_APP = path.join(ROOT, 'test', 'fixtures', 'stress-app.mjs');

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
let chromePath = null;
try { chromePath = findChromeExecutable(); } catch { chromePath = null; }
const bundledCache = path.join(os.homedir(), '.cache', 'ms-playwright');
const skipReason = !hasFfmpeg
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

test('recorder stress: delayed UI, dead clicks, flaky 503 retry, bridge cookies/redirects, secret redaction and hung-request timeout', { skip: skipReason, timeout: 120000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-stress-rec-'));
  const port = await getFreePort();
  const scenario = {
    name: 'stress-fixture',
    app: {
      url: `http://127.0.0.1:${port}`,
      readyPath: '/api/health',
      start: {
        command: `${JSON.stringify(process.execPath)} ${JSON.stringify(FIXTURE_APP)} --port ${port} --flaky-fails 1`,
        cwd: ROOT,
        timeoutMs: 10000,
      },
    },
    video: { mode: 'frames', width: 400, height: 260, fps: 5 },
    actions: [
      { id: 'open', label: 'Open basic', type: 'goto', path: '/basic', checkpoint: 'open', settleMs: 20 },
      { id: 'late', label: 'Click delayed button', type: 'click', selector: '#late', settleMs: 100 },
      { id: 'dead', label: 'Click inert button', type: 'click', selector: '#inert', settleMs: 50 },
      { id: 'fill-pass', label: 'Fill password', type: 'fill', selector: '#password', value: 'TopSecret123', delayMs: 0 },
      { id: 'submit', label: 'Submit form', type: 'click', selector: '#send', settleMs: 300 },
      { id: 'optional-missing', label: 'Optional absent click', type: 'click', selector: '#does-not-exist', optional: true },
      { id: 'wait-missing', label: 'Wait for absent element', type: 'waitFor', selector: '#never', timeoutMs: 120 },
      { id: 'shot', label: 'Explicit screenshot action', type: 'screenshot', name: 'extra-shot' },
      { id: 'flaky', label: 'Open flaky route', type: 'goto', path: '/flaky', settleMs: 50 },
      { id: 'cookie', label: 'Open cookie route', type: 'goto', path: '/cookie', settleMs: 450 },
      { id: 'redirect', label: 'Open redirecting route', type: 'goto', path: '/redirect', settleMs: 100 },
      { id: 'secret', label: 'Open secret route', type: 'goto', path: '/secret-page?token=query-secret&x=1', settleMs: 450 },
      { id: 'hang', label: 'Open page with hanging API', type: 'goto', path: '/hang-page', settleMs: 250 },
    ],
  };
  const scenarioPath = path.join(tmp, 'scenario.json');
  fs.writeFileSync(scenarioPath, JSON.stringify(scenario, null, 2));
  const outDir = path.join(tmp, 'out');
  try {
    const { scenario: loaded, scenarioPath: absScenario } = loadScenario(scenarioPath);
    const { evidence } = await recordAttempt({
      scenario: loaded,
      scenarioPath: absScenario,
      outDir,
      cwd: ROOT,
      options: { videoMode: 'frames', chrome: chromePath || undefined, headless: true },
      log: () => {},
    });
    const byId = Object.fromEntries(evidence.steps.map((s) => [s.id, s]));

    // Delayed button must be waited for (not an immediate visibility failure).
    assert.equal(byId.late.error, null);
    assert.equal(byId.late.result.clicked, true);
    assert.match(byId.late.dom.visibleText, /late clicked/);

    // Inert button must be detected as a dead click (overlay/caret mutations ignored).
    assert.equal(byId.dead.error, null);
    assert.equal(byId.dead.result.deadClick, true);
    assert.equal(byId.dead.result.mutations, 0);
    assert.deepEqual(evidence.deadClicks.map((d) => d.stepId), ['dead']);

    // Password input masked even without explicit mask:true, and form body redacted.
    assert.equal(byId['fill-pass'].action.masked, true);
    assert.equal(byId['fill-pass'].action.value, '••••••••');
    const serialized = JSON.stringify(evidence);
    assert.ok(!serialized.includes('TopSecret123'), 'password value leaked into evidence');
    assert.ok(!serialized.includes('query-secret'), 'query secret leaked into evidence');
    const formRequest = evidence.network.find((n) => n.path === '/api/form');
    assert.ok(formRequest);
    assert.match(formRequest.requestBody, /redacted/);
    assert.ok(!formRequest.requestBody.includes('TopSecret123'));

    // Optional click / waitFor timeout / screenshot action edge cases.
    assert.equal(byId['optional-missing'].result.skipped, true);
    assert.equal(byId['wait-missing'].result.matched, false);
    assert.match(byId.shot.screenshot, /screenshots\/extra-shot\.jpg$/);
    assert.ok(fs.existsSync(path.join(outDir, byId.shot.screenshot)));

    // Flaky navigation retried once on HTTP 503 and succeeded.
    assert.equal(byId.flaky.result.status, 200);
    assert.equal(byId.flaky.result.attempts, 2);
    assert.deepEqual(byId.flaky.result.statuses, [503, 200]);
    assert.match(byId.flaky.dom.visibleText, /Flaky recovered/);

    // Duplicate Set-Cookie headers survived the loopback bridge.
    assert.equal(byId.cookie.result.status, 200);
    assert.match(byId.cookie.dom.visibleText, /cookie:a=1; b=2/);

    // Client-side redirect kept the browser on the final URL.
    assert.equal(byId.redirect.result.status, 200);
    assert.match(byId.redirect.url, /\/basic$/);
    assert.match(byId.redirect.dom.visibleText, /Inert/);

    // Sensitive query parameters and JSON response fields are redacted.
    const secretNet = evidence.network.find((n) => n.path === '/api/secret');
    assert.ok(secretNet);
    assert.ok(!secretNet.url.includes('query-secret'));
    assert.match(secretNet.url, /redacted/);
    assert.ok(!secretNet.responseBody.includes('secret-token-value'));
    assert.ok(!secretNet.responseBody.includes('secret-password-value'));
    assert.match(secretNet.responseBody, /keep-me/);
    const secretStep = byId.secret;
    assert.equal(secretStep.result.status, 200);
    assert.match(secretStep.dom.visibleText, /secret-ok:true/);

    // A hanging API request is finalized as a timeout rather than left pending.
    const hangNet = evidence.network.find((n) => n.path === '/api/hang');
    assert.ok(hangNet);
    assert.equal(hangNet.timedOut, true);
    assert.equal(hangNet.ok, false);
    assert.match(hangNet.failure, /timeout/);

    // Video was still assembled with a real H.264 duration.
    assert.ok(fs.statSync(path.join(outDir, 'video.mp4')).size > 0);
    assert.equal(evidence.video.mode, 'frames+ffmpeg');
    assert.ok(evidence.video.durationMs > 500, `duration ${evidence.video.durationMs}`);
    assert.ok(evidence.keyframes.length >= 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
