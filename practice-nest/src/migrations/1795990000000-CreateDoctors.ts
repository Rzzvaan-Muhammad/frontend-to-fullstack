import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * L8 (given): a tiny table for the write-skew exercise.
 * Rule the app must keep: every shift has AT LEAST ONE doctor on call.
 */
export class CreateDoctors1795990000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "doctors" (
        "id"      integer PRIMARY KEY,
        "name"    varchar(50) NOT NULL,
        "shift"   varchar(20) NOT NULL,
        "on_call" boolean NOT NULL DEFAULT true
      )`);
    await queryRunner.query(`CREATE INDEX "idx_doctors_shift" ON "doctors" ("shift")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "doctors"`);
  }
}
