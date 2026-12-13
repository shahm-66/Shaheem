# ERD (text, maintainable)

> Proposed design (R2 baseline, 2026-12-01). Generated from the baseline JSON; edit the JSON-derived docs and this file together. **The current editable diagram is [`../erd/SHAHM_DATABASE_ERD_2026-12-02_R3.drawio`](../erd/SHAHM_DATABASE_ERD_2026-12-02_R3.drawio) (R3)**, which includes the three 2026-12-02 columns shown here; the R2 original stays in `../baseline-R2-2026-12-01/` as history. Arrows are FKs; **none implies ON DELETE CASCADE**.

```mermaid
erDiagram
  auth__users {
    uuid id PK
    varchar_30 username
    varchar_30 normalized_username
    text password_hash
    boolean is_active
    text security_stamp
    text concurrency_stamp
    integer access_failed_count
    boolean lockout_enabled
    timestamptz lockout_end
    timestamptz created_at
    timestamptz updated_at
    uuid created_by_user_id FK
  }
  auth__roles {
    uuid id PK
    varchar_50 name
    varchar_50 normalized_name
    text concurrency_stamp
  }
  auth__user_roles {
    uuid user_id PK
    uuid role_id PK
  }
  auth__user_sessions {
    uuid id PK
    uuid user_id FK
    text client_type
    timestamptz created_at
    timestamptz expires_at
    timestamptz revoked_at
    text revocation_reason
  }
  auth__refresh_tokens {
    uuid id PK
    uuid session_id FK
    text token_hash
    timestamptz created_at
    timestamptz expires_at
    timestamptz used_at
    timestamptz revoked_at
    uuid replaced_by_token_id FK
  }
  accounts__user_profiles {
    uuid user_id PK
    text full_name
    timestamptz updated_at
  }
  reference__governorates {
    uuid id PK
    text name_ar
    text name_en
    boolean is_active
  }
  reference__areas {
    uuid id PK
    uuid governorate_id FK
    uuid parent_area_id FK
    text name_ar
    text name_en
    boolean is_active
    text_array aliases
    text admin_notes
  }
  reference__merchant_categories {
    uuid id PK
    text name_ar
    text name_en
    boolean is_active
  }
  pricing__merchant_area_prices {
    uuid merchant_id PK
    uuid area_id PK
    bigint delivery_fee_fils
    boolean is_active
    timestamptz updated_at
    uuid updated_by_user_id FK
  }
  pricing__merchant_area_coverage {
    uuid merchant_id PK
    uuid area_id PK
    timestamptz enabled_at
    uuid enabled_by_user_id FK
  }
  accounts__merchants {
    uuid id PK
    uuid user_id FK
    text store_name
    varchar_40 category_code FK
    varchar_10 store_phone_number
    boolean is_active
    timestamptz created_at
    timestamptz updated_at
    uuid created_by_user_id FK
  }
  accounts__merchant_pickup_locations {
    uuid id PK
    uuid merchant_id FK
    uuid area_id FK
    geography_Point_4326 pickup_point
    boolean is_active
    timestamptz created_at
    timestamptz updated_at
    uuid updated_by_user_id FK
  }
  accounts__captains {
    uuid user_id PK
    varchar_10 phone_number
    uuid work_governorate_id FK
    timestamptz created_at
    timestamptz updated_at
    numeric admin_rating
    uuid rated_by_user_id FK
    timestamptz rated_at
    text admin_notes
    bigint captain_number "R8"
  }
  tracking__captain_availability {
    uuid captain_user_id PK
    boolean is_available
    timestamptz changed_at
    uuid changed_by_user_id FK
  }
  tracking__captain_latest_locations {
    uuid captain_user_id PK
    uuid session_id FK
    geography_Point_4326 position
    double_precision accuracy_m
    timestamptz captured_at
    timestamptz received_at
    bigint sequence_number
  }
  auth__push_registrations {
    uuid id PK
    uuid session_id FK
    text platform
    text push_token
    timestamptz registered_at
    timestamptz updated_at
    timestamptz revoked_at
  }
  finance__commission_settings {
    smallint id PK
    integer commission_rate_bps
    timestamptz updated_at
    uuid updated_by_user_id FK
  }
  orders__orders {
    uuid id PK
    uuid merchant_id FK
    uuid created_by_user_id FK
    uuid pickup_location_id FK
    uuid destination_area_id FK
    text order_kind
    text status
    text merchant_name_snapshot
    text pickup_label_snapshot
    geography_Point_4326 pickup_point_snapshot
    text destination_area_name_snapshot
    text customer_name
    varchar_10 customer_phone
    text delivery_notes
    text pickup_instructions
    bigint delivery_fee_fils
    integer commission_rate_bps_snapshot
    bigint commission_amount_fils_snapshot
    timestamptz scheduled_pickup_at
    timestamptz pickup_arrived_at
    timestamptz created_at
    timestamptz updated_at
    timestamptz delivered_at
    timestamptz cancelled_at
  }
  orders__order_assignments {
    uuid id PK
    uuid order_id FK
    uuid captain_user_id FK
    timestamptz started_at
    timestamptz ended_at
    text start_reason
    text end_reason
    uuid actor_user_id FK
  }
  orders__order_events {
    uuid id PK
    uuid order_id FK
    uuid assignment_id FK
    uuid actor_user_id FK
    text event_type
    text from_status
    text to_status
    timestamptz occurred_at
    text reason
    uuid operation_id FK
  }
  orders__scheduled_commitments {
    uuid id PK
    uuid order_id FK
    uuid captain_user_id FK
    uuid confirmed_by_user_id FK
    timestamptz confirmed_at
    timestamptz scheduled_pickup_at_snapshot
    timestamptz ended_at
    text end_reason
    uuid activated_assignment_id FK
  }
  dispatch__settings {
    smallint id PK
    boolean public_dispatch_enabled
    integer initial_radius_m
    integer maximum_radius_m
    integer batch_size
    integer batch_window_seconds
    bigint policy_revision
    timestamptz updated_at
    uuid updated_by_user_id FK
  }
  dispatch__attempts {
    uuid id PK
    uuid order_id FK
    bigint policy_revision
    text status
    timestamptz started_at
    timestamptz ended_at
    timestamptz manual_handoff_at
    text end_reason
  }
  dispatch__batches {
    uuid id PK
    uuid attempt_id FK
    integer batch_number
    integer radius_m
    timestamptz opened_at
    timestamptz window_ends_at
    timestamptz closed_at
  }
  dispatch__order_offers {
    uuid id PK
    uuid order_id FK
    uuid captain_user_id FK
    uuid batch_id FK
    text offer_mode
    text status
    timestamptz created_at
    timestamptz expires_at
    timestamptz responded_at
    timestamptz withdrawn_at
  }
  finance__wallets {
    uuid id PK
    uuid captain_user_id FK
    bigint balance_fils
    timestamptz created_at
    timestamptz updated_at
  }
  finance__wallet_recharges {
    uuid id PK
    uuid wallet_id FK
    bigint amount_fils
    text transfer_method "nullable since R6 (D-A110)"
    text external_reference
    uuid confirmed_by_user_id FK
    timestamptz confirmed_at
  }
  finance__wallet_entries {
    uuid id PK
    uuid wallet_id FK
    text entry_type
    bigint delta_fils
    uuid order_id FK
    uuid recharge_id FK
    uuid financial_effect_id
    uuid actor_user_id FK
    timestamptz created_at
    text reason
  }
  system__idempotency_records {
    uuid id PK
    uuid actor_user_id FK
    text operation_key
    text command_type
    uuid target_order_id FK
    text request_fingerprint
    text processing_state
    timestamptz created_at
    timestamptz completed_at
    smallint response_code
    jsonb response_payload
  }
  system__outbox_messages {
    uuid id PK
    text event_type
    uuid aggregate_id FK
    jsonb payload
    timestamptz created_at
    timestamptz next_attempt_at
    integer attempt_count
    timestamptz processed_at
    timestamptz lease_until
    text last_error_code
  }
  system__audit_events {
    uuid id PK
    uuid actor_user_id FK
    uuid subject_user_id FK
    uuid session_id FK
    text event_type
    text resource_type
    text resource_id
    text outcome
    timestamptz occurred_at
    text reason
    jsonb changes
  }
  auth__users |o--o{ auth__users : "created_by_user_id"
  auth__users ||--o{ auth__user_roles : "user_id"
  auth__roles ||--o{ auth__user_roles : "role_id"
  auth__users ||--o{ auth__user_sessions : "user_id"
  auth__user_sessions ||--o{ auth__refresh_tokens : "session_id"
  auth__refresh_tokens |o--o{ auth__refresh_tokens : "replaced_by_token_id"
  auth__users ||--|o accounts__user_profiles : "user_id"
  reference__governorates ||--o{ reference__areas : "governorate_id"
  reference__areas |o--o{ reference__areas : "parent_area_id"
  accounts__merchants ||--o{ pricing__merchant_area_prices : "merchant_id"
  reference__areas ||--o{ pricing__merchant_area_prices : "area_id"
  auth__users ||--o{ pricing__merchant_area_prices : "updated_by_user_id"
  accounts__merchants ||--o{ pricing__merchant_area_coverage : "merchant_id"
  reference__areas ||--o{ pricing__merchant_area_coverage : "area_id"
  auth__users ||--o{ pricing__merchant_area_coverage : "enabled_by_user_id"
  auth__users ||--|o accounts__merchants : "user_id"
  reference__merchant_categories ||--o{ accounts__merchants : "category_code"
  auth__users ||--o{ accounts__merchants : "created_by_user_id"
  accounts__merchants ||--|o accounts__merchant_pickup_locations : "merchant_id"
  reference__areas ||--o{ accounts__merchant_pickup_locations : "area_id"
  auth__users ||--o{ accounts__merchant_pickup_locations : "updated_by_user_id"
  accounts__user_profiles ||--|o accounts__captains : "user_id"
  reference__governorates |o--o{ accounts__captains : "work_governorate_id"
  auth__users |o--o{ accounts__captains : "rated_by_user_id"
  accounts__captains ||--|o tracking__captain_availability : "captain_user_id"
  auth__users |o--o{ tracking__captain_availability : "changed_by_user_id"
  accounts__captains ||--|o tracking__captain_latest_locations : "captain_user_id"
  auth__user_sessions ||--o{ tracking__captain_latest_locations : "session_id"
  auth__user_sessions ||--o{ auth__push_registrations : "session_id"
  auth__users ||--o{ finance__commission_settings : "updated_by_user_id"
  accounts__merchants ||--o{ orders__orders : "merchant_id"
  auth__users ||--o{ orders__orders : "created_by_user_id"
  accounts__merchant_pickup_locations ||--o{ orders__orders : "pickup_location_id"
  reference__areas ||--o{ orders__orders : "destination_area_id"
  orders__orders ||--o{ orders__order_assignments : "order_id"
  accounts__captains ||--o{ orders__order_assignments : "captain_user_id"
  auth__users |o--o{ orders__order_assignments : "actor_user_id"
  orders__orders ||--o{ orders__order_events : "order_id"
  orders__order_assignments |o--o{ orders__order_events : "assignment_id"
  auth__users |o--o{ orders__order_events : "actor_user_id"
  system__idempotency_records |o--o{ orders__order_events : "operation_id"
  orders__orders ||--o{ orders__scheduled_commitments : "order_id"
  accounts__captains ||--o{ orders__scheduled_commitments : "captain_user_id"
  auth__users ||--o{ orders__scheduled_commitments : "confirmed_by_user_id"
  orders__order_assignments |o--o{ orders__scheduled_commitments : "activated_assignment_id"
  auth__users ||--o{ dispatch__settings : "updated_by_user_id"
  orders__orders ||--o{ dispatch__attempts : "order_id"
  dispatch__attempts ||--o{ dispatch__batches : "attempt_id"
  orders__orders ||--o{ dispatch__order_offers : "order_id"
  accounts__captains ||--o{ dispatch__order_offers : "captain_user_id"
  dispatch__batches |o--o{ dispatch__order_offers : "batch_id"
  accounts__captains ||--|o finance__wallets : "captain_user_id"
  finance__wallets ||--o{ finance__wallet_recharges : "wallet_id"
  auth__users ||--o{ finance__wallet_recharges : "confirmed_by_user_id"
  finance__wallets ||--o{ finance__wallet_entries : "wallet_id"
  orders__orders |o--o{ finance__wallet_entries : "order_id"
  finance__wallet_recharges |o--o{ finance__wallet_entries : "recharge_id"
  auth__users |o--o{ finance__wallet_entries : "actor_user_id"
  auth__users ||--o{ system__idempotency_records : "actor_user_id"
  orders__orders |o--o{ system__idempotency_records : "target_order_id"
  auth__users |o--o{ system__audit_events : "actor_user_id"
  auth__users |o--o{ system__audit_events : "subject_user_id"
  auth__user_sessions |o--o{ system__audit_events : "session_id"
```


