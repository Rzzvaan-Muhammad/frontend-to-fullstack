import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { IsEmail, IsString, MinLength } from 'class-validator';
import { AuthService } from './auth.service';

export class Credentials {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
}
export class RefreshBody {
  @IsString() refreshToken!: string;
}

/**
 * L19 · Auth.
 *   curl -X POST localhost:3040/auth/register -H 'Content-Type: application/json' -d '{"email":"ali@example.com","password":"password123"}'
 *   curl -X POST localhost:3040/auth/login    -H 'Content-Type: application/json' -d '{"email":"ali@example.com","password":"password123"}'
 */
@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('auth-buggy/register')
  registerBuggy(@Body() b: Credentials) { return this.auth.registerBuggy(b.email, b.password); }

  @Post('auth/register')
  register(@Body() b: Credentials) { return this.auth.register(b.email, b.password); }

  @Post('auth/login')
  @HttpCode(200)
  login(@Body() b: Credentials) { return this.auth.login(b.email, b.password); }

  @Post('auth/refresh')
  @HttpCode(200)
  refresh(@Body() b: RefreshBody) { return this.auth.refresh(b.refreshToken); }
}
