-- Store money exactly instead of relying on binary floating point.
ALTER TABLE "transactions"
  ALTER COLUMN "amount" TYPE NUMERIC(18, 2)
  USING "amount"::NUMERIC(18, 2);

ALTER TABLE "transactions"
  ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "idempotency_key" TEXT,
  ADD COLUMN "request_hash" TEXT;

-- The seed inserts explicit ids, so serial sequences must be moved past them.
SELECT setval(
  pg_get_serial_sequence('"users"', 'id'),
  COALESCE((SELECT MAX("id") FROM "users"), 1),
  true
);
SELECT setval(
  pg_get_serial_sequence('"accounts"', 'id'),
  COALESCE((SELECT MAX("id") FROM "accounts"), 1),
  true
);
SELECT setval(
  pg_get_serial_sequence('"transactions"', 'id'),
  COALESCE((SELECT MAX("id") FROM "transactions"), 1),
  true
);

CREATE UNIQUE INDEX "users_name_key" ON "users"("name");
CREATE UNIQUE INDEX "transactions_idempotency_key_key" ON "transactions"("idempotency_key");
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");
CREATE INDEX "transactions_account_from_status_idx" ON "transactions"("account_from", "status");
CREATE INDEX "transactions_account_to_status_idx" ON "transactions"("account_to", "status");
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");

ALTER TABLE "accounts"
  ADD CONSTRAINT "accounts_currency_format_check"
  CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_amount_positive_check"
  CHECK ("amount" > 0);

ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_account_presence_check"
  CHECK ("account_from" IS NOT NULL OR "account_to" IS NOT NULL);

ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_distinct_accounts_check"
  CHECK ("account_from" IS NULL OR "account_to" IS NULL OR "account_from" <> "account_to");
