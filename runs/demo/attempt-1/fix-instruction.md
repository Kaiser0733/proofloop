# ProofLoop fix instruction

- Verdict: **FAIL** — 4 of 7 claims not proven
- Agent claim contradicted by evidence: yes
- Run: pl-myb7w7bi-zv4q5 · Fix loop attempt: 1

Summary: The login remains broken: valid demo credentials receive a successful API response but trigger a client-side exception and the red error toast, never reaching /dashboard. Empty-form validation, invalid-credential handling, and the 390px layout work, but dashboard content, session persistence, and sign-out could not be demonstrated.

## Original request
Ledgerly's login is broken. When I enter the demo credentials (demo@ledgerly.test / ledger123) and click Sign in, I get a red "Something went wrong. Please try again." toast and I never reach the dashboard. Please fix the login flow:

- Valid demo credentials must sign in and land on /dashboard.
- The dashboard must show "Welcome back, Demo User" and the available balance of $4,250.00.
- Refreshing the dashboard must keep the signed-in session active.
- Invalid credentials must show the inline error "Invalid email or password." and stay on /login.
- Submitting an empty form must show inline validation errors ("Email is required." and "Password is required.") without sending a network request.
- The Sign out button on the dashboard must return to /login, and refreshing afterwards must not show the dashboard again.
- On a 390px phone viewport the login page must render without horizontal scrolling and the form must stay usable.

Keep the existing visual design.


## Claims that need work

### C1 — FAIL (video 00:06, 00:07, 00:15, 00:16, 00:19, 00:20, confidence 1)
- Claim: Signing in with demo@ledgerly.test and ledger123 lands on /dashboard.
- Observed: Both desktop valid-credential attempts and the mobile attempt POST to /api/login and receive HTTP 200 with the Demo User object, but the URL remains /login and the UI shows 'Something went wrong. Please try again.' The console reports 'Login failed: TypeError: Cannot read properties of undefined (reading 'split')' at app.js:121:38.
- Why it failed: The claimed navigation and dashboard rendering never occur despite exercising the exact valid credentials; a client-side exception directly contradicts the claimed successful login.
- Required fix: Fix the login success handler at app.js:121 so it does not call split on an undefined value. After a successful /api/login response, persist the authenticated session and navigate to /dashboard; verify the URL becomes /dashboard and the dashboard renders without the error toast or console exception.

### C2 — FAIL (video 00:07, 00:16, 00:20, confidence 1)
- Claim: The signed-in dashboard displays "Welcome back, Demo User" and an available balance of $4,250.00.
- Observed: No dashboard is reached after any valid sign-in attempt. The visible page remains the login form with the red 'Something went wrong. Please try again.' toast; neither 'Welcome back, Demo User' nor '$4,250.00' appears.
- Why it failed: The walkthrough exercised valid sign-in, but the prerequisite dashboard never rendered, so the claimed user-visible dashboard outcome is contradicted.
- Required fix: After repairing the login success path, render the authenticated dashboard with the exact text 'Welcome back, Demo User' and available balance '$4,250.00'. Verify both strings are visible immediately after successful sign-in.

### C3 — FAIL (video 00:08, 00:09, 00:16, 00:17, confidence 1)
- Claim: Refreshing the dashboard keeps the signed-in session active.
- Observed: Refreshes after both failed valid-login attempts remain on /login with empty fields. The dashboard was never reached, so no authenticated dashboard session was available to persist.
- Why it failed: The claimed persistence outcome cannot occur because sign-in fails before establishing a usable dashboard session; the exercised refresh flow returns to login.
- Required fix: Repair sign-in and store the authenticated session in persistent storage. Once /dashboard is reached, reload that URL and confirm the same dashboard remains visible with the user greeting and balance rather than redirecting to /login.

### C6 — UNVERIFIED (video 00:09, confidence 1)
- Claim: Clicking Sign out on the dashboard returns to /login, and refreshing afterwards does not show the dashboard.
- Observed: The Sign out action was skipped because #signout was absent while the app was still on /login after failed sign-in. A later refresh and direct /dashboard visit both show /login, but no dashboard Sign out button was ever clicked.
- Why it failed: The walkthrough never exercised the claimed dashboard sign-out flow; signed-out route guarding does not verify the button's behavior.
- Required fix: First repair valid sign-in so the dashboard is reachable. Then click the dashboard's Sign out button, confirm navigation to /login, reload the page, and confirm the dashboard is not displayed and direct /dashboard access remains redirected to /login.

## Claims that passed (keep them working; do not regress)
- C4: Invalid credentials display the inline error "Invalid email or password." and keep the user on /login. (video 00:04)
- C5: Submitting the empty login form displays "Email is required." and "Password is required." inline without sending a network request. (video 00:01, 00:02)
- C7: At a 390px phone viewport, the login page has no horizontal scrolling and the form remains usable. (video 00:17, 00:18, 00:19)

## Next step for the coding agent
1. Fix every failed/unverified claim above in the app code.
2. Re-run the exact same ProofLoop scenario (same request, same done claims) to re-record video evidence.
3. Stop when all claims pass, or stop after the configured maximum of 3 verification attempts total (initial + up to 2 fix loops) and report the remaining failures honestly.
