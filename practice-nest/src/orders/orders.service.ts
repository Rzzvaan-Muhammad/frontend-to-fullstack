import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { customerByEmail, latestOrdersForCustomer, ordersWithEmail, pendingOrders } from './orders.queries';

@Injectable()
export class OrdersService {
  constructor(private readonly ds: DataSource) {}

  latestForCustomer(customerId: number, limit: number) {
    return latestOrdersForCustomer(this.ds, customerId, limit).getMany();
  }

  pending(limit: number) {
    return pendingOrders(this.ds, limit).getMany();
  }

  /** L3: a JOIN. Returns plain rows ({ id, total, status, email }), not entities. */
  withEmail(status: string, limit: number) {
    return ordersWithEmail(this.ds, status, limit).getRawMany();
  }

  async byEmail(email: string) {
    const customer = await customerByEmail(this.ds, email).getOne();
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }
}
