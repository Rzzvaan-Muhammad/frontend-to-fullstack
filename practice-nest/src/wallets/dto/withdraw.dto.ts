import { IsInt, IsOptional, Min } from 'class-validator';

export class WithdrawDto {
  @IsInt()
  @Min(1)
  amount: number;
}

export class ResetDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  balance: number = 150;
}
