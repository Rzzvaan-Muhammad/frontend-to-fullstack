import { MigrationInterface, QueryRunner } from 'typeorm';

/** L21 (given): a small orders table for the caching practice, with 10,000 sample rows. */
export class CreateL21Orders1797600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "shop_orders_l21" (
        "id"         serial      PRIMARY KEY,
        "status"     text        NOT NULL,
        "total"      bigint      NOT NULL CHECK ("total" >= 0),
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`
      INSERT INTO "shop_orders_l21" (status, total)
      SELECT CASE WHEN g % 10 = 0 THEN 'PENDING' ELSE 'DELIVERED' END, (g * 37) % 10000 + 100
      FROM generate_series(1, 10000) g`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "shop_orders_l21"`);
  }
}
