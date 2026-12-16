# Decisions

Why this project is built the way it is, in the owner's own words. Each
`<!-- OWNER: ... -->` block is for you to replace with your answer.


## Money type

Chosen: `NUMERIC(18, 2)` in PostgreSQL, converted to `Float` only at the GraphQL boundary (`prisma/schema.prisma`, `src/wallet/wallet.service.ts`).

<!-- OWNER: which type you store and return amounts as, and why; what the
README output would look like with the other option -->


## Primary keys and seed data

Chosen: `SERIAL` ids with all three sequences advanced after seed data in `prisma/migrations/20261216213000_wallet_hardening/migration.sql`.

<!-- OWNER: what happens on the first insert after the seed, and how you
handled it -->


## Balance and available

Chosen: balance is the signed sum of `COMPLETED` entries; available subtracts active outgoing `HELD` entries that have no child settlement (`src/wallet/wallet.calculations.ts`).

<!-- OWNER: which transactions count towards balance and towards available
(statuses, holds, parent_id), with an example from the data -->


## Monthly stats

Chosen: UTC calendar months grouped by month and currency; internal transfers are excluded, refunds reduce expense and chargebacks restore it (`src/wallet/wallet.calculations.ts`).

<!-- OWNER: how months are cut (time zone), what counts as income and
expense (own-account transfers, refunds, chargebacks), and what you do about
accounts in different currencies -->


## Mutations and concurrency

Chosen: interactive PostgreSQL transactions, sorted account-row `FOR UPDATE` locks, and unique idempotency keys serialized with a transaction-scoped advisory lock (`src/wallet/wallet.service.ts`).

<!-- OWNER: what stops two concurrent withdrawals or transfers from
overdrawing an account when the app runs in two replicas -->


## Nested data in GraphQL

Chosen: one Prisma `findUnique` aggregate load with account transactions and parents; balances and monthly stats are computed in TypeScript (`src/wallet/wallet.service.ts`).

<!-- OWNER: how user -> accounts -> transactions / monthlyStats are loaded,
and what queries hit the database for the README query (without
transactions) -->


## Database initialization

Chosen: a one-shot Compose `migrate` service runs `prisma migrate deploy`; both app replicas wait for its successful completion (`docker-compose.yml`, `Dockerfile`).

<!-- OWNER: how and where migrations run, what happens when two replicas
start at the same time, and how you would make them run exactly once -->


## Dockerfile

Chosen: multi-stage dependencies/build/migrator/runtime image; runtime contains compiled output and production dependencies only (`Dockerfile`).

<!-- OWNER: what ends up in the final image and why; its size and start
time -->


## Template conventions

Chosen: kept Nest modules, Prisma migrations and code-first GraphQL; replaced the microservice split, in-memory locks/cache and per-replica migration assumptions with a single API service and database-level coordination.

<!-- OWNER: which conventions from .claude/skills you kept, changed or
removed, and why -->


## What I delegated

Chosen: implementation and verification were assisted by Codex; the owner still needs to review and describe the split of work.

<!-- OWNER: what you wrote or decided yourself, what you delegated to a
tool, and how you checked the result -->
