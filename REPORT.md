# ProofLoop — Build Report

**Status:** Core loop proven end-to-end with real Step 5 verdicts; plugin packaged and installed in Step Code CLI 0.3.1 (local + GitHub marketplace tests); receipt page generated and verified; 60-second demo video built and committed (YouTube upload pending); code pushed to `Kaiser0733/proofloop` (`main`). Built by **Kaiser0733** only.

Report date: 2026-12-31 UTC.

## 1. Core loop — PROVEN (real Step 5, not mock)

Demo target: **Ledgerly**, a web app whose agent claims "Login is fixed and verified end-to-end" while `POST /api/login` returns a token but omits it from the JSON response, so the browser throws `TypeError: Cannot read properties of undefined (reading 'split')` and shows the red toast *"Something went wrong. Please try again."*.

Command (reproducible via `npm run demo`):

```bash
node demo/reset.js && node bin/proofloop.js verify \
  --scenario demo/scenarios/broken-login.json \
  --request-file demo/scenarios/request.md \
  --done-file demo/scenarios/done-broken.md \
  --judge step-5 --max-loops 3 \
  --fix-cmd "node demo/apply-fix.js" \
  --out runs/demo --force
```

Real run: **`pl-myb7w7bi-zv4q5`** (`runs/demo/run.json`, `finishedAt: 2026-12-31T07:05:03.664Z`, `overall: "pass"`, `finalAttempt: 2`, `fixLoopsUsed: 1`).

1. **Claims** — Step 5 extracted **7 atomic claims** (C1–C7) from `request.md` + `done-broken.md` in one call (`runs/demo/claims.json`).
2. **Attempt 1 — broken app, agent's lie caught on video:**
   - Verdict: **FAIL**, `agent_claim_contradicted: true`, 3 pass / 3 fail / 1 unverified (`runs/demo/attempt-1/verdict.json`; model `step-5`, `reasoning_effort: medium`, 20.1 s, 36,460 tokens, response id `1dd8d3f0c1c41e877bb801e0a1cdb243.01a2cae989a67e61b9e893e315e93806`).
   - C1 FAIL (00:06, 00:07, 00:15, 00:16, 00:19, 00:20): valid login POST returns HTTP 200 but URL stays `/login` and red toast appears; console reports the TypeError.
   - C2 FAIL (00:07, 00:16, 00:20); C3 FAIL (00:08, 00:09, 00:16, 00:17); C6 UNVERIFIED (00:09) because sign-in never succeeds. C4 PASS (00:04), C5 PASS (00:01, 00:02), C7 PASS (00:17–00:19).
   - Evidence: `runs/demo/attempt-1/video.mp4` (20.2 s, 1280x720 H.264, 148 frames, 1 frame failure), `runs/demo/attempt-1/evidence.json`, and `runs/demo/attempt-1/screenshots/04-after-valid-login.jpg` which visibly shows the red toast on the login screen.
   - Fix instruction written: `runs/demo/attempt-1/fix-instruction.md` (+ `.json`), naming C1/C2/C3/C6 with observed evidence, root cause at `app.js:121`, required fixes, and the max-3-attempt stop rule.
3. **Fix command** — `node demo/apply-fix.js` consumed the fix instruction and changed `POST /api/login` to return `{ ok: true, token, user }`; exit 0 (`runs/demo/fix-attempt-1.log`).
4. **Attempt 2 — fixed app, every claim proven:**
   - Verdict: **PASS**, **7/7 claims passed** (`runs/demo/attempt-2/verdict.json`; model `step-5`, `reasoning_effort: medium`, 21.4 s, 40,877 tokens, response id `e29db09b3eca1b304c7f5a737ae1a6d7.01a2caea58d576a09adbd49b67d7e842`).
   - Timestamps: C1 00:07–00:08; C2 00:08; C3 00:09, 00:21; C4 00:05; C5 00:02; C6 00:10; C7 00:22–00:24. Deterministic mobile check passed: `no-horizontal-overflow` (390x844, scrollWidth 390 / innerWidth 390).
   - Evidence: `runs/demo/attempt-2/video.mp4` (24.9 s, 1280x720 H.264, 154 frames, 2 frame failures), `runs/demo/attempt-2/evidence.json`, 15 screenshots; mobile dashboard screenshot visibly shows "Welcome back, Demo User" and "$4,250.00" (`runs/demo/attempt-2/screenshots/15-mobile-dashboard.jpg`).
5. **Usage:** 3 real Step 5 calls total (claims + 2 judge calls), 75,090 prompt + 3,333 completion = 78,423 tokens (`runs/demo/usage.json`). No mock judge was used for any verdict in this run. Full transcript: `runs/demo-run.log`.

### Video path on the VM (verified)

