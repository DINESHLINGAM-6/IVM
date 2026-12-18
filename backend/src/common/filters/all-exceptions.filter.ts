import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { TracedRequest } from '../interceptors/request-trace.interceptor';

interface ValidationFieldError {
  field: string;
  constraints: string[];
}

interface PgErrorShape {
  code?: string;
  errno?: string;
  detail?: string;
  constraint?: string;
  message?: string;
  driverError?: {
    code?: string;
    errno?: string;
    detail?: string;
    constraint?: string;
    message?: string;
  };
}

const PG_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'ECONNRESET',
  'ETIMEDOUT',
  '08000',
  '08001',
  '08003',
  '08006',
  '53300',
  '57014',
  '57P01',
  '57P02',
  '57P03',
]);

/**
 * Normalizes NestJS validation/HTTP exceptions and PostgreSQL driver errors
 * into one consistent JSON error contract.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<TracedRequest>();
    const requestId = request.requestId ?? 'req_unknown';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message = 'An unexpected server error occurred';
    let details: ValidationFieldError[] | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const resBody = exception.getResponse();
      error = HttpStatus[statusCode] ?? 'HTTP Error';

      if (typeof resBody === 'string') {
        message = resBody;
      } else if (typeof resBody === 'object' && resBody !== null) {
        const obj = resBody as {
          message?: string | string[];
          error?: string;
          details?: ValidationFieldError[];
        };
        if (obj.error) {
          error = obj.error;
        }
        if (Array.isArray(obj.message)) {
          message = obj.message.join('; ');
        } else if (typeof obj.message === 'string') {
          message = obj.message;
        }
        if (Array.isArray(obj.details)) {
          details = obj.details;
        }
      }
    } else if (exception instanceof QueryFailedError) {
      const pgErr = exception as unknown as PgErrorShape;
      const code =
        pgErr.driverError?.code ??
        pgErr.driverError?.errno ??
        pgErr.code ??
        pgErr.errno;
      const detail = pgErr.driverError?.detail ?? pgErr.detail ?? '';
      const rawMsg = pgErr.driverError?.message ?? pgErr.message ?? '';

      if (code === '23505') {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflict';
        message = this.formatUniqueViolation(detail);
      } else if (code === '23503') {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflict';
        message =
          'Operation blocked by Foreign Key integrity constraint. Ensure referenced records exist or remove dependent child records first.';
      } else if (code === '40P01' || code === '40001') {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflict';
        message = 'Concurrent transaction conflict detected in PostgreSQL. Please retry.';
      } else if (code === '22P02') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Bad Request';
        message = 'Invalid identifier format (expected a valid UUID).';
      } else if (code === '23514') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Bad Request';
        message = 'Database CHECK constraint failed. Numeric values must satisfy domain limits.';
      } else if (this.isPgUnavailableError(code, rawMsg)) {
        statusCode = HttpStatus.SERVICE_UNAVAILABLE;
        error = 'Service Unavailable';
        message =
          'Primary PostgreSQL database is temporarily unavailable or timed out. Please retry shortly.';
      } else {
        this.logger.error(`[${requestId}] Database error (${code ?? 'unknown'})`, exception.stack);
      }
    } else if (exception instanceof Error) {
      const pgErr = exception as PgErrorShape;
      const code = pgErr.code ?? pgErr.errno;
      if (this.isPgUnavailableError(code, exception.message)) {
        statusCode = HttpStatus.SERVICE_UNAVAILABLE;
        error = 'Service Unavailable';
        message =
          'Primary PostgreSQL database is temporarily unavailable or connection pool timed out.';
      } else {
        this.logger.error(`[${requestId}] Unhandled error: ${exception.message}`, exception.stack);
      }
    }

    this.logger.warn(
      `[${requestId}] ${request.method} ${request.originalUrl} -> ${statusCode}: ${message}`,
    );

    response.status(statusCode).json({
      statusCode,
      error,
      message,
      ...(details ? { details } : {}),
      path: request.originalUrl,
      method: request.method,
      timestamp: new Date().toISOString(),
      requestId,
    });
  }

  private isPgUnavailableError(code?: string, message = ''): boolean {
    if (code && PG_UNAVAILABLE_CODES.has(code)) {
      return true;
    }
    const lower = message.toLowerCase();
    return (
      lower.includes('econnrefused') ||
      lower.includes('connection terminated') ||
      lower.includes('timeout exceeded when trying to connect') ||
      lower.includes('database system is starting up')
    );
  }

  private formatUniqueViolation(detail: string): string {
    const match = /\(([^)]+)\)=\(([^)]+)\)/.exec(detail);
    if (match) {
      return `A record with ${match[1]} "${match[2]}" already exists.`;
    }
    return 'A record with this unique value already exists.';
  }
}
