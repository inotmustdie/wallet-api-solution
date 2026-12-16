# Wallet API

NestJS + Prisma + PostgreSQL wallet API with a code-first GraphQL schema. The
Compose stack runs a one-shot migration service, two independent API replicas,
and nginx in front of them.

## Run

Requirements: Docker with Docker Compose v2.20+.

```bash
make up
```

`make up` starts a clean environment, applies all migrations, waits for both
replicas to become healthy, and exposes the API at:

- GraphQL: <http://localhost:3917/graphql>
- Health: <http://localhost:3917/health>

Other commands:

```bash
make logs          # follow app, migration and nginx logs
make down          # stop the stack and remove its volumes
npm run lint       # ESLint
npm test           # unit tests
npm run build      # production build
```

> `make up` is intentionally a clean local-dev command: it removes the
> existing Compose volume before starting, so seed data is restored.

## GraphQL API

### User query

The exact query requested by the task:

```graphql
query {
  user(name: "Alice") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats {
      month
      income
      expense
      count
    }
  }
}
```

`MonthlyStat` also has a `currency` field. It is not part of the required
selection above, but clients should request it when a user has accounts in
different currencies:

```graphql
monthlyStats { month currency income expense count }
```

### Mutations

All amounts are positive, have at most two decimal places, and are stored as
`NUMERIC(18, 2)`. Transfers require accounts in the same currency.

Deposit:

```graphql
mutation Deposit($input: DepositInput!) {
  deposit(input: $input) {
    id
    amount
    status
    createdAt
  }
}
```

```json
{
  "input": {
    "accountId": 101,
    "amount": 10.00,
    "idempotencyKey": "deposit-2026-12-16-001"
  }
}
```

Withdrawal:

```graphql
mutation Withdraw($input: WithdrawInput!) {
  withdraw(input: $input) {
    id
    amount
    status
    createdAt
  }
}
```

```json
{
  "input": {
    "accountId": 101,
    "amount": 3.00,
    "idempotencyKey": "withdraw-2026-12-16-001"
  }
}
```

Transfer:

```graphql
mutation Transfer($input: TransferInput!) {
  transfer(input: $input) {
    id
    amount
    status
    createdAt
  }
}
```

```json
{
  "input": {
    "fromAccountId": 101,
    "toAccountId": 102,
    "amount": 5.00,
    "idempotencyKey": "transfer-2026-12-16-001"
  }
}
```

An `idempotencyKey` is optional for backward compatibility, but clients should
send one for every write. Retrying the same request returns the original
transaction. Reusing a key with different parameters returns HTTP/GraphQL
error status `409`.

## Accounting semantics

- `balance` is the signed sum of `COMPLETED` transactions touching the account.
- `available` is `balance` minus active outgoing `HELD` transactions. A hold
  with a child settlement is considered settled and is not reserved again.
- Pending incoming holds do not increase `available`.
- `monthlyStats` uses UTC calendar months. Only completed entries are counted.
- Transfers between the user's own accounts are excluded from income and
  expense.
- A refund reduces expense; a chargeback that reverses the refund restores it.
- Monthly statistics are grouped by month and currency. Amounts in different
  currencies are never added together.

## Concurrency and idempotency

Every mutation runs in an interactive PostgreSQL transaction:

1. An optional transaction-scoped advisory lock serializes retries with the
   same idempotency key across all replicas.
2. Account rows are locked with `SELECT ... FOR UPDATE` in ascending id order.
   This serializes balance checks and prevents deadlocks between opposite
   transfers.
3. The balance is computed and the ledger entry is inserted inside the same
   transaction. A concurrent request therefore sees the previous committed
   state, not a stale pre-lock balance.
4. The transaction is committed only after the write succeeds.

The database also enforces positive amounts, distinct transfer endpoints,
three-letter currency codes, foreign keys, and a unique idempotency key.

## Verification

The following checks were run locally:

