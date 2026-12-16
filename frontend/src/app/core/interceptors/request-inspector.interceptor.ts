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

        const body = event.body as {
          transactionTrace?: { steps?: string[]; isolationLevel?: string; lockMode?: string };
        } | null;

        const pipelineSteps = buildSuccessPipelineSteps(
          req.method,
          shortPath,
          event.status,
          body?.transactionTrace?.steps,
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
  txSteps?: string[],
): string[] {
  const base = [
    `1. Angular HttpClient dispatched ${method} ${path}`,
    `2. Browser verified CORS origin (http://localhost:4200 -> :3000)`,
    `3. NestJS RequestTraceInterceptor + ValidationPipe passed`,
  ];

  if (txSteps && txSteps.length > 0) {
    return [
      ...base,
      ...txSteps.map((step, idx) => `${idx + 4}. PostgreSQL: ${step}`),
      `${txSteps.length + 4}. HTTP ${status} response parsed by Angular Signals`,
    ];
  }

  const sqlAction =
    method === 'GET'
      ? '4. TypeORM executed parameterized SELECT against PostgreSQL'
      : method === 'POST'
        ? '4. TypeORM executed INSERT (+ opening transaction if applicable) in PostgreSQL'
        : method === 'PATCH'
          ? '4. TypeORM executed validated UPDATE against PostgreSQL'
          : '4. TypeORM executed DELETE respecting FK rules in PostgreSQL';

  return [...base, sqlAction, `5. HTTP ${status} response received by Angular`];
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
    status === 400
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
