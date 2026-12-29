import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { NotesController } from './notes.controller';

/** L19 · Auth practice. */
@Module({ controllers: [AuthController, NotesController], providers: [AuthService] })
export class AuthModule {}
