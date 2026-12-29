import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export type Note = { id: number; title: string; body: string | null; version: number; createdAt: string; updatedAt: string };
const row = (r: any): Note => ({ id: r.id, title: r.title, body: r.body, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at });

/** L18 (given): plain data access for notes. No HTTP here: status codes are the controller's job. */
@Injectable()
export class NotesStore {
  constructor(private readonly ds: DataSource) {}

  async create(title: string, body: string | null): Promise<Note> {
    const [r] = await this.ds.query(`INSERT INTO rest_notes (title, body) VALUES ($1, $2) RETURNING *`, [title, body]);
    return row(r);
  }

  async find(id: number): Promise<Note | null> {
    const [r] = await this.ds.query(`SELECT * FROM rest_notes WHERE id = $1`, [id]);
    return r ? row(r) : null;
  }

  /**
   * Sets the given fields (undefined = leave as is, null = clear), bumps version.
   * With expectedVersion it changes the row ONLY if its version still matches (optimistic lock, L1),
   * and returns 'stale' when it doesn't.
   */
  async update(id: number, fields: { title?: string; body?: string | null }, expectedVersion?: number): Promise<Note | null | 'stale'> {
    const sets: string[] = [], vals: any[] = [id];
    if (fields.title !== undefined) { vals.push(fields.title); sets.push(`title = $${vals.length}`); }
    if (fields.body !== undefined) { vals.push(fields.body); sets.push(`body = $${vals.length}`); }
    sets.push('version = version + 1', 'updated_at = now()');
    let where = 'id = $1';
    if (expectedVersion !== undefined) { vals.push(expectedVersion); where += ` AND version = $${vals.length}`; }
    const [rows] = await this.ds.query(`UPDATE rest_notes SET ${sets.join(', ')} WHERE ${where} RETURNING *`, vals);
    if (rows?.length) return row(rows[0]);
    if (expectedVersion !== undefined && (await this.find(id))) return 'stale';
    return null;
  }

  async remove(id: number): Promise<boolean> {
    const [, affected] = await this.ds.query(`DELETE FROM rest_notes WHERE id = $1`, [id]);
    return affected > 0;
  }
}
