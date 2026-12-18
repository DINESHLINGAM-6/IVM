import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { RequestTraceService } from '../services/request-trace.service';

export const requestInspectorInterceptor: HttpInterceptorFn = (req, next) => {
  const traceService = inject(RequestTraceService);
  const startedAt = performance.now();
  const generatedReqId = `cli_${Math.random().toString(36).slice(2, 10)}`;

  const tracedReq = req.clone({
    setHeaders: {
      'X-Request-Id': generatedReqId,
    },
  });

  const shortPath = req.url.replace(/^https?:\/\/[^/]+/, '');

  return next(tracedReq).pipe(
    tap((event) => {
      if (event instanceof HttpResponse) {
        const clientDurationMs =
          Math.round((performance.now() - startedAt) * 10) / 10;
        const serverRequestId =
          event.headers.get('X-Request-Id') ?? generatedReqId;
        const serverDurationMs = event.headers.get('X-Response-Time-Ms');
        const cacheStatus = event.headers.get('X-Cache');
        const dataSource = event.headers.get('X-Data-Source');
        const cacheTtlRemaining = event.headers.get('X-Cache-Ttl-Remaining');
        const cacheBypassReason = event.headers.get('X-Cache-Bypass-Reason');

        const body = event.body as {
          transactionTrace?: { steps?: string[]; isolationLevel?: string; lockMode?: string };
        } | null;

        const pipelineSteps = buildSuccessPipelineSteps(
          req.method,
          shortPath,
          event.status,
          tracedReq.headers.has('Authorization'),
          body?.transactionTrace?.steps,
          { cacheStatus, dataSource, cacheTtlRemaining, cacheBypassReason },
        );

        traceService.record({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          requestId: serverRequestId,
          method: req.method,
          url: req.urlWithParams,
          path: shortPath,
          statusCode: event.status,
          ok: true,
          clientDurationMs,
          serverDurationMs,
          cacheStatus,
          dataSource,
          cacheTtlRemaining,
          timestamp: new Date().toISOString(),
          requestBody: req.body ?? null,
          responseBody: event.body ?? null,
          pipelineSteps,
        });
      }
    }),
    catchError((error: HttpErrorResponse) => {
      const clientDurationMs =
        Math.round((performance.now() - startedAt) * 10) / 10;
      const serverRequestId =
        error.headers?.get('X-Request-Id') ??
        (error.error?.requestId as string | undefined) ??
        generatedReqId;
      const serverDurationMs = error.headers?.get('X-Response-Time-Ms');

      const pipelineSteps = buildErrorPipelineSteps(
        req.method,
        shortPath,
        error.status,
        error.error?.message,
      );

      traceService.record({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        requestId: serverRequestId,
        method: req.method,
        url: req.urlWithParams,
        path: shortPath,
        statusCode: error.status || 0,
        ok: false,
        clientDurationMs,
        serverDurationMs,
        timestamp: new Date().toISOString(),
        requestBody: req.body ?? null,
        responseBody: error.error ?? { message: error.message },
        pipelineSteps,
      });

      return throwError(() => error);
    }),
  );
};

function buildSuccessPipelineSteps(
  method: string,
  path: string,
  status: number,
  hasBearerToken: boolean,
  txSteps?: string[],
  cacheMeta?: {
    cacheStatus: string | null;
    dataSource: string | null;
    cacheTtlRemaining: string | null;
    cacheBypassReason: string | null;
  },
): string[] {
  const base = [
    `1. Angular HttpClient dispatched ${method} ${path}${hasBearerToken ? ' (with Bearer JWT)' : ''}`,
    `2. Browser verified CORS origin (http://localhost:4200 -> :3000)`,
    hasBearerToken
      ? `3. NestJS JwtAuthGuard (JWKS RS256) + RolesGuard + ValidationPipe passed`
      : `3. NestJS RequestTraceInterceptor + ValidationPipe passed`,
  ];

  if (txSteps && txSteps.length > 0) {
    return [
      ...base,
      ...txSteps.map((step, idx) => `${idx + 4}. PostgreSQL: ${step}`),
      `${txSteps.length + 4}. Redis cache invalidated & Firebase Realtime Database synced`,
      `${txSteps.length + 5}. HTTP ${status} response parsed by Angular Signals`,
    ];
  }

  let dataStep =
    method === 'GET'
      ? '4. TypeORM executed parameterized SELECT against PostgreSQL'
      : method === 'POST'
        ? '4. TypeORM executed INSERT (+ opening transaction if applicable) in PostgreSQL & invalidated Redis / synced Firebase'
        : method === 'PATCH'
          ? '4. TypeORM executed locked UPDATE in PostgreSQL & invalidated Redis / synced Firebase'
          : '4. TypeORM executed DELETE in PostgreSQL & invalidated Redis / synced Firebase';

  if (method === 'GET' && cacheMeta?.cacheStatus === 'HIT') {
    dataStep = `4. Redis Cache-Aside HIT (served directly from RAM; TTL remaining: ${cacheMeta.cacheTtlRemaining ?? '?'}s, PostgreSQL bypassed)`;
  } else if (method === 'GET' && cacheMeta?.cacheStatus === 'MISS') {
    dataStep = `4. Redis Cache-Aside MISS -> queried PostgreSQL via TypeORM & populated Redis (TTL: ${cacheMeta.cacheTtlRemaining ?? '?'}s)`;
  } else if (method === 'GET' && cacheMeta?.cacheStatus === 'BYPASS') {
    dataStep = `4. Cache BYPASS (${cacheMeta.cacheBypassReason ?? 'fallback'}) -> queried PostgreSQL directly`;
  }

  return [...base, dataStep, `5. HTTP ${status} response received by Angular`];
}

function buildErrorPipelineSteps(
  method: string,
  path: string,
  status: number,
  message?: string,
): string[] {
  if (status === 0) {
    return [
      `1. Angular HttpClient attempted ${method} ${path}`,
      `2. Network/Connection failure — NestJS server unreachable on :3000`,
    ];
  }

  const reasonStep =
    status === 401
      ? '3. NestJS JwtAuthGuard rejected request: missing, invalid, or expired JWT (401 Unauthorized)'
      : status === 403
        ? '3. NestJS RolesGuard blocked request: authenticated user lacks required role (403 Forbidden)'
        : status === 400
          ? '3. NestJS ValidationPipe / ParseUUIDPipe rejected payload or param (400 Bad Request)'
          : status === 409
            ? '3. NestJS / PostgreSQL Constraint or ACID invariant blocked operation & rolled back (409 Conflict)'
            : status === 404
              ? '3. NestJS Service could not locate target record in PostgreSQL (404 Not Found)'
              : `3. NestJS AllExceptionsFilter returned HTTP ${status}`;

  return [
    `1. Angular HttpClient dispatched ${method} ${path}`,
    `2. Browser CORS & JSON transport reached NestJS`,
    reasonStep,
    `4. Error payload delivered to UI${message ? `: ${message}` : ''}`,
  ];
}