Chromium native recording/screenshots can wedge on this VM, so ProofLoop's default **`frames` mode** captures JPEG frames during the Playwright walkthrough and stitches them with ffmpeg into a constant-framerate H.264 MP4 whose timeline matches evidence timestamps 1:1 (`src/recorder.js`, `src/video.js`). Both demo attempts were recorded this way (`video.mode: "frames+ffmpeg"`, 10 fps, 1280x720; verified with `ffprobe`: H.264, 10/1 fps, durations 20.2 s and 24.9 s). Failed frames (1 in attempt 1, 2 in attempt 2 of ~150) are recorded in `video.frameFailures`; the timeline remains complete. Local loopback apps go through the automatic Node bridge because sandboxed Chromium cannot reach host loopback. `--video-mode native` remains available as an alternate where Playwright `recordVideo` works.

## 2. Step Code plugin — wrapped and install-tested

- Manifests: `step.plugin.json` (`id: proofloop`, skills, commands), `.claude-plugin/plugin.json` (compat), `.step-plugin/marketplace.json` (local marketplace catalog with `source: "."`).
- Skill: `skills/proofloop/SKILL.md` — full adversarial workflow, real Step 5 judge only, fix-instruction loop, max 3 verification attempts, never edit evidence, scope v1 web apps only.
- Slash command: `commands/proof.md` — `/proof` prompt template.
- Portable ZIP: `dist/proofloop-0.1.0.zip` (27 files, built by `scripts/build-plugin-zip.py`; contains manifests, skill, command, CLI source, demo, no credentials/node_modules/artifacts).
- **Real install test (local path):** Step Code CLI **v0.3.1** was installed and driven via PTY under a test `HOME`; `/plugin marketplace add /home/hatch/workspace/proofloop/.plugin-test/proofloop` → `Added marketplace 'proofloop'.`; `/plugin install proofloop` → `Installed proofloop from proofloop to .../.stepcode/plugins/proofloop.`; `/plugin marketplace list` showed it. Installed files verified (`step.plugin.json`, `skills/proofloop/SKILL.md`, `commands/proof.md`, `bin/proofloop.js`, `src/*`). Evidence: `runs/plugin-install-test.log` (summary), `runs/plugin-install-tui.log` (raw TUI transcript).
- **Real install test (GitHub remote):** In a fresh test `HOME`, `/plugin marketplace add Kaiser0733/proofloop` cloned `https://github.com/Kaiser0733/proofloop.git` (commit `300eb52`), `Added marketplace 'proofloop'.`; `/plugin install proofloop` → `Installed proofloop from proofloop to .../.stepcode/plugins/proofloop.`; `/plugin marketplace list` listed the GitHub URL. Installed `step.plugin.json`, `skills/proofloop/SKILL.md`, `commands/proof.md`, and `src/loop.js` all exist. Evidence: `runs/plugin-install-remote-test.log` (summary), `runs/plugin-install-remote-tui.log` (raw TUI transcript).

## 3. Receipt page — generated and render-verified

- Each attempt gets a static self-contained receipt (`runs/demo/attempt-1/receipt/index.html`, `runs/demo/attempt-2/receipt/index.html`); the final attempt is copied to **`runs/demo/final-receipt/index.html`** with relative `assets/video.mp4`, `assets/screenshots/*`, and `data/*`.
- Render check in Chromium loading `file://.../runs/demo/final-receipt/index.html`: title `ProofLoop receipt — PASS — ledgerly-broken-login`, H1 "Every claim verified on video.", video `readyState: 4`, duration 24.9 s, 15/15 images loaded, 0 broken images, 0 console/page errors. Evidence: `runs/receipt-check.log`, screenshot `runs/receipt-check.png`.
- The page includes the video, per-claim verdicts with clickable `MM:SS` timestamps, observed/reason/fix fields, keyframes, deterministic checks, console/network timeline, and links to raw artifacts. Failed attempts show the fix instruction; mock runs would show a prominent MOCK banner (unit-tested).
- StepPage public publishing was not executed (optional share step).

## 4. Repository & README

- Pushed to **`https://github.com/Kaiser0733/proofloop`** branch `main`; commit includes code, manifests, tests, demo, real Step 5 run artifacts, plugin install logs, and this report.
- `README.md`: English, tagline **"Done is a claim, video is proof"**, build/install/usage, plugin install, receipt details, repo layout, verification notes, MIT license © Kaiser0733. Demo section links the committed 60-second MP4 and keeps the YouTube placeholder (`<!-- TODO: paste YouTube link here before Jan 6 2027 15:00 UTC -->`), plus local artifacts in `runs/demo/`.
- No secrets committed: Step 5 key never hardcoded; users supply `STEP_API_KEY` (or `--api-key` / `STEP_API_BASE`). During development the judge used the local loopback proxy at `http://127.0.0.1:8654/v1` with a placeholder bearer token (the proxy injects the vaulted key upstream); the shipped plugin defaults to `https://api.stepfun.ai/v1`.

### 60-second demo video (committed; YouTube upload pending)

