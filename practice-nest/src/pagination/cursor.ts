import { BadRequestException } from '@nestjs/common';

/**
 * Opaque cursor helpers (given, not part of the exercise).
 *
 * The cursor is the bookmark: the (created_at, id) of the LAST row the client saw.
 * We pack it into base64url so the client treats it as a meaningless token:
 * it just sends back whatever `nextCursor` it received.
 *
 *   encodeCursor('2026-11-07 18:07:53.988123+05', '63565')  →  'WyIyMDI2LTExLTA3IDE4OjA3...'
 *   decodeCursor('WyIyMDI2...')                              →  { createdAt: '2026-11-07 18:07:53.988123+05', id: '63565' }
 *
 * ⚠️  createdAt must be the EXACT text Postgres stores (microseconds), e.g. from
 *     `created_at::text`. A JS Date (or .toISOString()) keeps only milliseconds,
 *     and rows will be skipped (see L6 notes, Idea 4).
 */
export function encodeCursor(createdAtText: string, id: string | number): string {
  return Buffer.from(JSON.stringify([createdAtText, String(id)])).toString('base64url');
}

export function decodeCursor(cursor: string): { createdAt: string; id: string } {
  try {
    const [createdAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof createdAt !== 'string' || !/^\d+$/.test(String(id))) throw new Error();
    return { createdAt, id: String(id) };
  } catch {
    throw new BadRequestException('Invalid cursor');
  }
}
