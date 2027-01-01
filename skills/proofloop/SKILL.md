---
name: proofloop
description: Verify a coding agent's "done" claim on a web app with an adversarial Playwright walkthrough, Step 5 per-claim video verdicts with timestamps, a max-3-attempt fix loop, and a shareable receipt page. Use before accepting any "done" claim on a web app, or when the user asks to prove, verify, or record evidence that a web app change actually works.
---

# ProofLoop

**Done is a claim, video is proof.** When a coding agent says a web app task is done, ProofLoop records what the app actually does in a real browser, has Step 5 judge each claim against the video and machine evidence, feeds failures back as a fix instruction, and produces a receipt page.

Scope v1: **web apps only**. Never judge from code reading alone, and never trust the agent's done message as evidence.

## Prerequisites

- Node.js 20+ and `ffmpeg` on `PATH`
- Playwright Chromium (`npx playwright install chromium`, or set `PROOFLOOP_CHROME_PATH` to a Chromium/Chrome executable)
- A StepFun API key in the environment: `export STEP_API_KEY=...` (never hardcode, log, or commit it)
- Run commands from the ProofLoop package root (repo root or installed plugin root). If dependencies are missing, run `npm install --omit=dev` once.
- Optional: `STEP_API_BASE` for a compatible StepFun endpoint (default `https://api.stepfun.ai/v1`), `PROOFLOOP_MODEL` (default `step-5`).

## Workflow

### 1. Capture the request and the claims

Write two UTF-8 files:

- `request.md`: the original user request, verbatim.
- `done.md`: the coding agent's "done" message containing the claims to verify.

ProofLoop extracts an atomic claim checklist from these files with Step 5 (strict JSON, 3–8 claims). It does this once per run and reuses the checklist across fix loops.

### 2. Define the adversarial walkthrough scenario

Create a scenario JSON file (see `demo/scenarios/broken-login.json`). Minimum shape:

```json
{
  "name": "my-app-flow",
  "app": {
    "url": "http://127.0.0.1:4173",
    "readyPath": "/api/health",
    "start": { "command": "npm run start", "cwd": ".", "timeoutMs": 15000 }
  },
  "video": { "mode": "frames", "width": 1280, "height": 720, "fps": 10 },
  "actions": [
    { "id": "open", "label": "Open login", "type": "goto", "path": "/login", "checkpoint": "01-login" },
    { "id": "empty", "label": "Submit empty form", "type": "click", "selector": "#submit", "checkpoint": "02-empty" },
    { "id": "fill-email", "label": "Type email", "type": "fill", "selector": "#email", "value": "demo@example.test" },
    { "id": "mobile", "label": "390px phone viewport", "type": "setViewport", "width": 390, "height": 844, "checkpoint": "03-mobile", "check": "no-horizontal-overflow" }
  ]
}
```

Supported actions: `goto`, `fill` (mask password with `"mask": true`), `click` (`optional: true` skips absent elements), `press`, `wait`, `waitFor`, `reload`, `goBack`, `setViewport`, `screenshot`. A `checkpoint` captures a timestamped keyframe and `check: "no-horizontal-overflow"` records a deterministic assertion.

Always walk like an adversarial user, not a happy path:

1. Main flow with valid input.
2. Empty submit and invalid input (check exact error strings and that validation does not fire a request).
3. Refresh persistence and direct-URL/signed-out guard.
4. Second run / repeat flow.
5. Stop halfway, browser Back, or mid-flow refresh.
6. 390px phone viewport (no horizontal overflow, form still usable).
7. Optional buttons marked `"optional": true` so a broken app does not abort the remaining evidence.

The recorder captures video frames, timestamped keyframes, DOM snapshots, console/page errors, network requests with redacted bodies/query secrets, and dead-click detection (clicks that change nothing). For loopback apps it automatically uses a Node loopback bridge when the sandboxed Chromium cannot reach the host network (`--bridge off` disables it). Navigation actions retry transient errors/HTTP 5xx once by default (`scenario.retry` or per-action `retries`); hung requests are finalized as timed-out network evidence; `screenshot` actions capture keyframes automatically. If your app is slow to render a target, `click` waits up to `timeoutMs` (use `optional: true` + `optionalWaitMs` for optional elements).

**Video note:** ProofLoop's default `frames` mode captures JPEG frames and stitches a CFR H.264 MP4 with ffmpeg so video time matches evidence timestamps 1:1; this is the verified fallback for VMs where Chromium's native recording or screenshots hang (GPU wedge). `--video-mode native` uses Playwright `recordVideo` and converts WebM to MP4 where the browser supports it.

### 3. Run the verified loop

