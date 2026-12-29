import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';

/**
 * L18 step 2 (TODO): turn every HttpException thrown by the notes controller into an RFC 9457
 * "problem details" response, so clients get ONE error format:
 *
 *   HTTP/1.1 404 Not Found
 *   Content-Type: application/problem+json
 *   { "type": "about:blank", "title": "Not Found", "status": 404, "detail": "note 42 not found" }
 *
 * For validation errors (400 from the ValidationPipe) also add the field messages:
 *   { ..., "status": 400, "title": "Bad Request", "detail": "validation failed", "errors": ["title must be shorter than or equal to 100 characters"] }
 *
 * How:
 *   const res = host.switchToHttp().getResponse();
 *   const status = exception.getStatus();
 *   const r = exception.getResponse() as any;          // Nest's own body: { statusCode, message, error } or a string
 *   - title: r.error ?? exception.name (e.g. "Not Found"); detail: a string (r.message when it's a string)
 *   - errors: when r.message is an ARRAY (that's how ValidationPipe reports fields), put it in "errors" and use detail "validation failed"
 *   res.status(status).type('application/problem+json').send(JSON.stringify({ type: 'about:blank', title, status, detail, ...errors }))
 * Copy every header the exception wants? Not needed here.
 */
@Catch(HttpException)
export class ProblemDetailsFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    // TODO L18 step 2: send application/problem+json. Until then Nest's default JSON goes out.
    const res = host.switchToHttp().getResponse();
    res.status(exception.getStatus()).json(exception.getResponse());
  }
}
