# Documentation status and history corrections

Date: 2026-12-14. **Documentation only.** Source: the owner's "Correct current documentation, preserve history, and refresh the new-chat handoff" request. No product rule changed, so the approvals register has no new decision. D-P59 (payer and recipient) and D-P65 stay open. OTP is out of scope.

## 1. Baseline

| Item | Value |
|---|---|
| Branch | `merge/yousef-omar` |
| HEAD, before and after | `723fcd37ce245abc42ee4986eb118bc115cab35c`, "bilding Mab", 2026-12-14 00:09 +03:00 |
| GitHub branch, checked live with `git ls-remote` on 2026-12-14 | The same commit |
| Working tree before the task | Only the untracked `shahem/` |
| Working tree after the task | The same, plus these documentation edits, **uncommitted** |

**Committed and pushed does not mean deployed.** No hosted environment or database exists, and no field trial has run.

Which commit holds which work, from the first commit of its source files:

| Work | Commit |
|---|---|
| R1 | `488c579` (2026-12-05) |
| R2 and the Staging preparation | `4cf748c` (2026-12-05) |
| R3 | `81354f3` (2026-12-06) |
| R4 | `a5eb83c` (2026-12-07) |
| R5 wallet | `019b611` (2026-12-09) |
| R6 | `05195c3` (2026-12-09) |
| C1, C2, R7, R8, password policy `_`, pagination (D-A119) | `52c4ba0` (2026-12-13) |
| External navigation (D-A123), address lookup (D-A124) | `723fcd3` (2026-12-14) |

## 2. What was corrected

| Was | Now | Where |
|---|---|---|
| Committed work described as uncommitted | The commit is named | [Status](../project/STATUS.md), [Backend status](../backend/IMPLEMENTATION_STATUS.md), [Backend architecture](../backend/ARCHITECTURE.md), [API contracts](../backend/API_CONTRACTS.md), [Staging](../backend/STAGING_RENDER.md), [diagrams](../backend/diagrams/README.md), [open questions](../decisions/OPEN_QUESTIONS.md), register §1.22–§1.24, [Web status](../frontend/web/IMPLEMENTATION_STATUS.md), [Flutter status](../../mobile_frontend/docs/project/PROJECT_STATUS.md) |
| "Nothing in this file is implemented" | A table of what is implemented and what is not | [Realtime and background jobs](../backend/REALTIME_AND_BACKGROUND_JOBS.md), [Backend index](../backend/README.md) |
| Module table without `Locations`; a planned pickup route in `Tracking` | `Locations` listed; the route marked as replaced by D-A123 | [Backend architecture](../backend/ARCHITECTURE.md) |
| "The canonical ERD is still R3"; the rating route "stays proposed" | R8 is the physical diagram; `PUT …/rating` is implemented | [Backend architecture](../backend/ARCHITECTURE.md) |
| R4.1 update note stopped at R7 and nine migrations | Dated addition: R8, ten migrations | [Update note](../../backend/shahm/docs/2026-12-13-IMPLEMENTATION_UPDATE.md) |
| Flutter inventory easy to read as current | A note says which parts are lasting rules and which are dated; package rows corrected | [Flutter architecture](../../mobile_frontend/docs/architecture/ARCHITECTURE.md) |
| `shahem/` and `src/` listed with the project folders | Listed separately as files on this computer that Git does not track | [Repository map](../project/REPOSITORY_MAP.md) |

**Dated task records, changelog entries and verification rows keep their wording.** "Uncommitted" was true when they were written. The two Maps records of 2026-12-13 got a dated note.

## 3. Realtime, dispatch and tracking

Checked in the source, without running anything.

- **Implemented:** Captain availability, foreground location, latest-location storage, the Admin queue, two-minute private offers with eligibility and acceptance, the active assignment, first arrival, and Merchant cancellation before arrival.
- **Not implemented:** public rounds, any background worker, outbox, SignalR, push, background GPS, and live tracking reads for Admin or Merchant. A search of the Backend source found no code for the server items.

## 4. SHA256 mismatch in the R4.1 package

Computed from the file bytes on 2026-12-14 with `shasum -a 256 -c SHA256SUMS.txt`. **All 39 entries were checked: 38 match and one does not.** No file is missing.

| `backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md` | SHA256 |
|---|---|
| Expected by the manifest | `db28b5146cdb3215c63111d4a44d51c5fd64a2ca03453145a5b00a698805593d` |
| Actual | `3919c18a8f321cc0c76dadc413731a1baff4065318504bd507fdcd6f4cb020fe` |

- **Cause:** the manifest records the package as first committed in `488c579` (2026-12-05). The file was edited afterwards in `a5eb83ca7a88dbfd14856e0f005570c985bd7c39`, "edit backend" (2026-12-07).
- **Meaning:** this is a documented later edit. It is not evidence of corruption, tampering or an API fault.
- **Left as it is:** neither the file nor the manifest was changed. The result says nothing about business approval or the state of the code.

## 5. Checks

| Check | Result |
|---|---|
| `git diff --check` | Clean |
| Markdown links and anchors in the changed files and the external handoff | **783 links checked, none broken** |
| Full checksum manifest | 38 of 39 match, see above |
| HEAD | Unchanged |
| Files changed | Documentation only |

**Application tests were not run**, because no code changed. The last results stay dated evidence: Backend 344 passed and Web 1259 passed, 5 skipped (2026-12-13, point address lookup); Flutter 1239 passed, 2 skipped (2026-12-13, Google Maps audit).

## 6. Limits

- Older sections of long documents still describe their own date. Only current summaries were corrected.
- The diagrams were not changed or opened.
- The new-chat handoff is kept outside the repository, in the owner's Codex workspace, and was updated with these results.
