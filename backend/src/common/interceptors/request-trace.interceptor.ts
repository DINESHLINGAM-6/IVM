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

export interface TracedRequest extends Request {
  requestId?: string;
}

/**
 * Assigns a correlation ID (X-Request-Id) and measures server processing time
 * (X-Response-Time-Ms) for every HTTP request in the lifecycle.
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

    return next.handle().pipe(
      tap({
        next: () => {
          const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
          if (!response.headersSent) {
            response.setHeader('X-Response-Time-Ms', durationMs.toString());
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
    );
  }
}
