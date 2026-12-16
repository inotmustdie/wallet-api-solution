import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { WalletService } from './wallet.service.js';
import {
  DepositInput,
  TransferInput,
  WalletTransaction,
  WalletUser,
  WithdrawInput,
} from './wallet.types.js';

@Resolver(() => WalletUser)
export class WalletResolver {
  constructor(private readonly walletService: WalletService) {}

  @Query(() => WalletUser, { name: 'user' })
  user(
    @Args('name', { type: () => String }) name: string,
  ): Promise<WalletUser> {
    return this.walletService.getUser(name);
  }

  @Mutation(() => WalletTransaction)
  deposit(
    @Args('input', { type: () => DepositInput }) input: DepositInput,
  ): Promise<WalletTransaction> {
    return this.walletService.deposit(input);
  }

  @Mutation(() => WalletTransaction)
  withdraw(
    @Args('input', { type: () => WithdrawInput }) input: WithdrawInput,
  ): Promise<WalletTransaction> {
    return this.walletService.withdraw(input);
  }

  @Mutation(() => WalletTransaction)
  transfer(
    @Args('input', { type: () => TransferInput }) input: TransferInput,
  ): Promise<WalletTransaction> {
    return this.walletService.transfer(input);
  }
}
