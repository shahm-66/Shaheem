# 2026-12-12 — Captain wallet unit tests

The .NET unit test project exercises the wallet response mapping without a database. It covers an absent wallet, an empty ledger, signed balance limits, ordered debit metadata and exact conversion of a debit from its signed ledger value. PostgreSQL integration tests exercise the actual route, session isolation and the seven-day query.

Flutter adapter unit tests use a scripted HTTP client to cover exact values, empty history, optional fields, malformed replies, connectivity and server failures, and session refresh. Commission magnitudes now use `BigInt` in Flutter so the magnitude of the smallest signed ledger value displays exactly. The balance remains a signed integer.

[Verification](../quality/VERIFICATION.md#2026-12-12--captain-wallet-unit-tests).
