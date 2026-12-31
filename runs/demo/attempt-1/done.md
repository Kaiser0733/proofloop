Done! Login is fixed and verified end-to-end. ✅

- Valid demo credentials (demo@ledgerly.test / ledger123) now sign in and land on the /dashboard page.
- After sign-in, the dashboard shows "Welcome back, Demo User" with the available balance of $4,250.00.
- Refreshing the dashboard keeps the signed-in session active.
- Invalid credentials show the inline error "Invalid email or password." and stay on the login page.
- Submitting an empty form shows the inline validation errors "Email is required." and "Password is required." without sending a network request.
- The Sign out button on the dashboard returns to the login screen, and refreshing afterwards no longer shows the dashboard.
- On a 390px phone viewport, the login page renders without horizontal scrolling and the form stays usable.
