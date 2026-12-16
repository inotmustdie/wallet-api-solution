import { MonthlyStat, WalletTransactionStatus } from './wallet.types.js';

export interface DecimalLike {
  toString(): string;
}

export interface LedgerParent {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
}

export interface LedgerTransaction {
  id: number;
  accountFromId: number | null;
  accountToId: number | null;
  amount: DecimalLike;
  status: WalletTransactionStatus;
  parentId: number | null;
  parent?: LedgerParent | null;
  createdAt: Date;
}

export interface LedgerAccount {
  id: number;
  currency: string;
  transactions: LedgerTransaction[];
}

export interface AccountSnapshot {
  balanceCents: number;
  availableCents: number;
}

interface MonthlyAccumulator {
  month: string;
  currency: string;
  incomeCents: number;
  expenseCents: number;
  count: number;
}

export function amountToCents(amount: DecimalLike): number {
  return Math.round(Number(amount.toString()) * 100);
}

export function centsToAmount(cents: number): number {
  return cents / 100;
}

export function accountSnapshot(
  accountId: number,
  transactions: LedgerTransaction[],
): AccountSnapshot {
  const settledHoldIds = new Set(
    transactions
      .map((transaction) => transaction.parentId)
      .filter((parentId): parentId is number => parentId !== null),
  );

  let balanceCents = 0;
  let heldCents = 0;

  for (const transaction of transactions) {
    if (transaction.status === WalletTransactionStatus.COMPLETED) {
      const amountCents = amountToCents(transaction.amount);

      if (transaction.accountToId === accountId) {
        balanceCents += amountCents;
      }
      if (transaction.accountFromId === accountId) {
        balanceCents -= amountCents;
      }
    }

    if (
      transaction.status === WalletTransactionStatus.HELD &&
      transaction.accountFromId === accountId &&
      !settledHoldIds.has(transaction.id)
    ) {
      heldCents += amountToCents(transaction.amount);
    }
  }

  return {
    balanceCents,
    availableCents: balanceCents - heldCents,
  };
}

export function uniqueTransactions(
  accounts: LedgerAccount[],
): LedgerTransaction[] {
  const transactions = new Map<number, LedgerTransaction>();

  for (const account of accounts) {
    for (const transaction of account.transactions) {
      transactions.set(transaction.id, transaction);
    }
  }

  return [...transactions.values()];
}

function monthKey(createdAt: Date): string {
  return `${createdAt.getUTCFullYear()}-${String(createdAt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthlyStats(accounts: LedgerAccount[]): MonthlyStat[] {
  const accountIds = new Set(accounts.map((account) => account.id));
  const currencies = new Map(
    accounts.map((account) => [account.id, account.currency]),
  );
  const accumulator = new Map<string, MonthlyAccumulator>();

  for (const transaction of uniqueTransactions(accounts)) {
    if (transaction.status !== WalletTransactionStatus.COMPLETED) {
      continue;
    }

    const fromIsOwn =
      transaction.accountFromId !== null &&
      accountIds.has(transaction.accountFromId);
    const toIsOwn =
      transaction.accountToId !== null &&
      accountIds.has(transaction.accountToId);

    // Moving money between the user's own accounts is not income or expense.
    if (fromIsOwn && toIsOwn) {
      continue;
    }

    const accountId = fromIsOwn
      ? transaction.accountFromId
      : transaction.accountToId;
    if (accountId === null) {
      continue;
    }

    const currency = currencies.get(accountId);
    if (!currency) {
      continue;
    }

    const month = monthKey(transaction.createdAt);
    const key = `${month}:${currency}`;
    const stat = accumulator.get(key) ?? {
      month,
      currency,
      incomeCents: 0,
      expenseCents: 0,
      count: 0,
    };
    const amountCents = amountToCents(transaction.amount);
    const parentFromIsOwn =
      transaction.parent?.accountFromId !== null &&
      transaction.parent?.accountFromId !== undefined &&
      accountIds.has(transaction.parent.accountFromId);
    const parentToIsOwn =
      transaction.parent?.accountToId !== null &&
      transaction.parent?.accountToId !== undefined &&
      accountIds.has(transaction.parent.accountToId);
    const isRefund = toIsOwn && parentFromIsOwn;
    const isChargeback = fromIsOwn && parentToIsOwn;

    if (isRefund) {
      stat.expenseCents -= amountCents;
    } else if (isChargeback) {
      // A chargeback reverses an earlier refund, so it restores the expense.
      stat.expenseCents += amountCents;
    } else if (toIsOwn) {
      stat.incomeCents += amountCents;
    } else {
      stat.expenseCents += amountCents;
    }

    stat.count += 1;
    accumulator.set(key, stat);
  }

  return [...accumulator.values()]
    .map((stat) => ({
      month: stat.month,
      currency: stat.currency,
      income: centsToAmount(stat.incomeCents),
      expense: centsToAmount(stat.expenseCents),
      count: stat.count,
    }))
    .sort((left, right) => {
      const byMonth = right.month.localeCompare(left.month);
      return byMonth !== 0
        ? byMonth
        : left.currency.localeCompare(right.currency);
    });
}
