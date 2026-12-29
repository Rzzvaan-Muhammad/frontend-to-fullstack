import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** L18 (given): what a client may send. The controller uses these with a ValidationPipe. */
export class CreateNoteDto {
  @IsString() @MinLength(1) @MaxLength(100) title!: string;
  @IsOptional() @IsString() body?: string | null;
}

/** PUT replaces the whole note: title is required, a missing body means "no body" (null) */
export class ReplaceNoteDto extends CreateNoteDto {}

/** PATCH changes only what is sent */
export class PatchNoteDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) title?: string;
  @IsOptional() @IsString() body?: string | null;
}
