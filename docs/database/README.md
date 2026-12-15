# Database documentation

> **Current: 32 tables through R10 (2026-12-15), local/test only.** The physical diagram is [R10 in `erd/`](erd/README.md). R10 (`PickupSourceR10`, D-A128) adds `accounts.merchant_pickup_locations.source`; R11 (`OrderWriteGuardR11`, D-A129) adds only triggers that refuse real-order writes on databases not marked synthetic; R12 (`OrderWriteGuardHardeningR12`) hardens their function (immutable snapshots and history, D-A91 cancellation) without a table or column change. R9 (`GovernorateCatalogueR9`, D-A125) seeds the twelve governorates and adds `reference.governorates.sort_order`. Migrations after R4: `FinanceWalletR5`, `FinanceRechargeMethodOptionalR6`, `DispatchPrivateOfferC1`, `OrderArrivalCancellationC2`, `OrdersAdminExternalR7`, `CaptainNumberR8` ([SCHEMA](SCHEMA.md)). The rest of this note describes the first four.
>
> **First four slices: R1 (authentication), R2 (Catalogue, Merchants, pricing), R3 (Captain registration requests, D-A103) and R4 (orders subset, delivery quotes, assignments, display numbers, D-A104–D-A106).** The EF Core migrations `AuthIdentityR1` (16 tables; see [`SCHEMA.md`](SCHEMA.md#implemented-subset--migration-authidentityr1-2026-12-04-localtest)), `CatalogueMerchantsPricingR2` (+7 tables and PostGIS; see [`SCHEMA.md`](SCHEMA.md#implemented-subset--migration-cataloguemerchantspricingr2-2026-12-05-localtest)) `CaptainRegistrationR3` (+1 table; see [`SCHEMA.md`](SCHEMA.md#implemented-subset--migration-captainregistrationr3-2026-12-06-localtest)) and `OrdersR4` (+3 tables, +1 column; see [`SCHEMA.md`](SCHEMA.md#implemented-subset--migration-ordersr4-2026-12-06-localtest)) have been applied to disposable local/test databases only; no hosted or production database has them. Everything else here is the **proposed** PostgreSQL design for the approved stack (ASP.NET Core Identity + EF Core Npgsql + PostGIS), derived from the owner's R2 baseline. **The current editable design ERD is R3 (2026-12-02) in [`erd/`](erd/README.md)**, the owner-designated location; the implemented subset has its own diagram there.

| File | What it answers |
|---|---|
| [`SCHEMA.md`](SCHEMA.md) | The table list by schema, what is stored vs derived, the counts |
| [`DATA_DICTIONARY.md`](DATA_DICTIONARY.md) | Every column: type, null, keys/constraints, meaning (generated from the R2 JSON + marked additions) |
| [`RELATIONSHIPS_AND_CONSTRAINTS.md`](RELATIONSHIPS_AND_CONSTRAINTS.md) | The foreign keys, delete/update rules, uniques, checks, partial indexes |
| [`BUSINESS_TRANSACTIONS.md`](BUSINESS_TRANSACTIONS.md) | Accept, arrive, cancel, pick up, start, complete, recharge, scheduled start: locks, checks, writes, idempotency |
| [`READ_MODELS.md`](READ_MODELS.md) | The 6 derived reads and the screen → source map |
| [`EVOLUTION.md`](EVOLUTION.md) | Changes from the R2 baseline and the change log of this design |
| [`BACKUP_AND_RESTORE.md`](BACKUP_AND_RESTORE.md) | Provider-neutral backup/restore runbook, owner choices, the local restore check (2026-12-15) |
| [`RETENTION.md`](RETENTION.md) | What each table keeps and for how long; nothing is deleted until D-P68/D-P50/D-P65 are decided |
| [`diagrams/ERD.md`](diagrams/ERD.md) | Text (Mermaid) ERD generated from the baseline + additions |
| [`erd/`](erd/README.md) | **Current editable draw.io design ERD (R3, 2026-12-02)**, the unmodified R3 package, and the **implemented R1**, **R1 + R2**, **R1 + R2 + R3** and **R1–R4** diagrams, through the **current R9** |
| [`baseline-R2-2026-12-01/`](baseline-R2-2026-12-01/README.md) | The dated R2 input files (historical) |

Ground rules used throughout: money in integer fils (`bigint`), time as `timestamptz` in UTC shown in Asia/Amman, server time for business events, coordinates as `geography(Point,4326)` and never (0,0), append-only history and ledger, no `ON DELETE CASCADE` that touches money or history.

**Maintenance:** any change updates `EVOLUTION.md`, the affected dictionary rows, the editable ERD in [`erd/`](erd/README.md) (new dated revision), the text ERD, the transaction/read-model docs and [`../changes/CHANGELOG.md`](../changes/CHANGELOG.md) in the same task. Regenerate the dictionary/ERD with the generator described in `EVOLUTION.md`, then re-apply hand edits.
