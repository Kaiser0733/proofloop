# ProofLoop demo video v2 — build report

**Deliverable:** [`demo/proofloop-demo-v2.mp4`](demo/proofloop-demo-v2.mp4) — 71.6 s, 1920×1080, 30 fps, H.264 / AAC, built with **Remotion** (4.0.553) from the committed real Step 5 demo run artifacts. No mock footage, no invented numbers, no stock audio. YouTube upload was intentionally **not** performed (Kaiser uploads).

## Final file facts

| Field | Value |
| --- | --- |
| File | `demo/proofloop-demo-v2.mp4` (18,268,205 bytes ≈ 17.4 MiB) |
| SHA-256 | `c63380c734b520332fc3843da693dcaccb57e8470195b3a6ffb293922504262a` |
| Duration | 71.616 s (2148 frames @ 30 fps) — inside the 60–90 s target and 3 min hackathon limit |
| Video | H.264 (`yuv420p`), 1920×1080, 30 fps, 2,148 decoded frames, ~2.04 Mbit/s, `+faststart` |
| Audio | AAC stereo, 48 kHz, 192 kbit/s |
| Loudness | **−14.5 LUFS** integrated, LRA 2.2 LU, true peak **−1.8 dBFS** (EBU R128) |
| Silence check | **PASS** — no silence ≥ 0.25 s below −45 dB anywhere in the file (`silencedetect`) |
| Audio level windows | 0.25 s window RMS: min −23.2 dBFS (opening fade-in), median −16.2, max −11.9; last 0.25 s −18.3 dBFS |
| Tests | `npm test` → 14/14 pass |
| Verification log | [`runs/demo-video-v2-check.log`](runs/demo-video-v2-check.log) |

Verification was run with `remotion/scripts/verify-demo.sh demo/proofloop-demo-v2.mp4` (ffprobe, decoded frame count, EBU R128 loudness, silence detection, 0.25 s RMS coverage, SFX cue energy).

## What is in the 71.6 s edit

Few words, big type, raw attempt recordings front and center. Voice-over was skipped (optional in the brief; fewer words beats more).

| Time | Scene | Content and real source |
| --- | --- | --- |
| 0.0–4.8 s | **Hook** | "Done is a claim." → "claim." struck in red → "Video is proof." spring-slams in at 1.2 s with impact + underline. Opening frame is readable; hook completes before 1.5 s. |
| 4.8–10.4 s | **The claim** | Real agent done message: "Login is fixed and verified end-to-end." from `runs/demo/attempt-1/done.md`, with a `DONE ✓ / AGENT CLAIM` stamp and the source file path. |
| 10.4–22.8 s | **Attempt 1 · recording (FAIL)** | Real `runs/demo/attempt-1/video.mp4` in a browser-chrome window at real-time speed: valid credentials → red toast (real clip 5.2–8.3 s, zoom on toast at 6.4 s); second try → same toast (14.3–17.2 s); 390 px phone → same red toast (18.2–20.2 s, scaled portrait toast). Then the real keyframe `runs/demo/attempt-1/screenshots/04-after-valid-login.jpg` with the toast boxed, plus two real evidence cards: `POST /api/login → HTTP 200` with the actual response body (no token) and the real console error `Login failed: TypeError: Cannot read properties of undefined (reading 'split')` at `app.js:121:38`. |
| 22.8–31.6 s | **Step 5 verdict · FAIL** | Real `attempt-1/verdict.json`: huge red **FAIL**, **3 / 7 claims passed**, pills `FAIL 3 · UNVERIFIED 1 · PASS 3`, "agent claim contradicted on video", all 7 claims with real verdicts and real `MM:SS` timestamps (C1 00:06/00:07/00:15/00:16/00:19/00:20, C2 00:07/00:16/00:20, C3 00:08/00:09/00:16/00:17, C4 00:04, C5 00:01/00:02, C6 00:09, C7 00:17/00:18/00:19), plus the C1 console error footer. Judge metadata (`step-5`, 20.0 s, run `pl-myb7w7bi-zv4q5`). |
| 31.6–37.2 s | **Fix instruction** | Real `attempt-1/fix-instruction.md` / `verdict.json`: `app.js:121`, the real error line, the real required-fix excerpt ("After a successful /api/login response, persist the authenticated session and navigate to /dashboard…") and the 3-step fix loop (verdict → fix-instruction.md → attempt 2). |
| 37.2–48.4 s | **Attempt 2 · recording (PASS)** | Real `runs/demo/attempt-2/video.mp4`: valid sign-in → dashboard with "$4,250.00" (clip 5.1–8.5 s, green ring on balance card); Sign out → `/login` (clip 8.4–10.8 s, sign-out button ringed, address bar switches to `/login`); 390×844 phone viewport login → real mobile dashboard (clip 21.5 s→end cropped to the recorded 390×844 portrait column inside a phone frame, then held on the real native 390×844 keyframe `attempt-2/screenshots/15-mobile-dashboard.jpg` with balance ring and check badge). Real check shown: `scrollWidth=390, innerWidth=390`, C7 PASS timestamps 00:22/00:23/00:24. |
| 48.4–56.8 s | **Step 5 verdict · PASS** | Real `attempt-2/verdict.json`: huge green **PASS** with confetti, **7 / 7 claims passed**, pills `PASS 7 · FAIL 0 · UNVERIFIED 0`, "agent claim confirmed on video", all 7 claims with real PASS timestamps (C1 00:07/00:08, C2 00:08, C3 00:09/00:21, C4 00:05, C5 00:02, C6 00:10, C7 00:22/00:23/00:24), footer "Every claim verified on video." + 0 page errors · 0 dead clicks · 15 keyframes. |
| 56.8–64.6 s | **Receipt** | Real render of `runs/demo/final-receipt/index.html` (full-page 1440×9447 PNG captured with Playwright via `remotion/scripts/screenshot-receipt.mjs`) panning through the real hero PASS summary → claim checklist → evidence notes & keyframes. Left copy: "Receipt. Every claim. Every timestamp. One static HTML file." + 7 green checks + "real Step 5 verdict · no mock data". |
| 64.6–71.6 s | **End card** | ProofLoop logo mark, "ProofLoop", "Done is a claim. Video is proof.", URL pill **github.com/Kaiser0733/proofloop**, "Step Code plugin · Step 5 judge · MIT", "Built by Kaiser0733 · real run pl-myb7w7bi-zv4q5". |