- `npm run lint`
- `npm test`
- `npm run build`
- `make up` with two healthy API replicas
- Two concurrent withdrawals of 400 from an account with balance 620.57:
  exactly one succeeded, leaving balance 220.57 and available 160.57.
- Two concurrent deposits using the same idempotency key returned the same
  transaction id and increased the balance once.

## Query results

The following results were produced by the exact query above against the
untouched seed data after `make up`.

### Alice

```json
{
    "data": {
        "user": {
            "name": "Alice",
            "accounts": [
                {
                    "currency": "USD",
                    "balance": 5723.68,
                    "available": 5423.68,
                    "transactions": [
                        {
                            "amount": 9.97,
                            "createdAt": "2026-12-01T08:00:00.000Z"
                        },
                        {
                            "amount": 200,
                            "createdAt": "2026-04-01T12:00:00.000Z"
                        },
                        {
                            "amount": 500,
                            "createdAt": "2026-03-20T12:00:00.000Z"
                        },
                        {
                            "amount": 2500.1,
                            "createdAt": "2026-03-12T09:00:00.000Z"
                        },
                        {
                            "amount": 1000,
                            "createdAt": "2026-03-10T10:00:00.000Z"
                        },
                        {
                            "amount": 25,
                            "createdAt": "2026-03-09T10:00:00.000Z"
                        },
                        {
                            "amount": 25,
                            "createdAt": "2026-03-08T10:00:00.000Z"
                        },
                        {
                            "amount": 64.5,
                            "createdAt": "2026-03-07T10:00:00.000Z"
                        },
                        {
                            "amount": 80,
                            "createdAt": "2026-03-06T10:00:00.000Z"
                        },
                        {
                            "amount": 300,
                            "createdAt": "2026-03-05T10:00:00.000Z"
                        },
                        {
                            "amount": 100,
                            "createdAt": "2026-02-28T22:00:00.000Z"
                        },
                        {
                            "amount": 1100,
                            "createdAt": "2026-02-20T12:00:00.000Z"
                        },
                        {
                            "amount": 75.25,
                            "createdAt": "2026-02-15T10:00:00.000Z"
                        },
                        {
                            "amount": 150,
                            "createdAt": "2026-02-14T10:00:00.000Z"
                        },
                        {
                            "amount": 33.33,
                            "createdAt": "2026-02-12T10:00:00.000Z"
                        },
                        {
                            "amount": 33.33,
                            "createdAt": "2026-02-11T10:00:00.000Z"
                        },
                        {
                            "amount": 33.33,
                            "createdAt": "2026-02-10T10:00:00.000Z"
                        },
                        {
                            "amount": 49.99,
                            "createdAt": "2026-02-03T11:00:00.000Z"
                        },
                        {
                            "amount": 12.34,
                            "createdAt": "2026-02-01T04:30:00.000Z"
                        },
                        {
                            "amount": 0.3,
                            "createdAt": "2026-02-01T00:00:00.000Z"
                        },
                        {
                            "amount": 20,
                            "createdAt": "2026-01-31T23:59:59.999Z"
                        },
                        {
                            "amount": 50,
                            "createdAt": "2026-01-25T11:00:00.000Z"
                        },
                        {
                            "amount": 199.99,
                            "createdAt": "2026-01-20T14:00:00.000Z"
                        },
                        {
                            "amount": 2500.1,
                            "createdAt": "2026-01-15T09:00:00.000Z"
                        },
                        {
                            "amount": 1000,
                            "createdAt": "2026-01-10T12:00:00.000Z"
                        },
                        {
                            "amount": 45.67,
                            "createdAt": "2026-01-06T03:00:00.000Z"
                        },
                        {
                            "amount": 45.67,
                            "createdAt": "2026-01-05T18:00:00.000Z"
                        },
                        {
                            "amount": 0.2,
                            "createdAt": "2026-01-02T10:05:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-01-02T10:00:00.000Z"
                        },
                        {
                            "amount": 2500.1,
                            "createdAt": "2025-12-15T09:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "USD",
                    "balance": 501.23,
                    "available": 301.23,
                    "transactions": [
                        {
                            "amount": 200,
                            "createdAt": "2026-04-01T12:00:00.000Z"
                        },
                        {
                            "amount": 500,
                            "createdAt": "2026-03-20T12:00:00.000Z"
                        },
                        {
                            "amount": 1.23,
                            "createdAt": "2026-02-01T00:00:01.000Z"
                        },
                        {
                            "amount": 1000,
                            "createdAt": "2026-01-10T12:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "EUR",
                    "balance": 972.62,
                    "available": 972.62,
                    "transactions": [
                        {
                            "amount": 500,
                            "createdAt": "2026-04-02T10:00:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-03-26T10:00:00.000Z"
                        },
                        {
                            "amount": 0.7,
                            "createdAt": "2026-03-25T10:00:00.000Z"
                        },
                        {
                            "amount": 19.99,
                            "createdAt": "2026-03-03T10:00:00.000Z"
                        },
                        {
                            "amount": 19.99,
                            "createdAt": "2026-02-24T10:00:00.000Z"
                        },
                        {
                            "amount": 19.99,
                            "createdAt": "2026-02-23T10:00:00.000Z"
                        },
                        {
                            "amount": 19.99,
                            "createdAt": "2026-02-22T10:00:00.000Z"
                        },
                        {
                            "amount": 1012,
                            "createdAt": "2026-02-20T12:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "GBP",
                    "balance": 0,
                    "available": 0,
                    "transactions": []
                }
            ],
            "monthlyStats": [
                {
                    "month": "2026-12",
                    "income": 0,
                    "expense": 9.97,
                    "count": 1
                },
                {
                    "month": "2026-03",
                    "income": 0.7,
                    "expense": -19.89,
                    "count": 3
                },
                {
                    "month": "2026-03",
                    "income": 2500.1,
                    "expense": 64.5,
                    "count": 2
                },
                {
                    "month": "2026-02",
                    "income": 1012,
                    "expense": 59.97,
                    "count": 4
                },
                {
                    "month": "2026-02",
                    "income": 76.78,
                    "expense": 1062.34,
                    "count": 10
                },
                {
                    "month": "2026-01",
                    "income": 2500.4,
                    "expense": 215.66,
                    "count": 7
                },
                {
                    "month": "2025-12",
                    "income": 2500.1,
                    "expense": 0,
                    "count": 1
                }
            ]
        }
    }
}
```

