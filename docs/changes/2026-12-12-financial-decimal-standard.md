# 2026-12-12 — Decimal for financial data (D-A117)

**Documentation only.** No code, test, schema, migration, package, API or app file changed. No build or test was run.

**Decision.** Every field uses the type that fits its business meaning. Decimal is only for financial data, in dinars, with precision and scale chosen per field. Full text: [D-A117](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), §1.20.

**Numbers.** D-A117 was the next free ID. The owner's package calls the commission snapshot decision D-A111; here it is D-A116.

**Replaced.** The integer-fils representation in D-A25, D-A49, D-A59, D-A74, D-A83, D-A105 and D-A116. The old text stays with a note. No business rule changed.

| Document | Content |
|---|---|
| [Decision](../backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md) | Scope, types per layer, proposed precision, API form, ownership |
| [Field inventory](../backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_FIELD_INVENTORY.md) | Every financial field found, with evidence |
| [Migration plan](../backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md) | Conversion, API rollout, checks, rollback, tests, phases |

**Found.** Eight stored columns in seven tables. No financial calculation on the server or in the app uses `double`.

## Clarification, same day

The owner confirmed that Decimal is only for financial data, that numeric fields are not converted in general, and that precision follows each field's needs. Effect on the documents:

- The goods amount is now proposed as `numeric(8,3)`, which is exactly its existing limit. It was `numeric(19,3)`.
- Earnings are calculated, not stored, so no precision is proposed.
- The other proposals stay, now with a reason for each field.
- The types of non-financial fields are listed in the decision document.

## Still open

- The half-fils tie-break and the rate limits.
- API shape, how long both forms are served, and whether a short stop is acceptable.
- The precision and scale values are proposals. No maximum delivery fee is approved, so the fee columns cannot be made smaller yet.

## Documents left as they are

`web_frontend/CLAUDE.md`, `mobile_frontend/CLAUDE.md` and other guides still say "integer fils". That is true of the current code; update them with the implementation. The R4.1 package, ERD files and dated records are history.
