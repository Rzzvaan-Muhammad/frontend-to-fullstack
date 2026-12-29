import { IsEmail, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export class SignupDto {
  @IsEmail()
  email: string;
}

/**
 * Deliberately loose: no Min(0) on total, no IsIn([...]) on status,
 * so the DATABASE constraints are what gets tested in L5.
 */
export class CreateOrderDto {
  @IsInt()
  customerId: number;

  @IsInt()
  total: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  status?: string;
}