### Bob

```json
{
    "data": {
        "user": {
            "name": "Bob",
            "accounts": [
                {
                    "currency": "USD",
                    "balance": 620.57,
                    "available": 560.57,
                    "transactions": [
                        {
                            "amount": 400,
                            "createdAt": "2026-04-20T10:00:00.000Z"
                        },
                        {
                            "amount": 400,
                            "createdAt": "2026-04-05T10:00:00.000Z"
                        },
                        {
                            "amount": 10,
                            "createdAt": "2026-03-19T10:00:00.000Z"
                        },
                        {
                            "amount": 60,
                            "createdAt": "2026-03-18T10:00:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-03-17T10:00:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-03-16T10:00:00.000Z"
                        },
                        {
                            "amount": 0.1,
                            "createdAt": "2026-03-15T10:00:00.000Z"
                        },
                        {
                            "amount": 400,
                            "createdAt": "2026-03-10T10:00:00.000Z"
                        },
                        {
                            "amount": 88.88,
                            "createdAt": "2026-03-01T07:59:59.999Z"
                        },
                        {
                            "amount": 500,
                            "createdAt": "2026-02-18T12:00:00.000Z"
                        },
                        {
                            "amount": 75.25,
                            "createdAt": "2026-02-15T10:00:00.000Z"
                        },
                        {
                            "amount": 150,
                            "createdAt": "2026-02-14T10:00:00.000Z"
                        },
                        {
                            "amount": 125,
                            "createdAt": "2026-02-02T10:00:00.000Z"
                        },
                        {
                            "amount": 250,
                            "createdAt": "2026-01-20T10:00:00.000Z"
                        },
                        {
                            "amount": 1800,
                            "createdAt": "2026-01-15T09:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "EUR",
                    "balance": 309.4,
                    "available": 309.4,
                    "transactions": [
                        {
                            "amount": 0.1,
                            "createdAt": "2026-03-26T10:00:00.000Z"
                        },
                        {
                            "amount": 0.7,
                            "createdAt": "2026-03-25T10:00:00.000Z"
                        },
                        {
                            "amount": 50,
                            "createdAt": "2026-03-01T10:00:00.000Z"
                        },
                        {
                            "amount": 200,
                            "createdAt": "2026-02-19T10:00:00.000Z"
                        },
                        {
                            "amount": 460,
                            "createdAt": "2026-02-18T12:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "EUR",
                    "balance": 150,
                    "available": 116.67,
                    "transactions": [
                        {
                            "amount": 100,
                            "createdAt": "2026-03-04T10:00:00.000Z"
                        },
                        {
                            "amount": 33.33,
                            "createdAt": "2026-03-02T10:00:00.000Z"
                        },
                        {
                            "amount": 50,
                            "createdAt": "2026-03-01T10:00:00.000Z"
                        },
                        {
                            "amount": 200,
                            "createdAt": "2026-02-19T10:00:00.000Z"
                        }
                    ]
                }
            ],
            "monthlyStats": [
                {
                    "month": "2026-04",
                    "income": 0,
                    "expense": 0,
                    "count": 2
                },
                {
                    "month": "2026-03",
                    "income": 0.1,
                    "expense": 0.7,
                    "count": 2
                },
                {
                    "month": "2026-03",
                    "income": 10,
                    "expense": 489.18,
                    "count": 6
                },
                {
                    "month": "2026-02",
                    "income": 460,
                    "expense": 0,
                    "count": 1
                },
                {
                    "month": "2026-02",
                    "income": 125,
                    "expense": 575.25,
                    "count": 3
                },
                {
                    "month": "2026-01",
                    "income": 1800,
                    "expense": 250,
                    "count": 2
                }
            ]
        }
    }
}
```

