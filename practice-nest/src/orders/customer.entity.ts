import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('customers')
export class Customer {
  @PrimaryColumn('integer')
  id: number;

  // Stored with mixed case on purpose (e.g. "User777@Example.com"),
  // so a case-insensitive lookup needs lower(email). See L2 experiment Q-email.
  @Column('text')
  email: string;
}
