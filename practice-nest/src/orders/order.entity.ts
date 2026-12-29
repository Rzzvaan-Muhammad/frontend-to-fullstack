import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Customer } from './customer.entity';

const bigintToNumber = {
  to: (v: number) => v,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

// L2 starts with NO indexes on this table except the primary key.
// The foreign key below creates a RULE (customer must exist), not a search SHORTCUT.
//
// TODO (L2): once you've recorded the baseline with `npm run explain`, add your indexes in a
// NEW migration (CONCURRENTLY, with `transaction = false`; see docs/L2-indexes-practice.md).
// You can also declare them here with @Index(...) so the entity documents them,
// but the migration is what builds them.
@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'customer_id', type: 'integer' })
  customerId: number;

  @ManyToOne(() => Customer)
  @JoinColumn({ name: 'customer_id', foreignKeyConstraintName: 'fk_orders_customer_id' })
  customer: Customer;

  // 'DELIVERED' (~90%), 'PENDING' (~5%), 'CANCELLED' (~5%) after seeding
  @Column({ type: 'varchar', length: 20 })
  status: string;

  // Money as integer minor units
  @Column({ type: 'bigint', transformer: bigintToNumber })
  total: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
