import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Customer } from '../orders/customer.entity';
import { Order } from '../orders/order.entity';
import { N1Controller } from './n1.controller';
import { N1Service } from './n1.service';

/** L12 · N+1 hands-on practice. */
@Module({
  imports: [TypeOrmModule.forFeature([Customer, Order])],
  controllers: [N1Controller],
  providers: [N1Service],
})
export class N1Module {}
