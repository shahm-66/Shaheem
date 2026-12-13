# SHAHM | شهم — project documentation

Repository-level documentation (English; UI strings stay Arabic). Start here.

| Folder | Purpose |
|---|---|
| [`project/`](project/OVERVIEW.md) | [Overview](project/OVERVIEW.md), [repository map](project/REPOSITORY_MAP.md), [status](project/STATUS.md) |
| [`decisions/`](decisions/INDEX.md) | [Where decisions live](decisions/INDEX.md), [implementation alignment 2026-12-02](decisions/IMPLEMENTATION_ALIGNMENT.md), [open questions](decisions/OPEN_QUESTIONS.md) |
| [`database/`](database/README.md) | PostgreSQL: the implemented R1–R8 schema (32 tables, local/test) and the wider design: schema, dictionary, constraints, transactions, read models, evolution, text ERD. **Current physical diagram: R8 in [`database/erd/`](database/erd/README.md)**. R3 and R2 are kept as history |
| [`backend/`](backend/README.md) | Entry point for the backend: what exists (R1–R8 and Slice C on local/test; Staging prepared, not deployed), architecture, implemented and proposed API contracts, authorization/sessions, realtime, local and Staging runbooks, **[editable diagrams](backend/diagrams/README.md)** (start at 00 START) |
| [`frontend/`](frontend/README.md) | [Web portals](frontend/web/README.md) and the [Captain app index](frontend/mobile/README.md) |
| [`quality/`](quality/VERIFICATION.md) | Verification log (commands and results) |
| [`changes/`](changes/CHANGELOG.md) | Changelog and one dated task record per task (latest: [documentation status and history corrections](changes/2026-12-14-documentation-status-and-history-corrections.md), [address of a tapped map point](changes/2026-12-13-point-address-lookup.md), [Google Maps audit and external navigation](changes/2026-12-13-google-maps-audit-and-navigation.md), [Captain number, Merchant page and password fields](changes/2026-12-13-admin-merchant-captain-number-password-ui.md), [Captain and Merchant lists by name](changes/2026-12-13-directory-name-order.md), [one-statement reads, search and sessions](changes/2026-12-13-query-search-and-sessions.md), [live Admin Captain management](changes/2026-12-13-admin-captain-management.md), [password underscore correction](changes/2026-12-13-password-underscore-correction.md), [password review, docs and diagrams](changes/2026-12-13-password-review-docs-and-diagrams.md), [password policy and confidentiality](changes/2026-12-12-password-policy-and-confidentiality.md), [Slice C and R7 review fixes](changes/2026-12-12-slice-c-r7-review-fixes.md), [Flutter `StringApi`](changes/2026-12-12-flutter-string-api.md), [Slice C and R7 implementation](changes/2026-12-11-slice-c-r7-implementation.md), [R7 and Slice C decisions](changes/2026-12-11-r7-slice-c-decisions.md), [Captain wallet policy](changes/2026-12-09-captain-wallet-policy.md), [login brand](changes/2026-12-08-login-brand-delivery.md), [delivery areas header](changes/2026-12-08-delivery-areas-top-level-add.md), [selective Omar web integration](changes/2026-12-08-omar-web-interface-integration.md), [live Admin Merchant management](changes/2026-12-08-admin-merchant-management.md), [live Merchant support without demo contacts](changes/2026-12-08-live-merchant-support.md), [main web login on the API](changes/2026-12-07-web-admin-login.md), the [Merchant order retry fix](changes/2026-12-07-merchant-order-retry-fix.md) and the [Slice C plan](changes/2026-12-07-slice-c-plan.md)) |

## Single-reference policy (D-A99)

- The **only approvals register** is [`mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md`](../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). It covers the whole project.
- Flutter docs stay in [`mobile_frontend/docs/`](../mobile_frontend/docs/README.md). They are not copied here.
- Each change updates, in the same task: the decision (when one changes), the owning document, the implementation status, [`changes/CHANGELOG.md`](changes/CHANGELOG.md) and [`quality/VERIFICATION.md`](quality/VERIFICATION.md). Database changes also update [`database/EVOLUTION.md`](database/EVOLUTION.md) and the dictionary/ERD.
- Record Planned / Implemented / Verified / Blocked separately. Never describe an old run as a new test.

## Standing documentation workflow (D-A102, owner 2026-12-02)

1. **Before every behaviour-changing task** read this index, the owning documents, the approvals register and the applicable project instructions (`web_frontend/CLAUDE.md`, `mobile_frontend/CLAUDE.md`). Use the current files, not memory or an earlier summary.
2. Identify the governing rules and their status. A new explicit owner instruction supersedes an older rule within its scope; stale docs are not a reason to refuse it.
3. **Every owner rule change** is recorded in the register in the same task: date, source, previous rule, new rule, scope, superseded IDs. Keep the old entry, marked superseded. Use the next free ID.
4. Keep proposals, implementation choices and open questions separate from approvals.
5. Update the owning docs, implementation status, changelog and verification evidence with the code. Database changes also sync schema, dictionary, constraints, the editable ERD in [`database/erd/`](database/erd/README.md) and [`database/EVOLUTION.md`](database/EVOLUTION.md). Record mobile impact in [`mobile_frontend/docs/project/PROJECT_STATUS.md`](../mobile_frontend/docs/project/PROJECT_STATUS.md).
6. Save one actual dated `.md` task record per task under this lowercase `docs/changes/` folder (never a second `Docs/` tree) and link it from the changelog. A chat reply is not a record.