### Charlie

```json
{
    "data": {
        "user": {
            "name": "Charlie",
            "accounts": [
                {
                    "currency": "USD",
                    "balance": 1047.23,
                    "available": 1047.23,
                    "transactions": [
                        {
                            "amount": 5000,
                            "createdAt": "2026-03-03T10:00:00.000Z"
                        },
                        {
                            "amount": 120,
                            "createdAt": "2026-03-02T10:00:00.000Z"
                        },
                        {
                            "amount": 120,
                            "createdAt": "2026-02-06T10:00:00.000Z"
                        },
                        {
                            "amount": 120,
                            "createdAt": "2026-02-05T10:00:00.000Z"
                        },
                        {
                            "amount": 125,
                            "createdAt": "2026-02-02T10:00:00.000Z"
                        },
                        {
                            "amount": 77.77,
                            "createdAt": "2026-01-22T10:00:00.000Z"
                        },
                        {
                            "amount": 250,
                            "createdAt": "2026-01-20T10:00:00.000Z"
                        },
                        {
                            "amount": 1000,
                            "createdAt": "2026-01-01T01:00:00.000Z"
                        }
                    ]
                },
                {
                    "currency": "GBP",
                    "balance": 0,
                    "available": 0,
                    "transactions": [
                        {
                            "amount": 300,
                            "createdAt": "2026-03-05T10:00:00.000Z"
                        },
                        {
                            "amount": 300,
                            "createdAt": "2026-03-04T10:00:00.000Z"
                        }
                    ]
                }
            ],
            "monthlyStats": [
                {
                    "month": "2026-03",
                    "income": 0,
                    "expense": -120,
                    "count": 1
                },
                {
                    "month": "2026-02",
                    "income": 0,
                    "expense": 245,
                    "count": 2
                },
                {
                    "month": "2026-01",
                    "income": 1250,
                    "expense": 77.77,
                    "count": 3
                }
            ]
        }
    }
}
```