## Implemented R7 — Admin external captain request (D-A114)

`orders.orders` with the six R7 columns (marked `R7`), created by migration `OrdersAdminExternalR7` (2026-12-11, local/test). Slice C also added `cancelled_at`, `pickup_arrived_at`, `dispatch.order_offers`, `orders.order_events` and `tracking.captain_latest_locations`; see the [current physical diagram](../erd/README.md). [Feature spec](../../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).

```mermaid
erDiagram
  orders__orders {
    uuid id PK
    bigint order_number
    uuid merchant_id FK
    uuid created_by_user_id FK "Admin when origin = admin_external"
    uuid pickup_location_id FK
    uuid destination_area_id FK
    uuid quote_id FK
    varchar_20 origin "R7: merchant_portal | admin_external"
    geography_Point_4326 destination_point "R7"
    varchar_500 destination_address_text "R7"
    varchar_500 destination_building_details "R7"
    varchar_300 destination_place_id "R7"
    timestamptz zone_review_confirmed_at "R7"
    varchar_10 customer_phone
    varchar_500 delivery_notes
    bigint delivery_fee_fils
  }
  orders__delivery_quotes {
    uuid id PK
    uuid merchant_id FK
    uuid destination_area_id FK
    bigint delivery_fee_fils
    uuid created_by_user_id FK "Merchant or Admin"
    timestamptz expires_at
  }
  accounts__merchants ||--o{ orders__orders : "merchant_id"
  accounts__merchant_pickup_locations ||--o{ orders__orders : "pickup_location_id"
  reference__areas ||--o{ orders__orders : "destination_area_id"
  orders__delivery_quotes ||--o| orders__orders : "quote_id"
  auth__users ||--o{ orders__orders : "created_by_user_id"
  auth__users ||--o{ orders__delivery_quotes : "created_by_user_id"
```
