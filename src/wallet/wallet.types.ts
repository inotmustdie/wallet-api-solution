import {
  Field,
  Float,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';

export enum WalletTransactionStatus {
  HELD = 'HELD',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

registerEnumType(WalletTransactionStatus, {
  name: 'TransactionStatus',
});

@ObjectType()
export class WalletTransaction {
  @Field(() => Int)
  id!: number;

  @Field(() => Int, { nullable: true })
  fromAccountId!: number | null;

  @Field(() => Int, { nullable: true })
  toAccountId!: number | null;

  @Field(() => Float)
  amount!: number;

  @Field(() => WalletTransactionStatus)
  status!: WalletTransactionStatus;

  @Field(() => Int, { nullable: true })
  parentId!: number | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}

@ObjectType()
export class WalletAccount {
  @Field(() => Int)
  id!: number;

  @Field()
  currency!: string;

  @Field(() => Float)
  balance!: number;

  @Field(() => Float)
  available!: number;

  @Field(() => [WalletTransaction])
  transactions!: WalletTransaction[];
}

@ObjectType()
export class MonthlyStat {
  @Field()
  month!: string;

  @Field()
  currency!: string;

  @Field(() => Float)
  income!: number;

  @Field(() => Float)
  expense!: number;

  @Field(() => Int)
  count!: number;
}

@ObjectType()
export class WalletUser {
  @Field(() => Int)
  id!: number;

  @Field()
  name!: string;

  @Field(() => [WalletAccount])
  accounts!: WalletAccount[];

  @Field(() => [MonthlyStat])
  monthlyStats!: MonthlyStat[];
}

@InputType()
export class DepositInput {
  @Field(() => Int)
  accountId!: number;

  @Field(() => Float)
  amount!: number;

  @Field(() => String, { nullable: true })
  idempotencyKey?: string;
}

@InputType()
export class WithdrawInput {
  @Field(() => Int)
  accountId!: number;

  @Field(() => Float)
  amount!: number;

  @Field(() => String, { nullable: true })
  idempotencyKey?: string;
}

@InputType()
export class TransferInput {
  @Field(() => Int)
  fromAccountId!: number;

  @Field(() => Int)
  toAccountId!: number;

  @Field(() => Float)
  amount!: number;

  @Field(() => String, { nullable: true })
  idempotencyKey?: string;
}
