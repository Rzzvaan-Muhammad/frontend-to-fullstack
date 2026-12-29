import { Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ReplicaDb } from './replica-db';

export type Read = { profile: { id: number; name: string }; readFrom: 'replica' | 'primary' };

/**
 * L24 · Read replicas and replication lag.
 *
 *  1  updateBuggy + getBuggy (ready)  write on the primary, read on the replica → the user sees their OLD name
 *  2  update (TODO)  write on the primary, then remember the WAL position (LSN) this user must see
 *  3  get    (TODO)  read on the replica only if it has replayed up to that LSN; otherwise read the primary
 *
 * LSN (Log Sequence Number) = a position in the primary's write-ahead log (L7). Every commit moves it forward.
 * The replica replays the log in order, so "replica replay LSN ≥ my write's LSN" means "the replica has my write".
 */
@Injectable()
export class ReplicaService {
  /** userId → the LSN of their last write. In a real app: in the session/cookie, so every instance knows it. */
  private lastWriteLsn = new Map<string, string>();

  constructor(
    private readonly primary: DataSource,
    private readonly replica: ReplicaDb,
  ) {}

  private async readProfile(ds: DataSource, id: number) {
    const [p] = await ds.query(`SELECT id, name FROM replica_profiles WHERE id = $1`, [id]);
    if (!p) throw new NotFoundException(`profile ${id} not found`);
    return p as { id: number; name: string };
  }

  /** 1 (ready) */
  async updateBuggy(id: number, name: string) {
    const [, affected] = await this.primary.query(`UPDATE replica_profiles SET name = $2, updated_at = now() WHERE id = $1`, [id, name]);
    if (!affected) throw new NotFoundException(`profile ${id} not found`);
    return { ok: true };
  }

  /** 1 (BUGGY, ready): every read goes to the replica, so right after a write you read the past */
  async getBuggy(id: number): Promise<Read> {
    return { profile: await this.readProfile(await this.replica.get(), id), readFrom: 'replica' };
  }

  /**
   * 2 (TODO):
   *  - the same UPDATE on this.primary (404 when affected is 0)
   *  - then ask the primary where its log is now:  SELECT pg_current_wal_lsn()::text AS lsn
   *    (after the commit, so this position includes your change)
   *  - this.lastWriteLsn.set(userId, lsn); return { ok: true, lsn }
   */
  async update(id: number, name: string, userId: string) {
    throw new NotImplementedException('TODO L24 step 2: write + remember the LSN');
  }

  /**
   * 3 (TODO): read-your-writes.
   *  - const need = this.lastWriteLsn.get(userId)
   *  - no recent write → read the replica (readFrom: 'replica'): most reads should go there, that's the point
   *  - otherwise ask the replica:  SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS caught_up   [need]
   *      caught up → replica (and you may delete the entry);  not yet → read this.primary (readFrom: 'primary')
   *  - return { profile, readFrom }
   */
  async get(id: number, userId: string): Promise<Read> {
    throw new NotImplementedException('TODO L24 step 3: replica only when it has my write');
  }

  /** how far behind is the replica right now? (for the demo and for you) */
  async lag() {
    const [{ lsn }] = await this.primary.query(`SELECT pg_current_wal_lsn()::text AS lsn`);
    const [r] = await (await this.replica.get()).query(`SELECT pg_last_wal_replay_lsn()::text AS replay, pg_is_in_recovery() AS replica, now() - pg_last_xact_replay_timestamp() AS since_last_replay`);
    const [{ bytes }] = await this.primary.query(`SELECT pg_wal_lsn_diff($1::pg_lsn, $2::pg_lsn)::bigint AS bytes`, [lsn, r.replay]);
    return { primaryLsn: lsn, replicaReplayLsn: r.replay, bytesBehind: Number(bytes), isReplica: r.replica };
  }
}
