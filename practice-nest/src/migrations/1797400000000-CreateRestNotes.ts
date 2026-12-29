import { MigrationInterface, QueryRunner } from 'typeorm';

/** L18 (given): notes for the REST practice. version goes up on every change (used for the ETag). */
export class CreateRestNotes1797400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "rest_notes" (
        "id"         serial      PRIMARY KEY,
        "title"      text        NOT NULL,
        "body"       text,
        "version"    integer     NOT NULL DEFAULT 1,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "rest_notes"`);
  }
}
