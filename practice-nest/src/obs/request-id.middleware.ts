import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { obsContext } from './context';
import { log } from './log';
import { metrics } from './metrics';

/**
 * L25 step 2 (TODO): one request id + one access-log line per request. Runs for EVERY route (obs.module.ts).
 *
 *  - id: the incoming `X-Request-Id` header if it looks safe (/^[A-Za-z0-9_-]{1,64}$/), otherwise randomUUID().
 *    (a proxy or the client may send one, so the same id follows the request across services; never trust
 *     a huge or weird value: it ends up in your logs)
 *  - res.setHeader('X-Request-Id', id)        → the client/support can quote it in a bug report
 *  - const start = process.hrtime.bigint()
 *  - res.on('finish', () => { … })            → runs once the response is sent:
 *      status = res.statusCode, durationMs = Number(process.hrtime.bigint() - start) / 1e6
 *      route  = req.route?.path ?? 'unmatched'   (the PATTERN '/obs/customers/:id', set by Express after routing)
 *      log(status >= 500 ? 'error' : 'info', 'request', { requestId: id, method: req.method, path: req.originalUrl, route, status, durationMs })
 *        (pass requestId explicitly: 'finish' fires outside the request's box)
 *      metrics.observe(req.method, route, status, durationMs / 1000)   → step 3
 *  - obsContext.run({ requestId: id }, () => next())   → everything this request does runs inside the box
 *
 * Until you do it, this only calls next(), so every other lesson keeps working.
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: any, res: any, next: () => void) {
    // TODO L25 step 2: request id + access log (see above)
    next();
  }
}

// (keep these imports; you'll use them)
void randomUUID; void obsContext; void log; void metrics;
