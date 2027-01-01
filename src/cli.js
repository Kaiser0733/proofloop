import { parseArgs } from './util.js';
import { runVerify, runRecordOnly, regenerateReceiptForAttempt } from './loop.js';

const VERSION = '0.1.0';

const BOOLEAN_FLAGS = new Set([
  'help', 'version', 'force', 'keep-frames', 'headed', 'quiet',
]);

const HELP = `ProofLoop ${VERSION} — Done is a claim, video is proof.

Usage:
  proofloop verify --scenario <file> --request-file <file> --done-file <file> [options]
  proofloop record --scenario <file> [--out <dir>] [options]
  proofloop receipt --attempt <attempt-dir>
  proofloop --help | --version

verify options:
  --scenario <file>       Walkthrough scenario JSON (actions, app start command, video settings)
  --request-file <file>   Original user request text
  --done-file <file>      Coding agent's "done" message containing the claims to verify
  --out <dir>             Output directory (default: runs/<timestamp>-<scenario>)
  --force                 Overwrite a non-empty --out directory
  --judge <mode>          step-5 (default, uses STEP_API_KEY) or mock (offline plumbing tests only)
  --model <id>            Step model id (default: step-5 or PROOFLOOP_MODEL)
  --api-base <url>        StepFun API base (default: https://api.stepfun.ai/v1 or STEP_API_BASE)
  --max-loops <n>         Max total verification attempts incl. fix loops (default: 3 = initial + up to 2 fix loops)
  --fix-cmd <cmd>         Shell command standing in for the coding agent; receives PROOFLOOP_FIX_FILE,
                          PROOFLOOP_ATTEMPT, PROOFLOOP_RUN_DIR. Runs after a failed verdict.
  --mock-outcomes <list>  Comma list for --judge mock: pass,fail,unverified (one per attempt)
  --mock-fail-claims <ids> Comma list of claim ids to fail in mock mode (default: first claim)
  --video-mode <mode>     frames (default: frame capture + ffmpeg stitch to MP4) or native (Playwright recordVideo)
  --fps <n>               Frame capture fps for frames mode (default: scenario video.fps or 10)
  --chrome <path>         Chromium executable path (default: auto-detect; PROOFLOOP_CHROME_PATH also works)
  --headed                Run Chromium headed instead of headless
  --bridge <on|off>       Force local loopback bridge on/off (default: on for localhost/127.0.0.1 apps)
  --keep-frames           Keep captured JPEG frames instead of deleting them after video assembly

record options: --scenario, --out, --video-mode, --fps, --chrome, --headed, --bridge, --keep-frames
receipt options: --attempt <attempt-dir> (regenerates <attempt-dir>/receipt from saved artifacts)

Environment:
  STEP_API_KEY            Required for --judge step-5 (users supply their own key; never hardcoded)
  STEP_API_BASE           Optional API base (default https://api.stepfun.ai/v1)
  PROOFLOOP_MODEL         Optional model id override (default step-5)
  PROOFLOOP_CHROME_PATH   Optional Chromium executable
  PROOFLOOP_JUDGE_EFFORT  Optional Step 5 judge reasoning effort (default medium)
  PROOFLOOP_CLAIMS_EFFORT Optional Step 5 claims effort (default low)
  PROOFLOOP_JUDGE_TIMEOUT_MS / PROOFLOOP_CLAIMS_TIMEOUT_MS  API call timeouts (defaults 420000 / 300000)
  PROOFLOOP_JUDGE_RETRIES / PROOFLOOP_CLAIMS_RETRIES         Transient API retries (default 2)
  PROOFLOOP_RETRY_BASE_MS   Base backoff for retryable API/network errors (default 1500)
  PROOFLOOP_FIX_TIMEOUT_MS  Fix command timeout (default 600000)
  PROOFLOOP_BRIDGE_TIMEOUT_MS  Loopback bridge request timeout (default 60000)
  PROOFLOOP_FFMPEG_TIMEOUT_MS  ffmpeg stitch/convert timeout (default 300000)

Exit codes: 0 = pass, 2 = fail / max attempts reached, 1 = usage/runtime error (including a
failed fix command; recording/judge/claims errors write a fail-closed error verdict, receipt and
exit 1 without accepting any claim).

Examples:
  proofloop verify --scenario demo/scenarios/broken-login.json \\
    --request-file demo/scenarios/request.md --done-file demo/scenarios/done-broken.md \\
    --judge step-5 --max-loops 3 --fix-cmd "node demo/apply-fix.js" --out runs/demo --force

  # Offline plumbing test (no credits, clearly labeled MOCK):
  proofloop verify --scenario demo/scenarios/broken-login.json \\
    --request-file demo/scenarios/request.md --done-file demo/scenarios/done-broken.md \\
    --judge mock --mock-outcomes fail,pass --fix-cmd "node demo/apply-fix.js" --out runs/mock-demo --force
`;

