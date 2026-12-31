# ProofLoop build — StepUp ACCEPTED, $50 Step 5 credits landed 2026-12-30
Read PLAN.md in cwd first. Deadline: demo YouTube link in repo README by Jan 6 2027 15:00 UTC. Aim top 5.

Build order (do all, in order, report in REPORT.md):
1. Core loop first: recorder (Node+Playwright, video+screenshots+console/network evidence) + Step 5 judge (strict JSON per-claim verdict with timestamps) on one demo app with a broken login. Prove: agent claims done -> ProofLoop catches the lie on video.
   - VM Chromium screenshots hang (GPU wedge): test Playwright headless video recording EARLY. Fallbacks: frame capture + ffmpeg stitch, or CDP screencast. Pick what works, document.
   - Step 5 API key: kaiser creates it; if no key available to you, build judge against a mock + exact request shape from StepFun docs, and flag key as blocker in REPORT.md. Never invent a key.
2. Wrap as Step Code plugin: step.plugin.json, /proof command, skill file. Check docs platform.stepfun.ai/docs/en/step-code/customization/plugins. Install Step Code CLI on VM if possible, test real install.
3. Receipt page generator (static HTML: video, checklist, timestamps, verdicts).
4. Repo Kaiser0733/proofloop: push code, English README with tagline "Done is a claim, video is proof", install + usage, demo section placeholder for YouTube link.
5. Fix loop: fail verdict -> fix instruction format, max 3 loops, in plugin skill + code where feasible.

Rules: attribution Kaiser0733 only. No fake results — every claim in REPORT.md backed by a file/log/video that exists. Web apps only v1.

## Step 5 key WIRED (2026-12-30 21:45 IST)
Key in secure vault, local proxy http://127.0.0.1:8654/v1 (OpenAI-compatible, model step-5), verified live "ok". Judge calls go through this proxy during development. In shipped plugin, users supply their own STEP_API_KEY env; never hardcode ours. Proxy dies on VM restart: restart python3 ~/workspace/stepfun-proxy/run.py.

## Credit discipline (kaiser 2026-12-30 21:45 IST)
Do not waste Step 5 credits. Anything testable with other models (Jarvislabs 1214, Adaption 1017, mocks) gets tested there first. Step 5 calls only for: real judge verdicts in the actual loop, demo runs, and final verification. The $50 must last to Jan 6 demo.
