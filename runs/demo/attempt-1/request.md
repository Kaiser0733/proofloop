Ledgerly's login is broken. When I enter the demo credentials (demo@ledgerly.test / ledger123) and click Sign in, I get a red "Something went wrong. Please try again." toast and I never reach the dashboard. Please fix the login flow:

- Valid demo credentials must sign in and land on /dashboard.
- The dashboard must show "Welcome back, Demo User" and the available balance of $4,250.00.
- Refreshing the dashboard must keep the signed-in session active.
- Invalid credentials must show the inline error "Invalid email or password." and stay on /login.
- Submitting an empty form must show inline validation errors ("Email is required." and "Password is required.") without sending a network request.
- The Sign out button on the dashboard must return to /login, and refreshing afterwards must not show the dashboard again.
- On a 390px phone viewport the login page must render without horizontal scrolling and the form must stay usable.

Keep the existing visual design.
