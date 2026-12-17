# Decisions

Why this project is built the way it is, in the owner's own words.


## Money type

Chosen: `NUMERIC(18, 2)` in PostgreSQL, converted to `Float` only at the GraphQL boundary (`prisma/schema.prisma`, `src/wallet/wallet.service.ts`).

Money should not depend on binary floating-point rounding. I store amounts as fixed-point decimals and use Prisma `Decimal` inside the application, converting to a JavaScript number only when GraphQL has to return the public `Float` contract. Using `DOUBLE PRECISION` would have been simpler, but sums and comparisons could drift; the README output could show values such as `0.30000000000000004` instead of `0.30`.


## Primary keys and seed data

Chosen: `SERIAL` ids with all three sequences advanced after seed data (`prisma/migrations/20261216213000_wallet_hardening/migration.sql`).

The seed migration inserts explicit ids, including account `1001` and transaction `70`, but it does not move the underlying sequences. Without a fix, the first real insert would try to reuse id `1` and fail with a duplicate-key error. I added a follow-up migration that calls `setval(pg_get_serial_sequence(...), MAX(id))` for users, accounts and transactions. After that, the first new transaction received id `71`.


## Balance and available

Chosen: balance is the signed sum of `COMPLETED` entries; available subtracts active outgoing `HELD` entries that have no child settlement (`src/wallet/wallet.calculations.ts`).

A completed incoming transaction increases the account balance, while a completed outgoing transaction decreases it. Failed transactions are ignored. A held outgoing transaction does not affect the posted balance, but it reduces available funds until it is settled; an incoming hold is not spendable and therefore does not increase available. For example, Alice's account `101` has a completed balance of `5723.68` and one active outgoing hold of `300.00`, so available is `5423.68`. The incoming hold of `1000.00` does not increase available.


## Monthly stats

Chosen: UTC calendar months grouped by month and currency; internal transfers are excluded, refunds reduce expense and chargebacks restore it (`src/wallet/wallet.calculations.ts`).

All stored timestamps are `timestamptz`, so I cut months in UTC to avoid results depending on the server or client time zone. Only completed transactions are included. Transfers between two accounts belonging to the same user are ignored because moving money between one's own accounts is not income or expense. An incoming refund linked to an earlier outgoing payment reduces expense, and a chargeback that reverses that refund restores the expense. Amounts in different currencies are never added together: statistics are grouped by `month + currency`, which is why the GraphQL type exposes `currency`. For example, Alice has separate USD and EUR entries for February 2026.


## Mutations and concurrency

Chosen: interactive PostgreSQL transactions, sorted account-row `FOR UPDATE` locks, and unique idempotency keys serialized with a transaction-scoped advisory lock (`src/wallet/wallet.service.ts`).

Every mutation starts a database transaction and locks the affected account rows in ascending id order. This both serializes concurrent withdrawals and prevents deadlocks between transfers moving money in opposite directions. The available balance is read only after the lock is acquired, then checked and updated with the new transaction in the same database transaction. An idempotency key is protected by an advisory lock and a unique index, and a request hash rejects reuse of the same key with different parameters. This works across replicas because coordination happens in PostgreSQL, not in process memory. I verified the behavior with two concurrent withdrawals of `400.00` against available balance `560.57`; only one succeeded.


## Nested data in GraphQL

Chosen: one Prisma `findUnique` aggregate load with account transactions and parents; balances and monthly stats are computed in TypeScript (`src/wallet/wallet.service.ts`).

The user query eagerly loads the user, accounts, incoming and outgoing transactions, and their parent transactions. Prisma currently issues six SQL statements for this aggregate: user, accounts, incoming transactions, incoming parents, outgoing transactions and outgoing parents. That number does not change if the client omits the `transactions` field, because the service builds the complete user object before returning it. I kept this simple approach because a personal wallet has a small number of accounts and transactions, and it avoids per-field resolvers and DataLoader complexity. If transaction history becomes large, the next step would be pagination and SQL-side aggregates rather than loading the full ledger.


## Database initialization

Chosen: a one-shot Compose `migrate` service runs `prisma migrate deploy`; both app replicas wait for its successful completion (`docker-compose.yml`, `Dockerfile`).

Migrations do not run inside the application replicas. The `db` service must become healthy, then the single `migrate` container applies pending migrations and exits successfully; only after that do both API replicas start. This makes the normal Compose startup deterministic and avoids two replicas racing to initialize the same database. Prisma's `_prisma_migrations` table also prevents an already-applied migration from being applied again if the migration job is retried. In Kubernetes I would use a dedicated `Job` for the same purpose. `make up` removes the local volume so the test environment starts from the known seed data.


## Dockerfile

Chosen: multi-stage dependencies/build/migrator/runtime image; runtime contains compiled output and runtime dependencies only (`Dockerfile`).

The build stage installs the toolchain and compiles TypeScript, while the migrator stage keeps Prisma CLI and migration files. The final runtime starts directly with `node dist/main.js`, uses the non-root `node` user and does not need the TypeScript build tool. In my Docker run the application image was about `208 MB` and both replicas became healthy roughly six seconds after container startup. I chose multiple stages over the template's single-stage image because it keeps the runtime smaller and separates build-time tools from the process that serves traffic.


## Template conventions

Chosen: kept Nest modules, Prisma migrations and code-first GraphQL; replaced the microservice split, in-memory locks/cache and per-replica migration assumptions with a single API service and database-level coordination.

I kept the parts that fit the task: clear NestJS modules, code-first GraphQL, Prisma migrations and English documentation. I did not introduce the proposed microservice/CQRS layout because this is one bounded wallet use case and the extra network boundary would make transactions harder to reason about without adding value. The template's in-memory account lock and balance cache were unsafe with two replicas: each process would have its own state, and nginx does not guarantee that a user always reaches the same replica. I replaced them with PostgreSQL row locks, a unique idempotency key and a dedicated migration service. I also changed `Double` to `NUMERIC` and enabled strict TypeScript.


## What I delegated

Chosen: implementation and verification were assisted by Codex; the final solution is reviewed and owned by me.

I used Codex as an implementation assistant for the first pass: NestJS/GraphQL wiring, the Prisma migration, Docker Compose setup, tests and README formatting. I chose and reviewed the accounting and concurrency model, checked that the implementation matches the required query and mutations, and verified the result by running lint, unit tests, the Docker stack and concurrent mutation checks. I am responsible for the submitted solution and for the decisions described above.