- **`demo/proofloop-demo-60s.mp4`** — 60.000 s, 1280×720, 30 fps H.264 video + silent AAC audio, 1,557,049 bytes (sha256 `e4be3e390be79ccced2b4078e14acf446da3ffcd35e4b5665221503bc88038b7`; recorded in `runs/demo-video-check.log`).
- Built deterministically by **`scripts/build-demo-video.py`** from committed real artifacts only: `runs/demo/run.json`, `claims.json`, `attempt-1/verdict.json`, `attempt-2/verdict.json`, real `attempt-1/video.mp4` and `attempt-2/video.mp4` clips (4.5–12.5 s and 5–10 s), real screenshots (`04-after-valid-login.jpg`, `15-mobile-dashboard.jpg`), and `final-receipt/index.html`. No mock footage and no invented verdicts.
- Timeline: title 0–5 s; claim 5–10.5 s; attempt-1 clip + "claim contradicted" banner 10.5–18.5 s; FAIL verdict 18.5–25 s; fix loop 25–30 s; attempt-2 clip + "Step 5 pass" banner 30–35 s; adversarial walkthrough + 390×844 phone screenshot 35–40 s; receipt 40–49 s; install/usage 49–54 s; close 54–60 s.
- Verified: `runs/demo-video-check.log` records `ffprobe` metadata (duration 60.000000 s, h264 1280×720 30/1 fps, aac 48 kHz stereo) and a **14/14** `npm test` pass. Ten frames from the final MP4 (2.5, 7.5, 14, 21.5, 27.5, 32.5, 37.5, 44, 51.5, 57.5 s) were extracted and visually reviewed: legible text, no overlap on the FAIL/mobile/install slides, complete phone screenshot, wrapped install commands. `.video-build/` intermediates are git-ignored.
- **Not done:** YouTube upload — requires Kaiser's YouTube account/channel login, which is not available on this VM. README keeps the placeholder and links the committed MP4; only the upload + link paste remain before the Jan 6 2027 15:00 UTC deadline.

## 5. Fix loop — implemented in code + skill

- On fail/unverified, `src/loop.js` writes `attempt-N/fix-instruction.md` and `.json` with per-claim observed evidence, required fixes, passed claims to avoid regressing, and loop policy, then runs `--fix-cmd` with `PROOFLOOP_FIX_FILE` / `PROOFLOOP_ATTEMPT` / `PROOFLOOP_RUN_DIR`.
- `--max-loops` is the maximum **total verification attempts** (default 3 = initial + up to 2 fix loops); stops immediately on pass or fix-command failure; exits 0 on pass, 2 on fail/max attempts, 1 on usage/runtime/fix error.
- Skill `skills/proofloop/SKILL.md` and `/proof` command enforce: read fix instruction, fix every failed/unverified claim, re-run the exact same scenario, max 3 verification attempts total, report remaining failures honestly.
- Proven in the real demo run: FAIL attempt 1 → fix instruction → fix command exit 0 → PASS attempt 2 (7/7) with 1 fix loop used.
- Mock judge (`--judge mock`) exists only for offline plumbing tests and is labeled MOCK in logs/receipts; it was not used for any claim in this report.

## 6. Tests

`npm test` → **14/14 pass** (`runs/tests.log`), covering JSON/claim normalization, strict verdict contract (omitted claims become unverified + overall fail), mock judge, timestamp formatting, fix instruction, StepFun request shape with video before text and keyframes (mock HTTP API), ffmpeg CFR stitching, and receipt generation.

## 7. Resume verification (2026-12-31 11:09 UTC)

- Re-checked the pushed state: local `HEAD` and `origin/main` are the same commit (`15167cb` at check time); working tree was clean before this verification commit.
- `npm test` → **14/14 pass** again; offline mock smoke test `npm run demo:mock` → exit 0 (MOCK judge only, 2 attempts, 1 fix loop, clearly labeled non-Step-5 plumbing check).
- `dist/proofloop-0.1.0.zip` matches the working tree byte-for-byte across all 27 entries; `runs/demo/final-receipt/index.html` has 52 relative references and 0 missing assets; its `assets/video.mp4` sha256 equals `attempt-2/video.mp4`.
- Real Step 5 artifacts unchanged: run `pl-myb7w7bi-zv4q5`, attempt 1 FAIL 3/7 (`agent_claim_contradicted: true`), attempt 2 PASS 7/7, 3 Step 5 calls / 78,423 tokens, no mock verdicts; 60 s demo video sha256 matches the recorded hash. Full check log: `runs/resume-check.log`.

## 8. Remaining work / blockers (none block the core loop)

- **No core-loop blocker.** Real Step 5 claims + per-claim video verdicts + fix loop + receipt are proven and pushed.
- **Demo video:** the 60-second demo is recorded and committed locally (`demo/proofloop-demo-60s.mp4`, 60.0 s, 1280×720, H.264/AAC) via the deterministic builder `scripts/build-demo-video.py`; **only the YouTube upload remains** (requires Kaiser's YouTube channel login; README keeps the placeholder and links the local MP4 until then). Deadline Jan 6 2027 15:00 UTC. The local proof artifacts and receipts are already in `runs/demo/`.
- **Step 5 key:** the development proxy (`http://127.0.0.1:8654/v1`, restarted via `python3 ~/workspace/stepfun-proxy/run.py`) holds the vaulted key and may die on VM restart; this affects only development reruns, not the shipped plugin, which requires the user's own `STEP_API_KEY`. Never commit a key.
- **StepPage publishing** of `final-receipt/` is optional and not done.
- **Scope:** web apps only (v1), as specified.
