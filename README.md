# ProofLoop

**Done is a claim, video is proof.**

ProofLoop is a Step Code plugin and CLI for the StepUp Hackathon. When a coding agent claims a web app task is done, ProofLoop drives the app in a real browser like an adversarial user, records video + screenshots + console/network/dead-click evidence, asks **Step 5** to judge every claim against the video with timestamps, sends failures back to the coding agent as a fix instruction (max 3 verification attempts), and produces a shareable static receipt page.

Built by **Kaiser0733**.

## Why

Coding agents say "done" too easily. A text diff or a passing happy-path test does not prove the login actually works, that the session survives refresh, that invalid input shows the right error, or that a button is not a dead click. ProofLoop makes "done" verifiable: the judge sees the original request, the extracted claim checklist, the recording, timestamped keyframes, and machine-collected evidence — never the agent's word.

## Demo

> **Demo video (v2, Remotion motion graphics):** [`demo/proofloop-demo-v2.mp4`](demo/proofloop-demo-v2.mp4) — 71.6 s, 1920×1080, 30 fps, H.264/AAC, built with Remotion (`remotion/`) from the committed real Step 5 run artifacts. Few words, big type, raw attempt recordings front and center, real verdicts (attempt 1: **FAIL 3/7**; attempt 2: **PASS 7/7**), real keyframe/console/network evidence, real receipt render, and an original synthesized music bed + transition SFX (music never silent). No mock footage, no invented numbers. Details: [`DEMO-REPORT.md`](DEMO-REPORT.md).
>
> The earlier 60-second cut is kept at [`demo/proofloop-demo-60s.mp4`](demo/proofloop-demo-60s.mp4) (built by the legacy `scripts/build-demo-video.py`).
>
> **YouTube demo:** https://www.youtube.com/watch?v=kKdCVbpMX1k
>
> Local proof artifacts from the reproducible demo are in [`runs/demo/`](runs/demo/): attempt 1 catches the broken login, the fix command applies the one-line server fix, and attempt 2 passes every claim on video. Open [`runs/demo/final-receipt/index.html`](runs/demo/final-receipt/index.html) for the shareable receipt (video, checklist, clickable timestamps, verdicts, evidence).

The demo target is **Ledgerly**, a small expense-tracking web app with one realistic bug: `POST /api/login` mints a session token but omits `token` from the JSON response, so the browser throws and shows "Something went wrong. Please try again." while the coding agent falsely claims the login is fixed end-to-end. ProofLoop's recorded walkthrough shows the toast on video; Step 5 fails claim C1 and the related claims; the fix instruction goes back to the demo fix command; the next attempt records the dashboard, session persistence, sign out, second login, and the 390px phone view — and Step 5 passes all 7 claims with timestamps.

## How it works

