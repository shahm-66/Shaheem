START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE TABLE finance.wallet_recharges (
        id uuid NOT NULL,
        wallet_id uuid NOT NULL,
        amount_fils bigint NOT NULL,
        transfer_method character varying(32) NOT NULL,
        external_reference character varying(100),
        confirmed_by_user_id uuid NOT NULL,
        confirmed_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_wallet_recharges PRIMARY KEY (id),
        CONSTRAINT ck_wallet_recharges_amount_positive CHECK (amount_fils > 0),
        CONSTRAINT ck_wallet_recharges_reference_length CHECK (external_reference IS NULL OR char_length(external_reference) BETWEEN 1 AND 100),
        CONSTRAINT ck_wallet_recharges_transfer_method CHECK (transfer_method IN ('cliq', 'bank_transfer', 'e_wallet')),
        CONSTRAINT fk_wallet_recharges_confirmed_by FOREIGN KEY (confirmed_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_wallet_recharges_wallet FOREIGN KEY (wallet_id) REFERENCES finance.wallets (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE TABLE finance.wallet_entries (
        id uuid NOT NULL,
        wallet_id uuid NOT NULL,
        entry_type character varying(32) NOT NULL,
        delta_fils bigint NOT NULL,
        order_id uuid,
        recharge_id uuid,
        financial_effect_id uuid NOT NULL,
        actor_user_id uuid,
        reason character varying(500),
        created_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_wallet_entries PRIMARY KEY (id),
        CONSTRAINT ck_wallet_entries_adjustment_shape CHECK (entry_type <> 'manual_adjustment' OR (delta_fils <> 0 AND actor_user_id IS NOT NULL AND reason IS NOT NULL AND recharge_id IS NULL AND order_id IS NULL)),
        CONSTRAINT ck_wallet_entries_commission_shape CHECK (entry_type <> 'commission_debit' OR (delta_fils <= 0 AND order_id IS NOT NULL AND recharge_id IS NULL)),
        CONSTRAINT ck_wallet_entries_reason_length CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500),
        CONSTRAINT ck_wallet_entries_recharge_shape CHECK (entry_type <> 'recharge_credit' OR (delta_fils > 0 AND recharge_id IS NOT NULL AND order_id IS NULL AND actor_user_id IS NOT NULL)),
        CONSTRAINT ck_wallet_entries_type CHECK (entry_type IN ('recharge_credit', 'commission_debit', 'manual_adjustment')),
        CONSTRAINT fk_wallet_entries_actor FOREIGN KEY (actor_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_wallet_entries_order FOREIGN KEY (order_id) REFERENCES orders.orders (id) ON DELETE RESTRICT,
        CONSTRAINT fk_wallet_entries_recharge FOREIGN KEY (recharge_id) REFERENCES finance.wallet_recharges (id) ON DELETE RESTRICT,
        CONSTRAINT fk_wallet_entries_wallet FOREIGN KEY (wallet_id) REFERENCES finance.wallets (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE INDEX ix_wallet_entries_actor_user_id ON finance.wallet_entries (actor_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE INDEX ix_wallet_entries_wallet_created ON finance.wallet_entries (wallet_id, created_at DESC);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE UNIQUE INDEX uq_wallet_entries_commission_order ON finance.wallet_entries (order_id) WHERE entry_type = 'commission_debit';
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE UNIQUE INDEX uq_wallet_entries_financial_effect ON finance.wallet_entries (financial_effect_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE UNIQUE INDEX uq_wallet_entries_recharge ON finance.wallet_entries (recharge_id) WHERE recharge_id IS NOT NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE INDEX ix_wallet_recharges_confirmed_by_user_id ON finance.wallet_recharges (confirmed_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    CREATE INDEX ix_wallet_recharges_wallet_confirmed ON finance.wallet_recharges (wallet_id, confirmed_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209122231_FinanceWalletR5') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261209122231_FinanceWalletR5', '10.0.15');
    END IF;
END $EF$;
COMMIT;

