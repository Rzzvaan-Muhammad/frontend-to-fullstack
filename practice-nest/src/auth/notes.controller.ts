import { Body, Controller, Get, NotFoundException, NotImplementedException, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { JwtGuard } from './jwt.guard';

/**
 * L19 · Private notes. Every route needs a valid access token (JwtGuard puts { id, email } on req.user).
 *
 *  - create        (ready)  a note owned by the caller
 *  - getBuggy      (ready)  IDOR: any logged-in user can read ANY note by changing the id in the URL
 *  - get (TODO, step 5)     only the owner's note; someone else's → 404 (not 403: don't confirm it exists)
 */
@Controller()
@UseGuards(JwtGuard)
export class NotesController {
  constructor(private readonly ds: DataSource) {}

  @Post('auth/notes')
  async create(@Req() req: any, @Body() b: { text: string }) {
    const [n] = await this.ds.query(`INSERT INTO auth_notes (user_id, text) VALUES ($1, $2) RETURNING id, text`, [req.user.id, String(b?.text ?? '')]);
    return n;
  }

  /** BUGGY: "you're logged in" is not "this is yours". Insecure Direct Object Reference. */
  @Get('auth-buggy/notes/:id')
  async getBuggy(@Param('id', ParseIntPipe) id: number) {
    const [n] = await this.ds.query(`SELECT id, text FROM auth_notes WHERE id = $1`, [id]);
    if (!n) throw new NotFoundException();
    return n;
  }

  /**
   * 5 (TODO): put the owner INTO the query:
   *   SELECT id, text FROM auth_notes WHERE id = $1 AND user_id = $2     [id, req.user.id]
   * No row → NotFoundException. (Checking afterwards in JS also works, but scoping the query means you can't forget.)
   */
  @Get('auth/notes/:id')
  async get(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    throw new NotImplementedException('TODO L19 step 5: scope the note to req.user.id');
  }
}
