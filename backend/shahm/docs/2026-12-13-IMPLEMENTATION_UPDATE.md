# Implementation update to the R4.1 design package

Written 2026-12-13. The checksummed R4.1 files describe the design of 2026-12-03 and are kept unchanged. This page says where the project has moved on.

| R4.1 topic | Now |
|---|---|
| Implementation readiness | R1–R7 and Slice C1/C2 are implemented on local/test: 32 tables, nine migrations. Nothing is hosted |
| Password policy queue item | Resolved as D-P53: one rule for every new password, 8–128 characters |
| Captain accounts | Captains register themselves and an Admin approves (D-A103). Direct Admin creation is an operator and test path |
| Wallet rules | See the [D-A109 note](2026-12-09-WALLET_POLICY_UPDATE.md) |
| Dispatch | Admin queue and private offers are implemented (D-A117). Public rounds are not |
| External orders | Added after R4.1 (D-A114, D-A116) and implemented. D-P59 stays open: who pays and who receives the delivery fee |
| `order_assignments.end_reason` | Still planned; the column does not exist |
| Completion commission, pickup and delivery transitions, outbox, realtime | Still design |

Current sources: [backend status](../../../docs/backend/IMPLEMENTATION_STATUS.md) · [API contracts](../../../docs/backend/API_CONTRACTS.md) · [ERD and Class Diagram](../../../docs/backend/diagrams/README.md) · [physical R7 diagram](../../../docs/database/erd/README.md) · [decisions register](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md).

`05_DECISIONS_AND_REVIEWS.md` was edited in an earlier commit and no longer matches `SHA256SUMS.txt`. Every other listed file matches.

## Update 2026-12-14

The text above describes 13 December at R7. Since then:

- **The current baseline is R8:** ten migrations, 32 tables. `CaptainNumberR8` added the permanent Captain number (D-A120). Use the [R8 physical diagram](../../../docs/database/erd/README.md), not the R7 one.
- **The `Locations` module** looks up the address of a tapped map point (D-A124). It adds no table or migration.
- **The Captain app has no embedded map, route or travel time** (D-A123). `GoogleRoutesClient` and the pickup-route parts of R4.1 were never built and are dropped.
- **Availability, foreground location, private dispatch and arrival work over REST.** SignalR, push, the outbox and workers are still design ([status table](../../../docs/backend/REALTIME_AND_BACKGROUND_JOBS.md)).
- All of it is committed in `723fcd3`. Nothing is hosted.

**Checksums, full manifest rechecked:** 38 of 39 files match. `05_DECISIONS_AND_REVIEWS.md` was edited on 2026-12-07 in commit `a5eb83c`, after the manifest was made. This is a known later edit, not corruption. Do not regenerate the manifest or restore the file. [Both hashes](../../../docs/changes/2026-12-14-documentation-status-and-history-corrections.md#4-sha256-mismatch-in-the-r41-package).