function printUsage() {
  process.stdout.write(HELP + '\n');
}

function parseNumericFlag(name, raw, { fallback, min = -Infinity, max = Infinity, integer = false }) {
  if (raw === undefined) return fallback;
  if (raw === true || raw === null || String(raw).trim() === '') {
    throw new Error(`--${name} requires a numeric value`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    const range = Number.isFinite(min) && Number.isFinite(max)
      ? ` between ${min} and ${max}`
      : Number.isFinite(min) ? ` >= ${min}` : '';
    throw new Error(`--${name} must be ${integer ? 'an integer' : 'a number'}${range}, got "${raw}"`);
  }
  return n;
}

function parseBridgeFlag(raw) {
  if (raw === undefined) return null;
  if (raw === true || raw === 'on' || raw === 'true') return true;
  if (raw === false || raw === 'off' || raw === 'false') return false;
  throw new Error(`--bridge must be "on" or "off", got "${raw}"`);
}

export async function main(argv = process.argv.slice(2)) {
  const { opts, positional } = parseArgs(argv, BOOLEAN_FLAGS);
  if (opts.help || opts.h || positional[0] === 'help') {
    printUsage();
    return 0;
  }
  if (opts.version || positional[0] === 'version') {
    process.stdout.write(VERSION + '\n');
    return 0;
  }
  const command = positional[0];
  if (!command) {
    printUsage();
    return 1;
  }

  const log = opts.quiet ? () => {} : (...args) => console.log(...args);
  const common = {
    cwd: process.cwd(),
    log,
  };

  try {
    if (command === 'verify') {
      const videoMode = opts['video-mode'] || null;
      if (videoMode && !['frames', 'native'].includes(videoMode)) {
        throw new Error(`--video-mode must be "frames" or "native", got "${videoMode}"`);
      }
      const result = await runVerify({
        ...common,
        scenarioPath: opts.scenario,
        requestFile: opts['request-file'] || opts.request,
        doneFile: opts['done-file'] || opts.done,
        outDir: opts.out,
        judgeMode: opts.judge || 'step-5',
        model: opts.model,
        apiBase: opts['api-base'],
        apiKey: opts['api-key'],
        maxLoops: parseNumericFlag('max-loops', opts['max-loops'], { fallback: 3, min: 1, max: 10, integer: true }),
        fixCmd: opts['fix-cmd'] || null,
        mockOutcomes: opts['mock-outcomes'] || null,
        mockFailClaims: opts['mock-fail-claims'] || null,
        videoMode,
        fps: parseNumericFlag('fps', opts.fps, { fallback: null, min: 1, max: 30, integer: true }),
        chrome: opts.chrome || null,
        headless: !opts.headed,
        bridge: parseBridgeFlag(opts.bridge),
        keepFrames: Boolean(opts['keep-frames']),
        force: Boolean(opts.force),
      });
      return result.exitCode;
    }

    if (command === 'record') {
      if (!opts.scenario) throw new Error('--scenario is required');
      const recordVideoMode = opts['video-mode'] || null;
      if (recordVideoMode && !['frames', 'native'].includes(recordVideoMode)) {
        throw new Error(`--video-mode must be "frames" or "native", got "${recordVideoMode}"`);
      }
      const result = await runRecordOnly({
        ...common,
        scenarioPath: opts.scenario,
        outDir: opts.out,
        videoMode: recordVideoMode,
        fps: parseNumericFlag('fps', opts.fps, { fallback: null, min: 1, max: 30, integer: true }),
        chrome: opts.chrome || null,
        headless: !opts.headed,
        bridge: parseBridgeFlag(opts.bridge),
        keepFrames: Boolean(opts['keep-frames']),
      });
      log(`recorded -> ${result.evidenceFile}`);
      return 0;
    }

    if (command === 'receipt') {
      if (!opts.attempt) throw new Error('--attempt <attempt-dir> is required');
      const receipt = regenerateReceiptForAttempt({ attemptDir: opts.attempt, cwd: process.cwd() });
      log(`receipt written -> ${receipt.htmlFile}`);
      return 0;
    }

    process.stderr.write(`Unknown command: ${command}\n\n`);
    printUsage();
    return 1;
  } catch (err) {
    process.stderr.write(`Error: ${err?.message || err}\n`);
    if (process.env.PROOFLOOP_DEBUG && err?.stack) process.stderr.write(err.stack + '\n');
    return 1;
  }
}
