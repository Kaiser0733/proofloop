---
description: Verify a coding agent's "done" claim on a web app with recorded video proof and a Step 5 verdict
argument-hint: "[scenario.json] [request-file] [done-file]"
---
Use the ProofLoop workflow to verify the current web app before accepting any "done" claim. Arguments: ${@:-infer the request, the agent's done message, and the app start command from the conversation and repository files}.

Follow the `proofloop` skill (`skills/proofloop/SKILL.md`) exactly:

1. Write the original user request and the coding agent's done message to files (for example `runs/request.md` and `runs/done.md`). Do not trust the done message as evidence.
2. Ensure `scenario.json` covers the app's main flow adversarially: empty and invalid input, valid flow, refresh persistence, back/stop-halfway, second use, and a 390px phone viewport. Include the app start command so ProofLoop launches it.
3. Run the real Step 5 judge (never mock for a real verdict):
   `STEP_API_KEY=... node bin/proofloop.js verify --scenario <scenario.json> --request-file <request.md> --done-file <done.md> --judge step-5 --max-loops 3 --fix-cmd "<your coding agent fix command>" --out runs/proof --force`
   Or, if running one verification at a time: run `verify --judge step-5 --max-loops 1`, read `attempt-1/fix-instruction.md`, fix the app, and repeat up to 3 verification attempts total.
4. If the verdict is FAIL, read `attempt-N/fix-instruction.md`, fix every failed/unverified claim in the app, then re-run the exact same ProofLoop command. Never edit evidence, verdict, or video files. Stop after 3 verification attempts total and report remaining failures honestly.
5. If ProofLoop exits 1 with an `overall: "error"` / `judge_error: true` verdict (claims/recording/judge error or timeout), do not treat it as pass or as a claim failure: read `run.json` and the **VERIFICATION ERROR** receipt, resolve the runtime/API/app-start issue, and re-run the same verification. Never invent a Step 5 verdict.
6. If the verdict is PASS, open the receipt at `attempt-N/receipt/index.html` (or `runs/proof/final-receipt/index.html`) and report per-claim results with video timestamps. Offer to publish the receipt with StepPage when the user wants a shareable link.

Never claim a pass without `verdict.json` showing `"overall": "pass"` and `"judge": {"mode": "step-5", ...}`.
