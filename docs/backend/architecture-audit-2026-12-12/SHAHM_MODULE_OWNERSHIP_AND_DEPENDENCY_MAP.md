# SHAHM module ownership and dependency map

**Date:** 2026-12-12. **Describes:** the backend working tree on `New-Omar` (HEAD `05195c3` plus uncommitted work). Finding numbers refer to the [compliance report](SHAHM_BACKEND_ARCHITECTURE_COMPLIANCE_REPORT.md#11-findings).

**Common to all modules:** one project, one shared `ShahmDbContext`, central migrations. **No module publishes or consumes an event**, because events are NOT IMPLEMENTED.

## 1. Actual dependency graph

Solid: through a contract. Dashed: without one. The label on each solid arrow is the contract.

```mermaid
flowchart TB
    ORD["Orders"] -->|"IMerchantBranches"| ACC["Accounts"]
    ORD -->|"IMerchantOrdering"| PRC["Pricing"]
    PRC -->|"IMerchantBranches"| ACC
    ACC -->|"IAccountProvisioning, UserReferences"| IDN["Identity"]
    ACC -->|"wallet provisioner and reader"| FIN["Finance"]
    ACC -->|"availability provisioner and reader"| TRK["Tracking"]
    ACC -->|"IMerchantOrderReader"| ORD
    FIN -->|"IOrderLabelReader"| ORD
    FIN -->|"IAccountNameReader"| IDN
    IDN -->|"ICaptainActiveDeliveryReader"| ORD
    ACC -.->|"entities"| CAT["Catalogue"]
    ACC -.->|"entities, UsernameRules, ShahmRoles"| IDN
    PRC -.->|"entities"| CAT
    PRC -.->|"db.Users"| IDN
    ORD -.->|"PhoneNumbers"| ACC
```

Not drawn: all modules → Platform; endpoints → `Identity.Security` for the current session; Platform → Identity and Accounts (AF-11); Dispatch, which has no code.

## 2. Ownership map

```mermaid
flowchart LR
    subgraph S["One PostgreSQL database, one ShahmDbContext"]
        direction TB
        auth[("auth")]
        accounts[("accounts")]
        reference[("reference")]
        pricing[("pricing")]
        orders[("orders")]
        finance[("finance")]
        tracking[("tracking")]
        system[("system")]
    end
    IDN["Identity"] --> auth
    IDN -->|"user_profiles only"| accounts
    ACC["Accounts, including Merchants"] --> accounts
    CAT["Catalogue"] --> reference
    PRC["Pricing"] --> pricing
    ORD["Orders"] --> orders
    FIN["Finance"] --> finance
    TRK["Tracking"] --> tracking
    PLT["Platform"] --> system
    DSP["Dispatch: NOT IMPLEMENTED, no schema"]
```

## 3. Tables

| Owner | Tables |
|---|---|
| Identity | `auth.users`, `roles`, `user_roles`, `user_claims`, `user_logins`, `user_tokens`, `role_claims`, `user_sessions`, `refresh_tokens`, `username_reservations`; sequence `auth.user_number_seq`; `accounts.user_profiles` |
| Accounts | `accounts.captains`, `merchants`, `merchant_pickup_locations`, `captain_registration_requests` |
| Catalogue | `reference.governorates`, `areas`, `merchant_categories` |
| Pricing | `pricing.merchant_area_prices`, `merchant_area_coverage` |
| Orders | `orders.delivery_quotes`, `orders`, `order_assignments`; sequence `orders.order_number_seq` |
| Finance | `finance.wallets`, `wallet_recharges`, `wallet_entries`, `commission_settings` |
| Tracking | `tracking.captain_availability` |
| Platform | `system.audit_events`, `idempotency_records`, and the migration history |

## 4. Foreign keys between modules

These are database relationships, not calls. A module using the same database is not counted as a dependency.

| From ↓ to → | Identity | Accounts | Catalogue | Orders | Total |
|---|---|---|---|---|---|
| Accounts | 7 | | 2 | | 9 |
| Pricing | 2 | 2 | 2 | | 6 |
| Orders | 2 | 4 | 2 | | 8 |
| Finance | 3 | 1 | | 1 | 5 |
| Tracking | 1 | 1 | | | 2 |
| Platform | 4 | | | | 4 |
| **Total** | **19** | **8** | **6** | **1** | **34** |

They form no cycle between modules. All use `Restrict`. Source: the `*Configuration.cs` files.

## 5. Modules

### Identity

| | |
|---|---|
| Responsibility | Sign-in, sessions, refresh rotation, passwords, usernames, roles, account status |
| Domain | `ShahmUser`, `ShahmRole`, `UserSession`, `RefreshToken`, `UsernameReservation`, `UserProfile`, `UsernameRules` |
| Public contracts | `IAccountProvisioning`, `IAccountNameReader`, `UserReferences` |
| Outgoing | Orders (`ICaptainActiveDeliveryReader`) |
| Incoming | Accounts, Finance; Pricing without a contract; Platform |
| Boundary risks | Entities read directly by Accounts and Pricing (AF-09, AF-10). `IAccountProvisioning` returns an HTTP-aware failure type (AF-14) |
| Minimal correction | Extend the reader; own the "can this account be suspended" interface (P-7, P-9) |

### Accounts, including Merchants

| | |
|---|---|
| Responsibility | Captain profiles and ratings, Captain registration and approval, Merchant branches and pickup points |
| Domain | `Captain`, `CaptainRegistrationRequest`, `Merchant`, `MerchantPickupLocation`, `MerchantRules`, `PhoneNumbers` |
| Public contracts | `IMerchantBranches` |
| Outgoing | Identity, Finance, Tracking, Orders by contract; Catalogue and Identity entities directly |
| Incoming | Orders, Pricing; Orders also without a contract |
| Boundary risks | The most connected module. Registration uses Identity correctly for every write; its Admin list joins `db.Users` |
| Minimal correction | Own the order-count interface (P-7); use a Catalogue contract (P-8) |

Merchants has no module of its own. Branch data has one owner and one contract, so this is acceptable. Splitting it would be worthwhile only if Merchant features grow independently.

### Catalogue

| | |
|---|---|
| Responsibility | Governorates, areas, subdivisions, Merchant categories |
| Domain | `Governorate`, `Area`, `MerchantCategory`, `CatalogueLimits` |
| Public contracts | **None** |
| Outgoing | Only the session from Identity |
| Incoming | Accounts and Pricing, both directly on entities |
| Boundary risks | A change to `Area` can break two other modules; the "usable area" rule is written twice outside Catalogue (AF-08) |
| Minimal correction | One read contract (P-8) |

### Pricing

| | |
|---|---|
| Responsibility | Delivery fee per branch and destination, coverage, price copy, the ordering eligibility rule |
| Domain | `MerchantAreaPrice`, `MerchantAreaCoverage`, `FeeRules` |
| Public contracts | `IMerchantOrdering` |
| Outgoing | Accounts by contract; Catalogue and Identity directly |
| Incoming | Orders |
| Boundary risks | Merchant data is read correctly through `IMerchantBranches`. Usernames are not (AF-10). Its contract exposes an Accounts type (AF-14) |
| Minimal correction | Use `IAccountNameReader` (P-4) and the Catalogue contract (P-8) |

### Orders

| | |
|---|---|
| Responsibility | Quotes, immediate order creation, order reads. Lifecycle NOT IMPLEMENTED |
| Domain | `DeliveryQuote`, `Order`, `OrderAssignment`, `OrderStatuses`, `OrderRules`, `OrderReferences` |
| Public contracts | `IMerchantOrderReader`, `ICaptainActiveDeliveryReader`, `IOrderLabelReader` |
| Outgoing | Accounts, Pricing by contract; Accounts' `PhoneNumbers` directly |
| Incoming | Accounts, Finance, Identity |
| Boundary risks | Both above and below Accounts, Identity and Finance in the graph (AF-07). Creation logic is in the endpoint (AF-05) |
| Minimal correction | P-2, P-4, P-7 |

### Finance

| | |
|---|---|
| Responsibility | Wallets, append-only ledger, recharges, Admin debits, the commission rate and formula |
| Domain | `Wallet`, `WalletRecharge`, `WalletEntry`, `CommissionSettings`, `CaptainWalletRules`, `CommissionRules` |
| Public contracts | `ICaptainWalletProvisioner`, `ICaptainWalletReader`; `ICaptainWorkEligibility` and `ICommissionTermsProvider`, which nobody calls yet |
| Outgoing | Orders, Identity |
| Incoming | Accounts. Orders will be added by D-A116 |
| Boundary risks | Ledger posting is private to an endpoint (AF-05). Rate history depends on audit JSON (AF-13) |
| Minimal correction | P-3, P-7 |

### Tracking

| | |
|---|---|
| Responsibility | Captain availability. Availability command and location NOT IMPLEMENTED |
| Domain | `CaptainAvailability` |
| Public contracts | `ICaptainAvailabilityProvisioner`, `ICaptainAvailabilityReader` |
| Outgoing | None |
| Incoming | Accounts |
| Boundary risks | None. The cleanest module |
| Minimal correction | None |

### Dispatch

NOT IMPLEMENTED: the folder holds only `.gitkeep`. Intended ownership, from the [dispatch design](../proposals/2026-12-12-dispatch-engine-design.md#11-module-ownership): settings, attempts, batches, offers, acceptance and the Admin queue. Orders keeps order status and assignments; Finance keeps wallet and commission; Tracking keeps availability and location.

### Notifications

NOT IMPLEMENTED, and there is no folder. The design places message delivery in Platform while it holds no business rule.

### Platform

| | |
|---|---|
| Responsibility | Shared context and migrations, audit, idempotency, problem responses, hosting, operator command |
| Business logic inside | None found. It does hold module names and codes (AF-16) |
| Outgoing | Identity, Accounts (AF-11) |
| Incoming | All modules |
| Minimal correction | P-10 |

## 6. Dependency matrix

C = through a contract · D = direct, documented exception · **X** = direct, undocumented in the boundary test · K = foreign key only

| From ↓ to → | Identity | Accounts | Catalogue | Pricing | Orders | Finance | Tracking |
|---|---|---|---|---|---|---|---|
| Identity | | | | | C | | |
| Accounts | C, D | | D | | C | C | C |
| Catalogue | | | | | | | |
| Pricing | **X** | C | D | | | | |
| Orders | K | C, **X** | K | C | | | |
| Finance | C | K | | | C | | |
| Tracking | K | K | | | | | |

Session access to `Identity.Security` is left out. The two **X** cells are AF-10 (Pricing → Identity) and AF-06 (Orders → Accounts).
