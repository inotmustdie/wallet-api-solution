import {
  accountSnapshot,
  LedgerAccount,
  LedgerTransaction,
  monthlyStats,
} from '../../src/wallet/wallet.calculations.js';
import { WalletTransactionStatus } from '../../src/wallet/wallet.types.js';

function transaction(
  overrides: Partial<LedgerTransaction> & Pick<LedgerTransaction, 'id' | 'amount' | 'status'>,
): LedgerTransaction {
  return {
    accountFromId: null,
    accountToId: 101,
    parentId: null,
    parent: null,
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('wallet calculations', () => {
  it('uses completed entries for balance and reserves only unsettled outgoing holds', () => {
    const transactions = [
      transaction({
        id: 1,
        amount: { toString: () => '2500.10' },
        status: WalletTransactionStatus.COMPLETED,
      }),
      transaction({
        id: 2,
        accountFromId: 101,
        accountToId: null,
        amount: { toString: () => '300.00' },
        status: WalletTransactionStatus.HELD,
      }),
      transaction({
        id: 3,
        accountFromId: 101,
        accountToId: null,
        amount: { toString: () => '80.00' },
        status: WalletTransactionStatus.HELD,
      }),
      transaction({
        id: 4,
        accountFromId: 101,
        accountToId: 801,
        amount: { toString: () => '80.00' },
        status: WalletTransactionStatus.COMPLETED,
        parentId: 3,
      }),
    ];

    expect(accountSnapshot(101, transactions)).toEqual({
      balanceCents: 242_010,
      availableCents: 212_010,
    });
  });

  it('cuts months in UTC, excludes internal transfers and nets refunds against expense', () => {
    const accounts: LedgerAccount[] = [
      {
        id: 101,
        currency: 'USD',
        transactions: [
          transaction({
            id: 1,
            accountFromId: 101,
            accountToId: 801,
            amount: { toString: () => '199.99' },
            status: WalletTransactionStatus.COMPLETED,
            createdAt: new Date('2026-01-20T14:00:00.000Z'),
          }),
          transaction({
            id: 2,
            accountFromId: 801,
            accountToId: 101,
            amount: { toString: () => '50.00' },
            status: WalletTransactionStatus.COMPLETED,
            parentId: 1,
            parent: { id: 1, accountFromId: 101, accountToId: 801 },
            createdAt: new Date('2026-01-25T11:00:00.000Z'),
          }),
          transaction({
            id: 3,
            accountFromId: 101,
            accountToId: 102,
            amount: { toString: () => '1000.00' },
            status: WalletTransactionStatus.COMPLETED,
            createdAt: new Date('2026-01-10T12:00:00.000Z'),
          }),
          transaction({
            id: 4,
            accountFromId: null,
            accountToId: 101,
            amount: { toString: () => '0.30' },
            status: WalletTransactionStatus.COMPLETED,
            createdAt: new Date('2026-02-01T00:00:00.000Z'),
          }),
          transaction({
            id: 5,
            accountFromId: 101,
            accountToId: 801,
            amount: { toString: () => '12.34' },
            status: WalletTransactionStatus.COMPLETED,
            createdAt: new Date('2026-01-31T23:30:00.000-05:00'),
          }),
        ],
      },
      {
        id: 102,
        currency: 'USD',
        transactions: [
          transaction({
            id: 3,
            accountFromId: 101,
            accountToId: 102,
            amount: { toString: () => '1000.00' },
            status: WalletTransactionStatus.COMPLETED,
            createdAt: new Date('2026-01-10T12:00:00.000Z'),
          }),
        ],
      },
      {
        id: 103,
        currency: 'EUR',
        transactions: [
          transaction({
            id: 6,
            accountFromId: null,
            accountToId: 103,
            amount: { toString: () => '1012.00' },
            status: WalletTransactionStatus.COMPLETED,
            createdAt: new Date('2026-02-20T12:00:00.000Z'),
          }),
        ],
      },
    ];

    expect(monthlyStats(accounts)).toEqual([
      { month: '2026-02', currency: 'EUR', income: 1012, expense: 0, count: 1 },
      { month: '2026-02', currency: 'USD', income: 0.3, expense: 12.34, count: 2 },
      { month: '2026-01', currency: 'USD', income: 0, expense: 149.99, count: 2 },
    ]);
  });
});
