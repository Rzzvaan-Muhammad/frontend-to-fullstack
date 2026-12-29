import { MigrationInterface, QueryRunner } from 'typeorm';

/** L24 (given): profiles that users edit and then read back (the classic read-your-writes case). */
export class CreateReplicaProfiles1797800000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "replica_profiles" (
        "id"         serial      PRIMARY KEY,
        "name"       text        NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`INSERT INTO "replica_profiles" (name) VALUES ('Ali'), ('Sara'), ('Omar')`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "replica_profiles"`);
  }
}