```bash
STEP_API_KEY="$STEP_API_KEY" node bin/proofloop.js verify \
  --scenario runs/scenario.json \
  --request-file runs/request.md \
  --done-file runs/done.md \
  --judge step-5 \
  --max-loops 3 \
  --fix-cmd "node scripts/my-agent-fix.js" \
  --out runs/proof \
  --force
```

- `--judge step-5` is the only valid mode for real verdicts. `--judge mock` is an offline plumbing test and its artifacts are clearly labeled MOCK — never present mock output as proof.
- `--max-loops 3` means **at most 3 verification attempts total** (the initial verification plus up to 2 fix-and-reverify loops). The loop stops early on PASS.
- If you are driving the coding agent yourself instead of passing `--fix-cmd`, run with `--max-loops 1`, read the fix instruction, patch the app, and re-run; still cap at 3 verification attempts total.
- An attempt fails (`exit code 2`) on any `fail` or `unverified` claim. A pass exits `0`.
- A usage/runtime failure exits `1`. Claims/recording/judge failures (API error or timeout, app crash, missing recording) are **fail-closed**: ProofLoop writes a `verdict.json` with `"overall": "error"` and `"judge_error": true` (every claim `unverified`), a receipt banner **VERIFICATION ERROR — NO JUDGE VERDICT**, and `final-receipt/index.html`. Never present that as a Step 5 pass or fake a fail verdict; read the error stage/message (and `run.json`), fix the runtime/API/app-recording issue, and re-run. The fix loop is never invoked for a judge error.
- Never edit `evidence.json`, `verdict.json`, `fix-instruction.*`, or the video.

### 4. Judge contract

Step 5 receives only: the original request, the claim checklist, the recorded video, keyframe screenshots at timestamps, and the compact machine evidence (steps, console, page errors, network, dead clicks, deterministic checks). It returns strict JSON:

```json
{
  "overall": "pass | fail",
  "agent_claim_contradicted": true,
  "summary": "2-4 sentences",
  "claims": [
    {
      "id": "C1",
      "claim": "...",
      "verdict": "pass | fail | unverified",
      "confidence": 0.0,
      "timestamps": ["00:07"],
      "observed": "...",
      "reason": "...",
      "fix_instruction": "... or null"
    }
  ],
  "evidence_notes": ["..."]
}
```

`overall` is `pass` only when every claim is `pass`. Normalization is lenient on formatting but strict on the contract: omitted claims become `unverified`, and the overall verdict is recomputed from per-claim verdicts. Transient API errors/timeouts retry with backoff; one repair call fixes unparseable JSON. If the judge still fails, the attempt is marked `error` (never `pass`) and the receipt explains the failure.

### 5. Fix loop (max 3 verification attempts total)

On a failing verdict ProofLoop writes `attempt-N/fix-instruction.md` (and `fix-instruction.json`) in this format:

```markdown
# ProofLoop fix instruction
- Verdict: **FAIL** — X of Y claims not proven
- Agent claim contradicted by evidence: yes/no
- Run: <runId> · Fix loop attempt: <N>

## Original request
...

## Claims that need work
### C1 — FAIL (video 00:07, confidence 0.9)
- Claim: ...
- Observed: ...
- Why it failed: ...
- Required fix: ...

## Claims that passed (keep them working; do not regress)
- C2: ... (video 00:12)

## Next step for the coding agent
1. Fix every failed/unverified claim above in the app code.
2. Re-run the exact same ProofLoop scenario (same request, same done claims) to re-record video evidence.
3. Stop when all claims pass, or stop after the configured maximum of 3 verification attempts total (initial + up to 2 fix loops) and report the remaining failures honestly.
```

Rules for the coding agent:

1. Fix **every** failed/unverified claim; keep passing claims working.
2. Address the root cause shown in the observed evidence (UI text, URL, network status, console error), not the wording of the claim.
3. Re-run the exact same scenario/request/done files so the next video is comparable.
4. Never modify ProofLoop artifacts or the scenario to hide a failure (e.g. removing a failing step or loosening an assertion). Scenario changes must be disclosed in the final answer.
5. After 3 verification attempts total, stop and report unresolved failures honestly with the receipt and timestamps.

### 6. Receipt and final answer

Every attempt gets a self-contained static receipt at `attempt-N/receipt/index.html` (video, claim checklist with pass/fail badges and clickable timestamps, keyframes, fix instruction, deterministic checks, dead clicks, console/network timeline, raw artifacts). For a passing run, treat that receipt as the final proof. If the user wants a public link and StepPage is connected, publish the receipt folder with StepPage; otherwise give the local path.

Report:

- Verdict (`PASS`/`FAIL`), attempt count, judge model (`step-5`), and the receipt path.
- Per-claim result with video timestamps for any failed/unverified claim.
- Link to the recorded video and evidence JSON.
- Never claim a pass unless `verdict.json` has `"overall": "pass"` from a real Step 5 call.
