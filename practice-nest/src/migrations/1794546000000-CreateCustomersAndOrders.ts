import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * L2 Indexes: the tables to practise on.
 * Deliberately NO indexes except the primary keys. The foreign key on customer_id is a RULE,
 * not an index. Your own index migration comes later, as a NEW file.
 */
export class CreateCustomersAndOrders1794546000000 implements MigrationInterface {
  name = 'CreateCustomersAndOrders1794546000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "customers" (
        "id"    integer PRIMARY KEY,
        "email" text    NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "orders" (
        "id"          bigserial   PRIMARY KEY,
        "customer_id" integer     NOT NULL,
        "status"      varchar(20) NOT NULL,
        "total"       bigint      NOT NULL,
        "created_at"  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_orders_customer_id" FOREIGN KEY ("customer_id") REFERENCES "customers" ("id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "orders"`);
    await queryRunner.query(`DROP TABLE "customers"`);
  }
}
