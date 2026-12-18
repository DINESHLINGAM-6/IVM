import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { CacheTraceContext } from '../../redis/cache-trace.context';

export interface TracedRequest extends Request {
  requestId?: string;
}

/**
 * Assigns a correlation ID (X-Request-Id), measures server processing time
 * (X-Response-Time-Ms), and attaches Redis cache-aside headers (X-Cache, X-Data-Source).
 */
@Injectable()
export class RequestTraceInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const httpCtx = context.switchToHttp();
    const request = httpCtx.getRequest<TracedRequest>();
    const response = httpCtx.getResponse<Response>();

    const incomingId = request.header('x-request-id');
    const requestId =
      incomingId && incomingId.trim().length > 0
        ? incomingId.trim()
        : `req_${randomUUID().slice(0, 8)}`;

    request.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);

    const startedAt = performance.now();

    return CacheTraceContext.run(() =>
      next.handle().pipe(
        tap({
          next: () => {
            const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
            if (!response.headersSent) {
              response.setHeader('X-Response-Time-Ms', durationMs.toString());
              const cache = CacheTraceContext.current();
              if (cache && cache.status !== 'NONE') {
                response.setHeader('X-Cache', cache.status);
                response.setHeader('X-Data-Source', cache.source);
                if (cache.key) {
                  response.setHeader('X-Cache-Key', cache.key);
                }
                if (
                  cache.ttlRemainingSeconds !== undefined &&
                  cache.ttlRemainingSeconds !== null
                ) {
                  response.setHeader(
                    'X-Cache-Ttl-Remaining',
                    String(cache.ttlRemainingSeconds),
                  );
                }
                if (cache.bypassReason) {
                  response.setHeader('X-Cache-Bypass-Reason', cache.bypassReason);
                }
              }
            }
            this.logger.log(
              `[${requestId}] ${request.method} ${request.originalUrl} -> ${response.statusCode} (${durationMs}ms)`,
            );
          },
          error: () => {
            const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
            if (!response.headersSent) {
              response.setHeader('X-Response-Time-Ms', durationMs.toString());
            }
          },
        }),
      ),
    );
  }
}