## Real-artifact traceability

Every number, quote, frame and timestamp in the video comes from committed files under `runs/demo/` and is injected into the composition through `remotion/src/generated/run-data.json`, generated by `remotion/scripts/sync-assets.mjs`:

- **Recordings:** `runs/demo/attempt-1/video.mp4` (20.2 s, 10 fps, 1280×720), `runs/demo/attempt-2/video.mp4` (24.9 s, 10 fps, 1280×720). Shown at real-time speed, unedited frames, upscaled into a 1632×918 window; zoom and callouts are CSS transforms/overlays on the real video element. Toast timing (attempt 1: 6.4–7.7 s, 15.1–16.2 s, 18.9–20.1 s) and dashboard timing (attempt 2: 6.7 s, sign-out 8.6–8.9 s, mobile dashboard 23.6 s) were measured frame-by-frame from the real recordings before positioning rings/captions.
- **Keyframes:** `attempt-1/screenshots/04-after-valid-login.jpg` (evidence beat) and `attempt-2/screenshots/15-mobile-dashboard.jpg` (native 390×844 hold frame).
- **Verdicts & claims:** `attempt-1/verdict.json` (FAIL, 3 pass / 3 fail / 1 unverified), `attempt-2/verdict.json` (PASS, 7 pass / 0 fail / 0 unverified), `claims.json`; labels C1–C7 are short editorial names for the real claims, timestamps are verbatim.
- **Evidence:** `attempt-1/evidence.json` — `POST /api/login` at 6324 ms → 200 with response body `{"ok":true,"user":{"email":"demo@ledgerly.test","name":"Demo User","plan":"Pro"}}`; console error at 6338 ms `Login failed: TypeError: Cannot read properties of undefined (reading 'split')` at `app.js:121:38`. Attempt 2: 0 page errors, 0 dead clicks, 15 keyframes, check `no-horizontal-overflow` passed (`viewport=390x844, scrollWidth=390, innerWidth=390`).
- **Fix instruction:** `attempt-1/fix-instruction.json` / `.md` (C1 required fix text rendered verbatim, including the "verify the URL becomes /dashboard…" clause).
- **Receipt:** `runs/demo/final-receipt/index.html` rendered as-is by Playwright into `receipt-full.png` (`receipt-top.png` also generated). No retouching or mock data.

## Motion, determinism, audio

