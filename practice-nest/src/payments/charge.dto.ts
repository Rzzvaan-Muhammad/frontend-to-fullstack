import { IsInt, IsPositive } from 'class-validator';

export class ChargeDto {
  @IsInt()
  @IsPositive()
  userId!: number;

  /** minor units (paisa / cents), like wallets.balance */
  @IsInt()
  @IsPositive()
  amount!: number;
}
