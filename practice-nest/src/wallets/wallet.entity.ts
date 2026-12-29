import { Column, Entity, PrimaryColumn } from 'typeorm';

// pg returns bigint as a STRING (JS numbers lose precision above 2^53).
// This transformer converts it to a number, which is safe for practice-sized balances.
const bigintToNumber = {
  to: (v: number) => v,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

@Entity('wallets')
export class Wallet {
  @PrimaryColumn('integer')
  id: number;

  // Money as integer minor units (paisa / cents), never float.
  @Column('bigint', { transformer: bigintToNumber })
  balance: number;

  // TODO (Fix C): try changing this to @VersionColumn() and keep the buggy read -> save code.
  // Then run the race script and read the SQL log. Does the UPDATE include "AND version = ..."?
  @Column('integer', { default: 1 })
  version: number;
}
