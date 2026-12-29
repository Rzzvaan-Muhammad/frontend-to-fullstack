import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { NotesStore } from './rest.store';

/**
 * L18 · 1 (BUGGY, ready): the API many first versions look like.
 *   - every answer is 2xx with { success, data | error }, so clients must parse bodies to find errors
 *   - a missing note is 200 { success: false } instead of 404
 *   - a missing title crashes with a 500 instead of a 400 that says which field
 *   - PUT changes only what you send (that's PATCH), no Location on create, DELETE of nothing says 200
 */
@Controller('rest-buggy/notes')
export class RestBuggyController {
  constructor(private readonly store: NotesStore) {}

  @Post()
  async create(@Body() b: any) {
    if (b.title.length > 100) return { success: false, error: 'title too long' }; // b.title undefined → TypeError → 500
    return { success: true, data: await this.store.create(b.title, b.body ?? null) };
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const note = await this.store.find(Number(id));
    return note ? { success: true, data: note } : { success: false, error: 'not found' };
  }

  @Put(':id')
  async put(@Param('id') id: string, @Body() b: any) {
    const note = await this.store.update(Number(id), { title: b.title, body: b.body });
    return note ? { success: true, data: note } : { success: false, error: 'not found' };
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.store.remove(Number(id));
    return { success: true };
  }
}
