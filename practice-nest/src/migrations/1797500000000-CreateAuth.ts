import { MigrationInterface, QueryRunner } from 'typeorm';

/** L19 (given): users, their refresh tokens (stored hashed), and private notes. */
export class CreateAuth1797500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "auth_users" (
        "id"            serial PRIMARY KEY,
        "email"         text   NOT NULL,
        "password_hash" text   NOT NULL,
        "created_at"    timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_auth_users_email" ON "auth_users" (lower("email"))`);
    await queryRunner.query(`
      CREATE TABLE "auth_refresh_tokens" (
        "id"          serial      PRIMARY KEY,
        "user_id"     integer     NOT NULL REFERENCES "auth_users" ("id") ON DELETE CASCADE,
        "token_hash"  text        NOT NULL UNIQUE,
        "family_id"   uuid        NOT NULL,
        "expires_at"  timestamptz NOT NULL,
        "revoked_at"  timestamptz,
        "created_at"  timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE INDEX "idx_auth_refresh_family" ON "auth_refresh_tokens" ("family_id")`);
    await queryRunner.query(`
      CREATE TABLE "auth_notes" (
        "id"      serial  PRIMARY KEY,
        "user_id" integer NOT NULL REFERENCES "auth_users" ("id") ON DELETE CASCADE,
        "text"    text    NOT NULL
      )`);
    await queryRunner.query(`CREATE INDEX "idx_auth_notes_user" ON "auth_notes" ("user_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_notes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_refresh_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_users"`);
  }
}
