# Data retention inventory

**Status on 2026-12-15: no retention rule is approved, so no cleanup is implemented.** Every record class below is kept.
Proposals are for the owner's decision (D-P68 operational records; D-P50 accounts and customer data; D-P65 Google-derived
points). Task record: [stabilization and production readiness](../changes/2026-12-15-stabilization-and-production-readiness.md).

Facts are from the R9 schema (foreign keys are all `RESTRICT`) and the source.

| Table | Purpose | Created / expires | Data class | Replay | Referenced by | Indexes useful for cleanup | Cleanup today | Proposal (not approved) |
|---|---|---|---|---|---|---|---|---|
| `auth.refresh_tokens` | Refresh rotation; a used token detects reuse and revokes the family | `created_at`, `expires_at`, `used_at`, `revoked_at` | Security (hash only) | Reuse detection needs the used tokens of a **live** session | Itself (`replaced_by_token_id`) | `ix_refresh_tokens_session` | None | Delete a session's tokens once the session has been expired or revoked for 30 days. About one row per 15 minutes per active app, so the fastest-growing table |
| `auth.user_sessions` | Who is signed in; revocation | `created_at`, `expires_at`, `revoked_at` | Security, personal (device type) | — | `refresh_tokens`, `system.audit_events.session_id`, `tracking.captain_latest_locations` | `ix_user_sessions_user_revoked` | None | Keep while an audit row or the latest location refers to it; otherwise delete 90 days after expiry. Depends on the audit rule |
| `system.idempotency_records` | Exact replay of a command's answer for the same key | `created_at`, `completed_at` | May hold personal data in the stored answer (passwords are never stored) | **No time window today**: a key replays forever | — | `uq_idempotency_actor_command_key` (no time index) | None | Approve a replay window (for example 7 days, longer than any client retry), then delete older completed rows in batches; needs an index on `created_at` |
| `orders.delivery_quotes` | Fee promise for 15 minutes (D-P55) | `created_at`, `expires_at` | Commercial | Used once by an order | `orders.orders.quote_id` (one per order) | `ix_delivery_quotes_merchant_created` | None | Delete expired quotes **not used by an order**, older than 7 days. A used quote stays with its order |
| `dispatch.order_offers` | Offer history | `created_at`, `expires_at`, `responded_at` | Operational | — | `orders.order_assignments`, `orders.order_events` | `ix_order_offers_order_created` | None | Keep with the order (history refers to it) |
| `orders.orders`, `order_events`, `order_assignments` | The order and its append-only history | `created_at` | Operational, personal (customer name, phone, notes, external address) | — | Wallet entries, each other | — | None | Keep; anonymise customer fields after a period once D-P50/D-P65 are decided. Never delete history to save space |
| `tracking.captain_latest_locations` | One latest fix per Captain (no history) | `received_at` | Precise location (personal) | — | — | Primary key | Replaced in place | Decide whether a stale fix is cleared (for example after 24 h); D-P65 covers Google-derived points, this one comes from the device |
| `finance.wallets`, `wallet_entries`, `wallet_recharges` | Ledger | `created_at` | **Financial** | Keys per operation | Orders | — | None | **Keep** (financial record; legal period to be stated by the owner) |
| `system.audit_events` | Append-only evidence | `occurred_at` | **Audit**, personal ids | — | — | `ix_audit_events_occurred_at` | None | **Keep** until the owner sets an audit retention period; then delete by `occurred_at` in batches |
| `accounts.captain_registration_requests`, `auth.username_reservations` | Registration review; usernames are never reused (D-P45) | `submitted_at`, `reserved_at` | Personal | — | Users | — | None | Keep (decision D-P45/D-P50) |

## When a rule is approved

Implement only the approved classes, each with: bounded batches (for example 1,000 rows) on an indexed predicate; a short
transaction per batch; safe to repeat; one runner at a time across instances (a PostgreSQL advisory lock taken with
`pg_try_advisory_lock`, skipped when held); counts, duration and errors in telemetry without row contents; and tests that
financial, audit and still-referenced rows are never deleted. No scheduler exists in the API today; the smallest choice is a
hosted service in the API process or the host's cron calling an operator command. No Redis or queue.