1. **Claims** — Step 5 extracts an atomic checklist from the original user request + the agent's done message (strict JSON, once per run).
2. **Adversarial walkthrough** — Playwright starts the app and executes a scenario JSON: main flow, empty and invalid input, refresh persistence, sign out + signed-out guard, browser Back, stop-halfway refresh, second sign-in, and a 390px phone viewport. Every action yields a timestamp, DOM snapshot, console/page error, network entry (with credential redaction), dead-click detection, and a keyframe screenshot.
3. **Video** — JPEG frames are captured during the walk and stitched into a constant-framerate H.264 MP4 whose timeline matches the evidence timestamps 1:1 (frame capture + ffmpeg stitch is the verified path on VMs where Chromium's native recording/screenshots wedge; `--video-mode native` uses Playwright `recordVideo` where available). Local loopback apps go through a Node bridge when the sandboxed Chromium cannot reach host loopback; the bridge follows same-origin redirects with the browser URL preserved, forwards every `Set-Cookie` header, retries transient transport errors and has a request timeout. Navigation actions retry transient network errors/HTTP 5xx once by default (`scenario.retry`, or per-action `retries`/`retryDelayMs`). Sensitive values (passwords, tokens, auth/session fields, query-string secrets) are masked in evidence, including form-urlencoded bodies and failed password fills; recorder overlays and Playwright caret styles never pollute dead-click detection; hung requests are finalized as explicit `timedOut` network entries. `screenshot` actions also capture a keyframe, and `click` waits for the element to become visible (`optionalWaitMs` for optional targets).
4. **Independent Step 5 judge** — fresh Chat Completions call with the video, labeled keyframes, compact evidence, and a strict per-claim JSON schema. `overall` is `pass` only when every claim is `pass`; any `fail` or `unverified` fails the attempt. Timestamps are normalized to `MM:SS`. Transient 408/425/429/5xx/network/timeout errors retry with backoff (honoring `Retry-After`); one repair call fixes unparseable JSON (and both calls are recorded in usage). Timeouts and retry counts are configurable (see env vars).
5. **Fix loop** — on failure ProofLoop writes `fix-instruction.md` / `fix-instruction.json` with observed evidence and required fixes, runs `--fix-cmd` (or lets the coding agent patch), and reverifies. Default max is **3 verification attempts total** (initial + up to 2 fix loops); stop early on pass. Fix commands have a timeout and a 16 MB output cap.
6. **Fail-closed error path** — if claim extraction, recording, or the judge fails (API error/timeout, app crash, missing video, etc.), ProofLoop writes `run.json`, `usage.json`, an `overall: "error"` / `judge_error: true` verdict with every claim `unverified`, and a prominent **VERIFICATION ERROR — NO JUDGE VERDICT** receipt (plus `final-receipt/index.html`). It exits `1`, never accepts a claim, and never invokes the fix loop on a judge error.
7. **Receipt** — static self-contained HTML page with the video, claim checklist, pass/fail badges, clickable timestamps that seek the video, keyframes, fix instruction, deterministic checks, dead clicks, console/network timeline, and raw artifacts. Missing video/keyframes are omitted instead of rendering broken assets, all dynamic text is HTML-escaped, and error receipts are clearly marked. The final attempt (including an error receipt) is copied to `final-receipt/index.html` for sharing or StepPage publishing.

## Install

Requirements: Node.js 20+, `ffmpeg`, and a Chromium/Chrome executable (Playwright's bundled Chromium or a system Chromium).

```bash
git clone https://github.com/Kaiser0733/proofloop.git
cd proofloop
npm install
npx playwright install chromium   # optional if you already have Chromium; else set PROOFLOOP_CHROME_PATH
export STEP_API_KEY="your-stepfun-api-key"
```

`STEP_API_KEY` is never hardcoded or committed. Users supply their own key. Optional env vars: `STEP_API_BASE` (default `https://api.stepfun.ai/v1`), `PROOFLOOP_MODEL` (default `step-5`), `PROOFLOOP_CHROME_PATH`, `PROOFLOOP_JUDGE_EFFORT` (default `medium`), `PROOFLOOP_CLAIMS_EFFORT` (default `low`), `PROOFLOOP_JUDGE_TIMEOUT_MS` (default 420000), `PROOFLOOP_CLAIMS_TIMEOUT_MS` (default 300000), `PROOFLOOP_JUDGE_RETRIES` / `PROOFLOOP_CLAIMS_RETRIES` (default 2), `PROOFLOOP_RETRY_BASE_MS` (default 1500), `PROOFLOOP_FIX_TIMEOUT_MS` (default 600000), `PROOFLOOP_BRIDGE_TIMEOUT_MS` (default 60000), `PROOFLOOP_FFMPEG_TIMEOUT_MS` (default 300000).

### Install as a Step Code plugin

The repo root is a declarative Step Code plugin (`step.plugin.json` + skills + `/proof` command) and also a local marketplace (`.step-plugin/marketplace.json`).

In Step Code:

```text
/plugin marketplace add Kaiser0733/proofloop
/plugin install proofloop
```

Then open a new session and use `/proof` or invoke the `proofloop` skill. Verified on Step Code CLI 0.3.1 with `/plugin marketplace add Kaiser0733/proofloop` + `/plugin install proofloop` from GitHub in a fresh home (see `runs/plugin-install-remote-test.log` / `runs/plugin-install-remote-tui.log`) and with a local marketplace path (see `runs/plugin-install-test.log`).

Portable ZIP for Desktop import (Plugins → New → Import plugin):

```bash
npm run package:plugin      # builds dist/proofloop-0.1.0.zip
```

The plugin skill teaches the coding agent to: capture request + done claims, build an adversarial scenario, run the real Step 5 judge, read `fix-instruction.md` on failure, fix every failed/unverified claim, re-run the same scenario, stop after 3 verification attempts, and report the receipt. The installed plugin package includes the runnable CLI source; run `npm install --omit=dev` in the plugin directory if dependencies are not already installed.

## Usage

### One-command demo (real Step 5 verdicts)

```bash
npm run demo
```

This resets the Ledgerly demo to its broken variant and runs:

```bash
node bin/proofloop.js verify \
  --scenario demo/scenarios/broken-login.json \
  --request-file demo/scenarios/request.md \
  --done-file demo/scenarios/done-broken.md \
  --judge step-5 --max-loops 3 \
  --fix-cmd "node demo/apply-fix.js" \
  --out runs/demo --force
```

Offline plumbing test (no credits, clearly labeled **MOCK**, never a Step 5 verdict):

```bash
npm run demo:mock
```

### Verify your own web app

```bash
node bin/proofloop.js verify \
  --scenario path/to/scenario.json \
  --request-file path/to/request.md \
  --done-file path/to/done.md \
  --judge step-5 \
  --max-loops 3 \
  --fix-cmd "your-fix-command" \
  --out runs/my-proof --force
```

Exit codes: `0` = pass (all claims verified), `2` = fail (findings or max attempts reached), `1` = usage/runtime error including a failed fix command or a claims/recording/judge error (the fail-closed error verdict and receipt are still written).

Other commands:

```bash
node bin/proofloop.js record --scenario demo/scenarios/broken-login.json --out runs/recording-only
node bin/proofloop.js receipt --attempt runs/demo/attempt-1
node bin/proofloop.js --help
```

### Scenario JSON

See `demo/scenarios/broken-login.json` for the full example. Supported actions: `goto`, `fill` (`mask: true` for passwords), `click` (`optional: true` skips absent elements; `optionalWaitMs` waits briefly first), `press`, `wait`, `waitFor`, `reload`, `goBack`, `setViewport`, `screenshot` (captures a keyframe automatically). Add `checkpoint` to capture a keyframe and `judgeKeyframes` to prioritize up to 12 keyframes for the judge. `check: "no-horizontal-overflow"` records a deterministic mobile assertion. `app.start` launches the app and writes `server.log`. Navigation actions (`goto`, `reload`) retry transient errors/HTTP 5xx once by default; configure with top-level `"retry": { "navigationRetries": 2, "delayMs": 500 }` or per-action `retries` / `retryDelayMs`. `--out` refuses directories that contain the working tree, filesystem root, or any input file (including with `--force`).

### Fix instruction format

On any failing/unverified claim ProofLoop writes `attempt-N/fix-instruction.md`:

```markdown
# ProofLoop fix instruction
- Verdict: **FAIL** — 1 of 7 claims not proven
- Agent claim contradicted by evidence: yes
...
## Claims that need work
### C1 — FAIL (video 00:05, confidence 0.98)
- Claim: ...
- Observed: ...
- Why it failed: ...
- Required fix: ...
## Claims that passed (keep them working; do not regress)
...
## Next step for the coding agent
1. Fix every failed/unverified claim above in the app code.
2. Re-run the exact same ProofLoop scenario (same request, same done claims) to re-record video evidence.
3. Stop when all claims pass, or stop after the configured maximum of 3 verification attempts total (initial + up to 2 fix loops) and report the remaining failures honestly.
```

## Self-contained receipt

Each attempt gets `attempt-N/receipt/index.html` (and the final attempt is copied to `final-receipt/index.html`). It is a single static page with relative assets under `assets/` and `data/`: playable MP4, clickable `MM:SS` chips that seek the video, per-claim verdicts/observed/reason/fix, keyframes, deterministic checks and dead clicks, steps timeline, console/page errors, network evidence, and links to raw `evidence.json`, `verdict.json`, `claims.json`, `fix-instruction.*`, `server.log`. Mock runs display a prominent **MOCK JUDGE — NOT STEP 5** banner; failed verification runs display **VERIFICATION ERROR — NO JUDGE VERDICT** with the error stage/message and omitted missing assets.

Publish the `final-receipt/` folder with the StepPage plugin when you want a public link.

## Repo layout

```text
step.plugin.json         Declarative Step Code plugin manifest
.claude-plugin/plugin.json   Compatibility manifest
.step-plugin/marketplace.json Local marketplace catalog
skills/proofloop/SKILL.md    Full operating workflow + fix-loop rules
commands/proof.md        /proof slash command prompt template
bin/proofloop.js         CLI entry point
src/recorder.js          Playwright walkthrough, evidence capture, loopback bridge, frames
src/video.js             CFR frames→MP4 stitching and native WebM→MP4 conversion
src/judge.js             Claims/judge prompts, strict verdict normalization, fix instructions
src/stepfun.js           OpenAI-compatible StepFun Chat Completions client
src/loop.js              Verify/fix loop, receipts, run/usage artifacts
src/receipt.js           Static receipt HTML generator
src/claims.js            JSON extraction, claim normalization, mock extractor
remotion/                Remotion motion-graphics source for the v2 demo video (deterministic, real artifacts)
remotion/scripts/        Asset sync, real receipt screenshot, and deterministic music/SFX generator
scripts/build-demo-video.py   Legacy 60s demo video builder (Pillow slides + ffmpeg)
demo/                    Ledgerly demo app (broken/fixed variants) + scenario + fix script
demo/proofloop-demo-v2.mp4   71.6s 1080p Remotion demo video (real run footage + original music bed + SFX)
demo/proofloop-demo-60s.mp4   60-second legacy demo video (real run footage + verdict slides)
test/                    Unit, mock-API and stress/integration tests (`npm test`); fixtures under test/fixtures/
runs/demo/               Real Step 5 demo run artifacts (video, evidence, verdicts, receipts)
DEMO-REPORT.md           Build report, verification evidence, and artifact traceability for the v2 demo
runs/demo-video-check.log    ffprobe + test verification log for the legacy 60s demo video
```

## Verification notes

- **Video path on this VM:** Chromium screenshot/recording can wedge under GPU pressure; the default `frames` mode captures JPEG frames with timestamped evidence and stitches them into a CFR H.264 MP4 with ffmpeg. Slide alignment was verified by extracting frames at evidence timestamps. `--video-mode native` remains available where Playwright `recordVideo` works.
- **Loopback bridge:** sandboxed Chromium may have no route to host `127.0.0.1`; ProofLoop automatically bridges loopback URLs through Node `fetch` while preserving HTTP statuses, bodies, response events, and console errors (`--bridge off` disables).
- **Judge honesty:** the mock judge is for offline plumbing tests only and is always labeled. Real verdicts require `STEP_API_KEY` and `--judge step-5`.
- **Demo video v2 (Remotion):** built deterministically from `runs/demo/` with `cd remotion && npm install && npx remotion browser ensure && npm run audio && npm run render` (Node 20+, Python 3 with numpy, ffmpeg). `npm run sync` copies the real attempt recordings/screenshots and captures the real receipt page; no `Math.random`/`Date.now` is used in the composition. See `DEMO-REPORT.md` for frame checks, loudness, and silence checks.
- **Stress hardening (STRESS-BRIEF):** the test suite includes a live Playwright fixture app covering delayed UI, dead clicks, flaky 503 retries, bridge redirects and duplicate cookies, secret redaction, hung-request timeouts, claims/judge API failures and timeouts, recording failure error receipts, fix-command timeouts, destructive `--out` guards, hostile HTML escaping and receipt rendering without video/keyframes. All stress tests use mocks/local fixtures — no Step 5 credits are spent on failure-path tests.
- **Scope v1:** web apps only (no Android/desktop recording).

## License

MIT © Kaiser0733
