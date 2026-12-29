import { In, Repository } from 'typeorm';
import { Order } from '../orders/order.entity';

/**
 * L12 step 5 (TODO): a tiny DataLoader, written by you, so you see the mechanism.
 *
 * GraphQL-style code asks for ONE customer's orders at a time: `loader.load(customerId)`, from
 * many places at once (see feed() in n1.service.ts). The loader must NOT query right away. Instead:
 *
 *  1. load(id) puts the id in a queue and returns a Promise for that customer's orders.
 *  2. The FIRST load() of a batch schedules ONE flush for later in the same tick:
 *       queueMicrotask(flush)   (or: Promise.resolve().then(flush))
 *     so every load() made by the code that is running now joins the same batch.
 *  3. flush() takes all queued ids, runs ONE query:
 *       orders.find({ where: { customerId: In(ids) }, order: { id: 'ASC' } })
 *     groups the rows by customerId in a Map, and resolves each waiting Promise with its own list
 *     (an empty array for a customer with no orders).
 *  4. If the query fails, reject every waiting Promise with that error.
 *
 * Make a NEW loader per request (n1.service.ts already does), so nothing is shared between users.
 * The same id asked twice in one batch may share one Promise (that's DataLoader's cache).
 *
 * Until you write it, this version just queries once per id: the N+1 that step 5 removes.
 */
export function makeOrdersLoader(orders: Repository<Order>) {
  return {
    load(customerId: number): Promise<Order[]> {
      return orders.find({ where: { customerId }, order: { id: 'ASC' } }); // TODO L12 step 5: batch these
    },
  };
}

// keep the import used until you write the batched version
void In;
