import { MigrationInterface, QueryRunner } from 'typeorm';

/** L14 (given): a tiny shop. Stock can't go below 0 (CHECK), so an over-sized order fails in the DB. */
export class CreateShop1797200000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "shop_products" (
        "id"    serial  PRIMARY KEY,
        "name"  text    NOT NULL,
        "stock" integer NOT NULL CONSTRAINT "ck_shop_products_stock_non_negative" CHECK ("stock" >= 0)
      )`);
    await queryRunner.query(`
      CREATE TABLE "shop_orders" (
        "id"         serial      PRIMARY KEY,
        "product_id" integer     NOT NULL REFERENCES "shop_products" ("id"),
        "qty"        integer     NOT NULL CHECK ("qty" > 0),
        "email"      text        NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE INDEX "idx_shop_orders_product" ON "shop_orders" ("product_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "shop_orders"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shop_products"`);
  }
}
