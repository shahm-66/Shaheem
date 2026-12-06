# Editable ERD (owner-designated location)

> **R3 is the proposed design.** Only the R1 authentication subset (migration `AuthIdentityR1`), the R2 Catalogue/Merchants/pricing subset (migration `CatalogueMerchantsPricingR2`) and the Captain registration table (migration `CaptainRegistrationR3`, D-A103 — not part of the R3 design drawing) are implemented, on local/test databases only; each has its own diagram below. Opening or validating a diagram does not prove transactions, composite FKs, privacy or exactly-once money effects.

| File | What it is |
|---|---|
| [`SHAHM_DATABASE_ERD_2026-12-02_R3.drawio`](SHAHM_DATABASE_ERD_2026-12-02_R3.drawio) | **Current editable ERD, revision R3 (2026-12-02).** Open in draw.io via File → Open. 11 pages |
| [`SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio`](SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio) | **What migration `AuthIdentityR1` actually created** (16 tables, 94 columns, 21 FKs, all RESTRICT), generated from the migrated database's catalog by [`tools/generate_implemented_erd.py`](tools/generate_implemented_erd.py). One page. Regenerate after each migration instead of editing by hand. Regenerated on 2026-12-05 after the generator fix (types from `format_type`): the only change is `admin_rating : numeric(3,2)`. The XML was checked as well-formed; it was not opened in draw.io during this task |
| [`SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio`](SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio) | **What R1 + R2 + `CaptainRegistrationR3` created** (24 tables, 153 columns, 37 FKs, all RESTRICT) — adds `accounts.captain_registration_requests` (D-A103). Generated on 2026-12-06 from a throwaway database migrated to R3 (PostGIS container) with the generator updated for the new table. Well-formed XML; not opened in draw.io during this task |
| [`SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio`](SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio) | **What R1 + R2 together created** (23 tables, 142 columns, 35 FKs, all RESTRICT), generated the same way from a database migrated to `CatalogueMerchantsPricingR2`. One page. Well-formed XML; not opened in draw.io during this task |
| [Backend diagram bundle](../../backend/diagrams/README.md) | R4.1 target ERD together with the R1 implementation view, published in the backend documentation |
| [`OPEN_IN_DRAWIO.html`](OPEN_IN_DRAWIO.html) | Shortcut that opens the same R3 diagram in draw.io (embeds this revision's data) |
| [`R3-2026-12-02-package/`](R3-2026-12-02-package/) | The owner's R3 handoff, unmodified: `schema.json`, `DATA_DICTIONARY_R3.md`, `CHANGELOG_R3.md`, `verification.json`, generator/validator scripts, the seven reference screenshots and `SHA256SUMS.txt` |

**R3 counts** (from the package's `verification.json`): 32 physical tables, 6 derived read models, 63 FKs, 250 editable stored-column cells on the master page, 302 fields in total.

**R3 vs R2:** only three columns — `reference.areas.aliases text[] NOT NULL DEFAULT '{}'`, `reference.areas.admin_notes text NULL`, `accounts.captains.admin_notes text NULL`. These were already recorded in the root docs on 2026-12-02 ([`../EVOLUTION.md`](../EVOLUTION.md)); R3 is the editable diagram that shows them. No bundle table and no separate subdivision table: a bundle writes ordinary `reference.areas` rows (subdivisions via `parent_area_id`) plus an audit event; a production command can use `idempotency_records` with `target_order_id = NULL`.

**History kept:** [`../baseline-R2-2026-12-01/`](../baseline-R2-2026-12-01/README.md) (R2 input). The owner's original R1 file is not stored in the repository; `CHANGELOG_R3.md` describes R1 → R3.

**Integrity:** every file of the package was checked against `SHA256SUMS.txt` when copied on 2026-12-02 (all OK). The `.drawio` and `OPEN_IN_DRAWIO.html` listed in the checksums sit one level up, in this folder. Do not edit the package files; record design changes in a new dated revision and in `../EVOLUTION.md`.

**Visual check:** the package's own report says the draw.io visual preview was not performed by its author. In this repository the file was copied and its checksum verified; it was not opened in draw.io during this task.
