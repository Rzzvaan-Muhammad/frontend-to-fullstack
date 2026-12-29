import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

const bigintToNumber = { to: (v: number) => v, from: (v: string | null) => (v === null ? null : Number(v)) };

/** L13: a bank account. Two fields that different requests change: owner_name and balance. */
@Entity('accounts')
export class Account {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'owner_name', type: 'text' })
  ownerName: string;

  @Column({ type: 'text', default: 'main' })
  branch: string;

  @Column({ type: 'bigint', transformer: bigintToNumber })
  balance: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
