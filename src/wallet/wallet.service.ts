import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Transaction } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  amountToCents,
  centsToAmount,
  DecimalLike,
  LedgerAccount,
  LedgerTransaction,
  monthlyStats,
  accountSnapshot,
} from './wallet.calculations.js';
import {
  DepositInput,
  TransferInput,
  WalletAccount,
  WalletTransaction,
  WalletTransactionStatus,
  WalletUser,
  WithdrawInput,
} from './wallet.types.js';

interface NormalizedAmount {
  cents: number;
  decimal: Prisma.Decimal;
}

interface LockedAccount {
  id: number;
  currency: string;
}

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async getUser(name: string): Promise<WalletUser> {
    const normalizedName = name.trim();
    if (normalizedName.length === 0) {
      throw new BadRequestException('User name must not be empty');
    }

    const user = await this.prisma.user.findUnique({
      where: { name: normalizedName },
      include: {
        accounts: {
          orderBy: { id: 'asc' },
          include: {
            incoming: {
              include: { parent: true },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            },
            outgoing: {
              include: { parent: true },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            },
          },
        },
      },
    });

    if (user === null) {
      throw new NotFoundException(`User "${normalizedName}" was not found`);
    }

    const ledgerAccounts: LedgerAccount[] = user.accounts.map((account) => ({
      id: account.id,
      currency: account.currency,
      transactions: this.uniqueAccountLedger(account),
    }));

    const accounts: WalletAccount[] = user.accounts.map((account, index) => {
      const ledgerAccount = ledgerAccounts[index];
      const snapshot = accountSnapshot(
        ledgerAccount.id,
        ledgerAccount.transactions,
      );
      const transactions = [...ledgerAccount.transactions]
        .sort((left, right) => {
          const byDate = right.createdAt.getTime() - left.createdAt.getTime();
          return byDate !== 0 ? byDate : right.id - left.id;
        })
        .map((transaction) => this.toWalletTransaction(transaction));

      return {
        id: account.id,
        currency: account.currency,
        balance: centsToAmount(snapshot.balanceCents),
        available: centsToAmount(snapshot.availableCents),
        transactions,
      };
    });

    return {
      id: user.id,
      name: user.name,
      accounts,
      monthlyStats: monthlyStats(ledgerAccounts),
    };
  }

  async deposit(input: DepositInput): Promise<WalletTransaction> {
    const amount = this.normalizeAmount(input.amount);
    const idempotencyKey = this.normalizeIdempotencyKey(input.idempotencyKey);
    const requestHash = this.requestHash({
      operation: 'deposit',
      accountId: input.accountId,
      amountCents: amount.cents,
    });

    return this.prisma.$transaction(async (tx) => {
      const existing = await this.findIdempotentTransaction(
        tx,
        idempotencyKey,
        requestHash,
      );
      if (existing !== null) {
        return this.toWalletTransaction(existing);
      }

      await this.lockAccounts(tx, [input.accountId]);
      const idempotentTransaction = await this.findExistingIdempotent(
        tx,
        idempotencyKey,
        requestHash,
      );
      if (idempotentTransaction !== null) {
        return this.toWalletTransaction(idempotentTransaction);
      }

      const transaction = await tx.transaction.create({
        data: {
          accountToId: input.accountId,
          amount: amount.decimal,
          status: 'COMPLETED',
          idempotencyKey,
          requestHash,
        },
      });

      return this.toWalletTransaction(transaction);
    }, this.transactionOptions());
  }

  async withdraw(input: WithdrawInput): Promise<WalletTransaction> {
    const amount = this.normalizeAmount(input.amount);
    const idempotencyKey = this.normalizeIdempotencyKey(input.idempotencyKey);
    const requestHash = this.requestHash({
      operation: 'withdraw',
      accountId: input.accountId,
      amountCents: amount.cents,
    });

    return this.prisma.$transaction(async (tx) => {
      const existing = await this.findIdempotentTransaction(
        tx,
        idempotencyKey,
        requestHash,
      );
      if (existing !== null) {
        return this.toWalletTransaction(existing);
      }

      await this.lockAccounts(tx, [input.accountId]);
      const idempotentTransaction = await this.findExistingIdempotent(
        tx,
        idempotencyKey,
        requestHash,
      );
      if (idempotentTransaction !== null) {
        return this.toWalletTransaction(idempotentTransaction);
      }

      const snapshot = await this.accountSnapshot(tx, input.accountId);
      if (snapshot.availableCents < amount.cents) {
        throw new BadRequestException('Insufficient available balance');
      }

      const transaction = await tx.transaction.create({
        data: {
          accountFromId: input.accountId,
          amount: amount.decimal,
          status: 'COMPLETED',
          idempotencyKey,
          requestHash,
        },
      });

      return this.toWalletTransaction(transaction);
    }, this.transactionOptions());
  }

  async transfer(input: TransferInput): Promise<WalletTransaction> {
    if (input.fromAccountId === input.toAccountId) {
      throw new BadRequestException(
        'Source and destination accounts must be different',
      );
    }

    const amount = this.normalizeAmount(input.amount);
    const idempotencyKey = this.normalizeIdempotencyKey(input.idempotencyKey);
    const requestHash = this.requestHash({
      operation: 'transfer',
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amountCents: amount.cents,
    });

    return this.prisma.$transaction(async (tx) => {
      const existing = await this.findIdempotentTransaction(
        tx,
        idempotencyKey,
        requestHash,
      );
      if (existing !== null) {
        return this.toWalletTransaction(existing);
      }

      const accounts = await this.lockAccounts(tx, [
        input.fromAccountId,
        input.toAccountId,
      ]);
      const idempotentTransaction = await this.findExistingIdempotent(
        tx,
        idempotencyKey,
        requestHash,
      );
      if (idempotentTransaction !== null) {
        return this.toWalletTransaction(idempotentTransaction);
      }

      const fromAccount = accounts.find(
        (account) => account.id === input.fromAccountId,
      );
      const toAccount = accounts.find(
        (account) => account.id === input.toAccountId,
      );

      if (fromAccount === undefined || toAccount === undefined) {
        throw new NotFoundException(
          'Source or destination account was not found',
        );
      }
      if (fromAccount.currency !== toAccount.currency) {
        throw new BadRequestException(
          'Cross-currency transfers are not supported',
        );
      }

      const snapshot = await this.accountSnapshot(tx, input.fromAccountId);
      if (snapshot.availableCents < amount.cents) {
        throw new BadRequestException('Insufficient available balance');
      }

      const transaction = await tx.transaction.create({
        data: {
          accountFromId: input.fromAccountId,
          accountToId: input.toAccountId,
          amount: amount.decimal,
          status: 'COMPLETED',
          idempotencyKey,
          requestHash,
        },
      });

      return this.toWalletTransaction(transaction);
    }, this.transactionOptions());
  }

  private uniqueAccountLedger(account: {
    incoming: Array<{
      id: number;
      accountFromId: number | null;
      accountToId: number | null;
      amount: Prisma.Decimal;
      status: string;
      parentId: number | null;
      parent: {
        id: number;
        accountFromId: number | null;
        accountToId: number | null;
      } | null;
      createdAt: Date;
    }>;
    outgoing: Array<{
      id: number;
      accountFromId: number | null;
      accountToId: number | null;
      amount: Prisma.Decimal;
      status: string;
      parentId: number | null;
      parent: {
        id: number;
        accountFromId: number | null;
        accountToId: number | null;
      } | null;
      createdAt: Date;
    }>;
  }): LedgerTransaction[] {
    const transactions = new Map<number, (typeof account.incoming)[number]>();

    for (const transaction of [...account.incoming, ...account.outgoing]) {
      transactions.set(transaction.id, transaction);
    }

    return [...transactions.values()].map((transaction) =>
      this.toLedgerTransaction(transaction),
    );
  }

  private toLedgerTransaction(transaction: {
    id: number;
    accountFromId: number | null;
    accountToId: number | null;
    amount: Prisma.Decimal;
    status: string;
    parentId: number | null;
    parent?: {
      id: number;
      accountFromId: number | null;
      accountToId: number | null;
    } | null;
    createdAt: Date;
  }): LedgerTransaction {
    return {
      id: transaction.id,
      accountFromId: transaction.accountFromId,
      accountToId: transaction.accountToId,
      amount: transaction.amount,
      status: transaction.status as WalletTransactionStatus,
      parentId: transaction.parentId,
      parent: transaction.parent,
      createdAt: transaction.createdAt,
    };
  }

  private toWalletTransaction(transaction: {
    id: number;
    accountFromId: number | null;
    accountToId: number | null;
    amount: DecimalLike;
    status: string;
    parentId: number | null;
    createdAt: Date;
  }): WalletTransaction {
    return {
      id: transaction.id,
      fromAccountId: transaction.accountFromId,
      toAccountId: transaction.accountToId,
      amount: centsToAmount(amountToCents(transaction.amount)),
      status: transaction.status as WalletTransactionStatus,
      parentId: transaction.parentId,
      createdAt: transaction.createdAt,
    };
  }

  private normalizeAmount(value: number): NormalizedAmount {
    if (!Number.isFinite(value) || value <= 0) {
      throw new BadRequestException('Amount must be a positive finite number');
    }

    const cents = Math.round(value * 100);
    if (Math.abs(value * 100 - cents) > 1e-7) {
      throw new BadRequestException(
        'Amount must have at most two decimal places',
      );
    }
    if (cents > Number.MAX_SAFE_INTEGER) {
      throw new BadRequestException('Amount is too large');
    }

    return {
      cents,
      decimal: new Prisma.Decimal((cents / 100).toFixed(2)),
    };
  }

  private normalizeIdempotencyKey(
    value: string | undefined,
  ): string | undefined {
    if (value === undefined) {
      return undefined;
    }

    const normalized = value.trim();
    if (normalized.length === 0 || normalized.length > 128) {
      throw new BadRequestException(
        'Idempotency key must contain from 1 to 128 characters',
      );
    }

    return normalized;
  }

  private requestHash(payload: {
    operation: 'deposit' | 'withdraw' | 'transfer';
    accountId?: number;
    fromAccountId?: number;
    toAccountId?: number;
    amountCents: number;
  }): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async findIdempotentTransaction(
    tx: Prisma.TransactionClient,
    idempotencyKey: string | undefined,
    requestHash: string,
  ): Promise<Transaction | null> {
    if (idempotencyKey === undefined) {
      return null;
    }

    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))::text`,
    );

    return this.findExistingIdempotent(tx, idempotencyKey, requestHash);
  }

  private async findExistingIdempotent(
    tx: Prisma.TransactionClient,
    idempotencyKey: string | undefined,
    requestHash: string,
  ): Promise<Transaction | null> {
    if (idempotencyKey === undefined) {
      return null;
    }

    const existing = await tx.transaction.findUnique({
      where: { idempotencyKey },
    });
    if (existing === null) {
      return null;
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency key was already used for a different request',
      );
    }

    return existing;
  }

  private async lockAccounts(
    tx: Prisma.TransactionClient,
    accountIds: number[],
  ): Promise<LockedAccount[]> {
    const ids = [...new Set(accountIds)].sort((left, right) => left - right);
    const accounts = await tx.$queryRaw<LockedAccount[]>(
      Prisma.sql`
        SELECT id, currency
        FROM accounts
        WHERE id IN (${Prisma.join(ids)})
        ORDER BY id
        FOR UPDATE
      `,
    );

    if (accounts.length !== ids.length) {
      throw new NotFoundException('One or more accounts were not found');
    }

    return accounts;
  }

  private async accountSnapshot(
    tx: Prisma.TransactionClient,
    accountId: number,
  ): Promise<{ balanceCents: number; availableCents: number }> {
    const rows = await tx.$queryRaw<
      Array<{ balance: Prisma.Decimal; held: Prisma.Decimal }>
    >(Prisma.sql`
      SELECT
        COALESCE(SUM(
          CASE
            WHEN t.status = 'COMPLETED'::transaction_status AND t.account_to = ${accountId}
              THEN t.amount
            WHEN t.status = 'COMPLETED'::transaction_status AND t.account_from = ${accountId}
              THEN -t.amount
            ELSE 0
          END
        ), 0) AS balance,
        COALESCE(SUM(
          CASE
            WHEN t.status = 'HELD'::transaction_status
              AND t.account_from = ${accountId}
              AND NOT EXISTS (
                SELECT 1 FROM transactions child WHERE child.parent_id = t.id
              )
              THEN t.amount
            ELSE 0
          END
        ), 0) AS held
      FROM transactions t
      WHERE t.account_from = ${accountId} OR t.account_to = ${accountId}
    `);

    const balanceCents = amountToCents(rows[0].balance);
    const heldCents = amountToCents(rows[0].held);

    return {
      balanceCents,
      availableCents: balanceCents - heldCents,
    };
  }

  private transactionOptions(): {
    isolationLevel: Prisma.TransactionIsolationLevel;
    maxWait: number;
    timeout: number;
  } {
    return {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 15_000,
    };
  }
}
