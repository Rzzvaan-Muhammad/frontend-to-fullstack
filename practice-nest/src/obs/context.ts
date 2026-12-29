import { AsyncLocalStorage } from 'async_hooks';

/**
 * L25 (given): the "box" each request runs in (the same idea as L12's query counter).
 * Anything that runs for this request, however deep (services, TypeORM's logger), can read
 * obsContext.getStore()?.requestId without passing it around.
 */
export const obsContext = new AsyncLocalStorage<{ requestId: string }>();
