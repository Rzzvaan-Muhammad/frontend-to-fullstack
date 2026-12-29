import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * L22 (given): a pretend email provider OUTSIDE your transaction.
 *  - each send takes 300 ms
 *  - an address containing "flaky" fails the FIRST time it's tried (a provider timeout), then works
 *  - a successful send is written to l22_mail_log on its own connection (like a real provider: no rollback)
 */
@Injectable()
export class FakeMailer {
  private tried = new Set<string>();
  constructor(private readonly ds: DataSource) {}

  async sendWelcome(email: string, jobId: number | null) {
    await new Promise((r) => setTimeout(r, 300));
    if (email.includes('flaky') && !this.tried.has(email)) {
      this.tried.add(email);
      throw new Error(`mail provider timeout for ${email}`);
    }
    await this.ds.query(`INSERT INTO l22_mail_log (email, job_id) VALUES ($1, $2)`, [email, jobId]);
  }
}
