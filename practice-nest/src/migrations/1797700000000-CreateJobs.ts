import { MigrationInterface, QueryRunner } from 'typeorm';

/** L22 (given): a job queue in Postgres, the users it's for, and a log of emails "sent" by the fake mailer. */
export class CreateJobs1797700000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "jobs" (
        "id"           bigserial   PRIMARY KEY,
        "type"         text        NOT NULL,
        "payload"      jsonb       NOT NULL,
        "status"       text        NOT NULL DEFAULT 'queued' CHECK ("status" IN ('queued', 'running', 'done', 'dead')),
        "attempts"     integer     NOT NULL DEFAULT 0,
        "run_at"       timestamptz NOT NULL DEFAULT now(),
        "locked_until" timestamptz,
        "last_error"   text,
        "created_at"   timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE INDEX "idx_jobs_ready" ON "jobs" ("status", "run_at")`);
    await queryRunner.query(`CREATE TABLE "jobs_users" ("id" serial PRIMARY KEY, "email" text NOT NULL UNIQUE, "created_at" timestamptz NOT NULL DEFAULT now())`);
    await queryRunner.query(`CREATE TABLE "l22_mail_log" ("id" serial PRIMARY KEY, "email" text NOT NULL, "job_id" bigint, "sent_at" timestamptz NOT NULL DEFAULT now())`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "l22_mail_log"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "jobs_users"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "jobs"`);
  }
}
