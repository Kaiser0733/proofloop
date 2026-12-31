# ProofLoop — StepUp Hackathon plan

Tagline: Done is a claim, video is proof.
Track: Step Code Plugins. Solo. Repo: Kaiser0733/proofloop.
Hackathon: 29 Dec 2026 – 8 Jan 2027. Registration resubmitted 2026-12-30 with ProofLoop.
Goal: top 5 minimum. Lesson from Meta hackathon: Freeline (read-only board) placed nowhere;
winners = one messy input, agent does full loop, verified real output.

## Product
Step Code plugin. When a coding agent claims done on a web app, ProofLoop:
1. Extracts claims from the agent's done message + original request into a checklist.
2. Starts the app, walks it in a real browser (Playwright) like an adversarial user:
   main flow, second time, stop halfway/back/refresh, empty+wrong input, phone viewport.
   Records video + screenshots + console/network/dead-click evidence (plain code).
3. Independent Step 5 judge (fresh call, sees only request + claims + video + evidence)
   returns per-claim pass/fail with timestamps.
4. Fail -> verdict goes back to coding agent as fix instruction, loop (max 3).
5. Ends with shareable receipt page (video, checklist, timestamps), publish via StepPage.

Scope v1: web apps only. No Android/desktop recording.

## Pieces
- Plugin shell: step.plugin.json (+ .claude-plugin/plugin.json compat), /proof command,
  skill teaching loop rules. Docs: platform.stepfun.ai/docs/en/step-code/customization/plugins
- Recorder: Node + Playwright script, deterministic.
- Judge: Step 5 API, native video input, strict JSON verdict schema.
- Receipt: static page generator.

## Build order
1. Recorder + judge loop on one demo app (broken login) — core proof.
2. Wrap as installable Step Code plugin; install Step Code CLI on VM, test real install.
3. Receipt page + StepPage publish.
4. Demo scenarios (2-3), README, 60s demo video.
5. Submit before 8 Jan; decision email watch on primary Gmail.

## Risks
- Step 5 API credits: $50 if accepted; account exists (primary Google) either way.
- VM Chromium screenshots hang (GPU wedge) — Playwright headless recording must be
  verified early; fallback: frames + ffmpeg stitch, or cloud browser.
- Judge reliability: hybrid evidence (console/network) under AI verdict; per-claim schema.
