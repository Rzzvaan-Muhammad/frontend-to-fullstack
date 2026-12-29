import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWallets1762819200000 implements MigrationInterface {
  name = 'CreateWallets1762819200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "wallets" (
        "id"      integer PRIMARY KEY,
        "balance" bigint  NOT NULL,
        "version" integer NOT NULL DEFAULT 1
      )
    `);
    // TODO (practice step 5): don't edit this file. Create a NEW migration:
    //   npm run migration:create -- src/migrations/WalletsBalanceNonNegative
    // and add: ALTER TABLE "wallets" ADD CONSTRAINT "ck_wallets_balance_non_negative" CHECK ("balance" >= 0)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "wallets"`);
  }
}