- **Stack:** Remotion 4.0.553 + React 19 + TypeScript; composition `ProofLoopDemo` at 1920×1080 / 30 fps / 2148 frames (`remotion/src/Root.tsx`, `remotion/src/timeline.ts`, `remotion/src/ProofLoopDemo.tsx`).
- **Determinism:** no `Math.random`, no `Date.now`, no timers. All animation uses `spring()` physics and clamped `interpolate()`; confetti/particles use a deterministic hash of the particle index; the audio is synthesized from fixed oscillators plus a fixed `numpy` seed (`20261231`). Fonts (Space Grotesk, Inter, JetBrains Mono latin woff2) are pinned locally in `remotion/public/fonts/`.
- **Music bed:** original, fully synthesized 100 BPM bed (`remotion/scripts/make_audio.py`) running from frame 0 to the final frame: ambient pad/sub intro, groove for claim/attempt 1, dark half-time drop on FAIL, build-up through the fix loop, lift for attempt 2, brighter peak for PASS, laid-back receipt groove, resolved F-major end cadence. It is never muted or ducked to zero anywhere; the only fade is a 15 ms anti-click at the start and a 260 ms tail at the very end.
- **SFX:** 9 synthesized cues (`impact`, `whoosh`, `error`, `fail`, `chime`, `pop`, `tick`, `riser`, `logo`) placed on scene transitions, hook line slam, claim stamp, all three broken-login toasts, evidence cards, verdict slams, row reveals, fix-loop steps/riser, attempt 2 dashboard/sign-out/phone cuts, receipt chip, and end-card logo. Cue energy peaks are listed in `runs/demo-video-v2-check.log`.
- **Mastering:** Remotion renders the mix, then `remotion/package.json` applies a deterministic `volume=2.5dB` audio master (video stream copied) and `+faststart` so the final is −14.5 LUFS / −1.8 dBFS true peak.

## Still-frame and rendered-video review

1. **Pre-render stills** (`npx remotion still … --frame=N`) were rendered and visually inspected for 30+ frames covering every scene and beat: hook (0, 12, 60), claim (234), attempt 1 toast zooms (356, 517), evidence (612), FAIL early/settled (704/824), fix (1078), attempt 2 dashboard/sign-out/phone (1186, 1224, 1236, 1350, 1360, 1410), PASS early/settled (1474, 1582), receipt scroll stops (1754, 1834, 1904), end card (2038, 2147).
2. **Fixes found from still inspection:** mobile hold frame had been mis-scaled (the real keyframe is native 390×844, not 1280×720) and was corrected; phone check rows were re-timed so they pop in with the dashboard; dynamic island removed so it never covers real app UI; attempt-1 captions moved to top-right and compacted so they no longer cover the Sign in button or toast ring; evidence toast ring enlarged; fix card secondary sentence added; receipt chip moved out of the way of C7/keyframes; receipt chip copy no longer wraps; verdict rows start earlier.
3. **Final MP4 inspection:** 21 frames were extracted from the encoded `demo/proofloop-demo-v2.mp4` (0.5, 1.8, 6.8, 11.9, 15.3, 17.5, 20.0, 23.6, 28.0, 33.0, 36.0, 38.9, 41.5, 44.5, 47.0, 49.5, 53.5, 58.2, 62.5, 66.5, 71.4 s) and reviewed as a contact sheet; the phone footage→keyframe hold seam at 46.3–46.7 s was also inspected at full resolution and is clean (video clamps on its last frame before the real keyframe hold).

## Rebuild

```bash
cd remotion
npm install
npx remotion browser ensure     # Chrome Headless Shell for Remotion (or set REMOTION_BROWSER_EXECUTABLE)
npm run audio                   # regenerate deterministic music + SFX (Python 3 + numpy + ffmpeg)
npm run render                  # sync real artifacts + receipt screenshot → render → master → out/proofloop-demo-v2.mp4
cp out/proofloop-demo-v2.mp4 ../demo/proofloop-demo-v2.mp4
../remotion/scripts/verify-demo.sh ../demo/proofloop-demo-v2.mp4
```

`remotion/public/artifacts/` (copied attempt videos/screenshots + receipt screenshots) is git-ignored and regenerated by `npm run sync` from `runs/demo/`; `remotion/public/audio/` and `remotion/public/fonts/` are committed.

## Notes / limits

- Source recordings are the real 1280×720 10 fps recorder output; upscaling them into the 1080p composition is intentional and authentic (no synthesized or mock UI frames).
- Voice-over is omitted by design (optional in the brief); all on-screen wording is minimal, with the verbatim agent claim, real error strings, real claim timestamps and the real fix excerpt carrying the story.
- The earlier 60 s cut (`demo/proofloop-demo-60s.mp4`, `scripts/build-demo-video.py`) is left in the repo for history; README now points to v2.
- No YouTube upload was made (per brief; requires Kaiser's channel). The README YouTube placeholder remains.
