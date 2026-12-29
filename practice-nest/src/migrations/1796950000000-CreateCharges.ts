import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * L11 (given): the charges table. One row = money taken from a user.
 *
 * idempotency_key is here ONLY for the buggy endpoint (it looks the key up in this table).
 * It has a normal index, NOT a unique one, on purpose: that's why the buggy check-then-insert races.
 * Your fix uses its own table, idempotency_keys (step 2, your migration).
 */
export class CreateCharges1796950000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "charges" (
        "id"              bigserial   PRIMARY KEY,
        "user_id"         integer     NOT NULL,
        "amount"          bigint      NOT NULL CONSTRAINT "ck_charges_amount_positive" CHECK ("amount" > 0),
        "idempotency_key" text,
        "created_at"      timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE INDEX "idx_charges_user_key" ON "charges" ("user_id", "idempotency_key")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "charges"`);
  }
}
