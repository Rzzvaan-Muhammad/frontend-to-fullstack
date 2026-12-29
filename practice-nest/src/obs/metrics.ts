import { NotImplementedException } from '@nestjs/common';

/**
 * L25 step 3 (TODO): RED metrics (Rate, Errors, Duration) in the Prometheus text format, served at GET /metrics.
 * Prometheus scrapes that page every 15 s; Grafana draws graphs and fires alerts from it.
 *
 * What GET /metrics must print (exactly this shape; # lines are comments that describe the metric):
 *
 *   # HELP http_requests_total Requests handled.
 *   # TYPE http_requests_total counter
 *   http_requests_total{method="GET",route="/obs/customers/:id",status="200"} 5
 *   # HELP http_request_duration_seconds Request duration.
 *   # TYPE http_request_duration_seconds histogram
 *   http_request_duration_seconds_bucket{method="GET",route="/obs/customers/:id",le="0.005"} 1
 *   http_request_duration_seconds_bucket{method="GET",route="/obs/customers/:id",le="0.01"} 4
 *   …one line per bucket in BUCKETS…
 *   http_request_duration_seconds_bucket{method="GET",route="/obs/customers/:id",le="+Inf"} 5
 *   http_request_duration_seconds_sum{method="GET",route="/obs/customers/:id"} 0.0412
 *   http_request_duration_seconds_count{method="GET",route="/obs/customers/:id"} 5
 *
 * Rules:
 *  - buckets are CUMULATIVE: le="0.01" counts every request that took ≤ 0.01 s (so it includes the 0.005 ones).
 *    +Inf always equals _count.
 *  - labels are the route PATTERN, never the raw path: '/obs/customers/7' as a label = one time series per
 *    customer = millions of series = Prometheus falls over (high cardinality).
 *  - keep it in memory: a Map from a key like `GET /obs/customers/:id 200` to a number, and another Map
 *    from `GET /obs/customers/:id` to { buckets: number[], sum, count }.
 */
export const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];

export class Metrics {
  observe(method: string, route: string, status: number, seconds: number): void {
    // TODO L25 step 3: count the request and put its duration in the histogram
  }

  render(): string {
    throw new NotImplementedException('TODO L25 step 3: print the Prometheus text');
  }
}

/** one shared instance for the whole app */
export const metrics = new Metrics();
