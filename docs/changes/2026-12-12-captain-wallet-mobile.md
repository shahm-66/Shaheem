# 2026-12-12 — Connect the Captain app to its wallet read

Configured Flutter builds use the existing transport and Captain session for `GET /api/v1/captain/wallet`. The Wallet tab uses its existing load and refresh behavior. The app reads the exact fils strings and displays the server's seven-day commission window. Offline and API failures use the existing wallet error states.

The existing demo repository serves the demo. Real lifetime delivery statistics require the completing assignment and its immutable commission snapshot. Snapshot timing is open under D-P47, and the live app still reports statistics as unavailable.

[Verification](../quality/VERIFICATION.md#2026-12-12--captain-wallet-mobile).
