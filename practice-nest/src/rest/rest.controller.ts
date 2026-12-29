import { Body, Controller, Delete, Get, Headers, HttpCode, NotImplementedException, Param, ParseIntPipe, Patch, Post, Put, Res, UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
import { CreateNoteDto, PatchNoteDto, ReplaceNoteDto } from './note.dto';
import { ProblemDetailsFilter } from './problem.filter';
import { NotesStore } from './rest.store';

/** the ETag of a note: changes whenever the note changes */
export const etagOf = (version: number) => `"v${version}"`;
/** "v3" or W/"v3" → 3; undefined when the header is missing or not ours */
export const versionFrom = (ifMatch?: string) => { const m = ifMatch?.match(/^(?:W\/)?"v(\d+)"$/); return m ? Number(m[1]) : undefined; };

/**
 * L18 · REST semantics (TODO, steps 3–6). The status code IS the answer; the body is the details.
 *
 *   POST   /rest/notes        → 201 Created + Location: /rest/notes/<id> + the note
 *   GET    /rest/notes/:id    → 200 + ETag: "v<version>" + the note | 404
 *   PUT    /rest/notes/:id    → replace: title required, missing body becomes null → 200 + ETag | 404
 *   PATCH  /rest/notes/:id    → change only what's sent → 200 + ETag | 404
 *                               with If-Match: "v3" and the note is no longer v3 → 412 Precondition Failed
 *   DELETE /rest/notes/:id    → 204 No Content (no body) | 404
 *   bad input (validation)    → 400, application/problem+json with the field errors
 *   every error               → application/problem+json (step 2, problem.filter.ts)
 *
 * The ValidationPipe below already rejects bad bodies with a 400 (whitelist strips unknown fields).
 * Throw Nest's exceptions for errors: NotFoundException, PreconditionFailedException.
 * Set headers with @Res({ passthrough: true }) res: res.setHeader('ETag', etagOf(n.version)); res.location(...)
 */
@Controller('rest/notes')
@UseFilters(ProblemDetailsFilter)
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class RestController {
  constructor(private readonly store: NotesStore) {}

  /** 3 (TODO): 201 + Location header + the created note (and its ETag) */
  @Post()
  async create(@Body() dto: CreateNoteDto, @Res({ passthrough: true }) res: any) {
    throw new NotImplementedException('TODO L18 step 3: 201 + Location');
  }

  /** 4 (TODO): 200 + ETag, or NotFoundException(`note ${id} not found`) */
  @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: any) {
    throw new NotImplementedException('TODO L18 step 4: 200 + ETag | 404');
  }

  /** 5 (TODO): replace the whole note: body = dto.body ?? null. 200 + ETag | 404 */
  @Put(':id')
  async replace(@Param('id', ParseIntPipe) id: number, @Body() dto: ReplaceNoteDto, @Res({ passthrough: true }) res: any) {
    throw new NotImplementedException('TODO L18 step 5: PUT replaces');
  }

  /**
   * 5 (TODO): change only the fields sent. With an If-Match header, pass versionFrom(ifMatch) to
   * store.update(...); a 'stale' result → PreconditionFailedException (412). 200 + new ETag | 404
   */
  @Patch(':id')
  async patch(@Param('id', ParseIntPipe) id: number, @Body() dto: PatchNoteDto, @Headers('if-match') ifMatch: string | undefined, @Res({ passthrough: true }) res: any) {
    throw new NotImplementedException('TODO L18 step 5: PATCH + If-Match');
  }

  /** 6 (TODO): 204 with no body (@HttpCode(204) and return nothing), or 404 */
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    throw new NotImplementedException('TODO L18 step 6: 204 | 404');
  }
}

void HttpCode;
