import { MigrationInterface, QueryRunner } from 'typeorm';

/** L13 (given): bank accounts for the unit-of-work practice. Money in minor units (bigint). */
export class CreateAccounts1797100000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "accounts" (
        "id"         serial      PRIMARY KEY,
        "owner_name" text        NOT NULL,
        "branch"     text        NOT NULL DEFAULT 'main',
        "balance"    bigint      NOT NULL DEFAULT 0 CONSTRAINT "ck_accounts_balance_non_negative" CHECK ("balance" >= 0),
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE INDEX "idx_accounts_branch" ON "accounts" ("branch")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "accounts"`);
  }
}
